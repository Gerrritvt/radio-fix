// Scenariotest voor het vangnet als NPO geen nummers meer meldt (v19, npoMissing() in app.js): muziek blijft hard en het
// nummer uit het uitzendschema komt in beeld. Tijden zoals op 26-12-2026, toen NPO vanaf 17:37 niets meldde. Nepklok.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node top2000/tools/e2e-storing.js stukje.mp3
const fs = require("fs"), aan = require("./aan.js");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const at = (s) => new Date(`2026-12-26T${s}+01:00`).getTime();
const J = { "content-type": "application/json", "access-control-allow-origin": "*" };
// Schema: positie, titel, geplande tijd.
const plan = [[1470, "Isn't She Lovely", "17:27:30"], [1469, "Magnificent", "17:33:55"], [1468, "Geef Je Hart", "17:38:32"], [1467, "Domino", "17:42:51"], [1466, "Pamela", "17:47:08"],
  [1465, "You Say", "17:52:25"], [1464, "Na het nieuws", "18:05:00"], [1463, "Daarna", "18:09:00"], [1462, "Nog een", "18:13:00"]];
const chart = { positions: plan.map(([pos, title, t]) => ({ position: { current: pos, previous: 0 }, broadcastUnixTime: at(t), track: { artist: "Artiest " + pos, title } })) };
const track = (pos, s, e) => ({ artist: "Artiest " + pos, title: `#${pos}: ${plan.find((p) => p[0] === pos)[1]}`, startdatetime: `2026-12-26T${s}`, enddatetime: `2026-12-26T${e}` });
let tracks = [], fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : String(got) === String(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  async function open(time) {
    const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block" });
    await context.route(/^https:/, (r) => r.abort());
    await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
    await context.route("**/www.nporadio2.nl/api/**", (r) => {
      const u = r.request().url();
      return r.fulfill({ status: 200, headers: J, body: JSON.stringify(u.includes("/api/tracks") ? { data: tracks } : u.includes("/api/charts/") ? chart : { data: {} }) });
    });
    await aan(context);
    await context.addInitScript(() => {
      const begin = new WeakMap();
      Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { set() {},
        get() { if (this.paused) return 0; if (!begin.has(this)) begin.set(this, Date.now()); return (Date.now() - begin.get(this)) / 1000 - 0.0004; } });
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
    await page.clock.install({ time: at(time) });
    await page.goto("http://localhost:8123/");
    const run = async (ms) => { await page.waitForTimeout(250); await page.clock.runFor(ms); await page.waitForTimeout(100); await page.clock.runFor(1000); };
    const goTo = async (s) => { const n = await page.evaluate(() => Date.now()); await page.clock.fastForward(Math.max(0, at(s) - n - 5000)); await run(4000); };
    const state = () => page.evaluate(() => ["kindText", "volText", "title"].map((i) => { const e = document.getElementById(i); return e.checkVisibility() ? e.textContent : "-"; }).join(" | "));
    const text = (id) => page.evaluate((i) => document.getElementById(i).textContent, id);
    return { page, context, run, goTo, state, text };
  }

  // Tijdens het luisteren: storing vanaf 17:37:35, terug om 18:09.
  tracks = [track(1469, "17:33:13", "17:37:35"), track(1470, "17:27:00", "17:33:34")];
  let { page, context, run, goTo, state, text } = await open("17:35:00");
  await run(1500); await page.click("#play"); await run(1000);
  check("nummer gemeld", await state(), "Muziek | Normaal | Magnificent");
  await goTo("17:38:40");
  check("net afgelopen: gewoon DJ", await state(), "DJ en tussendoor | Zachter | NPO Radio 2");
  await goTo("17:40:00");
  check("volgende nummer niet gemeld: geluid aan", await state(), "Waarschijnlijk nu | Normaal | Geef Je Hart");
  check("uitleg", await text("statusText"), "NPO geeft nu geen titels door: geluid blijft aan");
  check("info over het geschatte nummer", await text("t2k"), /Nr\. 1468/);
  await goTo("17:44:30");
  check("loopt mee met het schema", await state(), "Waarschijnlijk nu | Normaal | Domino");
  tracks = [track(1466, "17:46:50", "17:51:30"), ...tracks];
  await goTo("17:47:40");
  check("NPO meldt weer nummers", await state(), "Muziek | Normaal | Pamela");
  tracks = [track(1465, "17:51:40", "17:55:40"), ...tracks];
  await goTo("17:57:30");
  check("voor het nieuws: gewoon DJ", await state(), "DJ en tussendoor | Zachter | NPO Radio 2");
  await goTo("18:02:00");
  check("nieuws gaat gewoon door", await state(), /^Nieuws \| Normaal/);
  await goTo("18:07:10");
  check("eerste nummer na het nieuws wat later: nog geen alarm", await state(), /^(DJ en tussendoor|Verkeer) /);
  tracks = [track(1464, "18:06:43", "18:10:20"), ...tracks];
  await goTo("18:07:30");
  check("daar is het", await state(), "Muziek | Normaal | Na het nieuws");
  await context.close();

  // Nog niet op afspelen getikt, midden in de storing.
  tracks = [track(1469, "17:33:13", "17:37:35"), track(1470, "17:27:00", "17:33:34")];
  ({ page, context, run, goTo, state, text } = await open("17:45:00"));
  await run(1500);
  check("bij het openen: nummer uit het schema", `${await state()} | ${await text("artist")}`, "Waarschijnlijk nu | - | Domino | Artiest 1467");
  await page.click("#play"); await run(2000);
  check("na afspelen: hard", await state(), "Waarschijnlijk nu | Normaal | Domino");
  await page.click("#muteBtn");
  check("Stil gaat voor", await text("volText"), "Stil");
  await context.close();

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
