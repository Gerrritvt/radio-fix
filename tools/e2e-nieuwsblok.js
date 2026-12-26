// Scenariotest in Chromium (Pixel 7): reclame vóór en na het nieuws (gemeten 25-12-2026 om 22:00).
// Nepklok, nep-tracklijst, en de meldingen van de herkenning worden met de hand gestuurd.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-nieuwsblok.js stukje.mp3
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const at = (hms) => new Date(`2026-12-25T${hms}+01:00`).getTime();
const LAG = 22;   // bufferLagSec: zo veel later hoor je het
const tracks = { data: [
  ["22:04:49", "22:08:19", "Steppenwolf", "#1710: Born To Be Wild"],
  ["21:53:51", "21:57:39", "Robert Long", "#1711: Kalverliefde"],
].map(([s, e, artist, title]) => ({ artist, title, startdatetime: `2026-12-25T${s}`, enddatetime: `2026-12-25T${e}` })) };

let fails = 0;
function check(name, got, want) {
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${got}${ok ? "" : ` (verwacht ${want})`}`);
}

// steps: [live-tijd, "hit rol" of null, verwacht of null]
async function scenario(browser, name, startAt, steps, { detector = true, songs = tracks } = {}) {
  console.log(`\n== ${name}`);
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  const cors = { "access-control-allow-origin": "*" };
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", ...cors } }));
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  await context.route("**/api/tracks**", (r) => r.fulfill({ status: 200, body: JSON.stringify(songs), headers: { "content-type": "application/json", ...cors } }));
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, body: "{}", headers: { "content-type": "application/json", ...cors } }));
  await context.route("**/api/charts/**", (r) => r.abort());
  await context.addInitScript((detector) => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000; },
      set(v) { real.set.call(this, v); },
    });
    if (!detector) { delete window.AudioWorkletNode; return; }
    const N = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends N { constructor(...a) { super(...a); window.__node = this; } };
  }, detector);
  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  await page.clock.install({ time: at(startAt) + LAG * 1000 });
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.click("#play");
  await page.waitForTimeout(700);
  await page.clock.runFor(1000);
  for (const [live, hit, want] of steps) {
    const nowMs = await page.evaluate(() => Date.now());
    const target = at(live) + LAG * 1000;
    if (target > nowMs + 1500) await page.clock.fastForward(target - nowMs - 1500);
    await page.waitForTimeout(150);
    await page.clock.runFor(1500);
    if (hit) await page.evaluate((role) => {
      const id = { start: "ster-start", end: "ster-eind", sep: "ster-tussen" }[role];
      const orig = window.__node.port.onmessage;
      orig({ data: { type: "hit", role, id, score: 0.96 } });
    }, hit);
    const s = await page.evaluate(() => `${document.getElementById("kindText").textContent}/${document.getElementById("volText").textContent}`);
    if (want) check(`live ${live}${hit ? ` (${hit}jingle)` : ""}`, s, want);
  }
  if (process.env.LOG) console.log(await page.textContent("#log"));
  await context.close();
}

const LATE = { data: [{ artist: "Janis Joplin", title: "#1537: Cry Baby", startdatetime: "2026-12-25T21:49:50", enddatetime: "2026-12-25T21:53:40" }] };
const TRAFFIC = "Verkeer/Normaal";
const DJ = "DJ en tussendoor/Zachter", ADS = "Reclame/Zachter", NEWS = "Nieuws/Normaal", MUSIC = "Muziek/Normaal";
(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  await Promise.all([
    scenario(browser, "25-12 22:00: reclame, nieuws, reclame, nummer", "21:56:00", [
      ["21:57:00", null, MUSIC],
      ["21:57:50", "start", ADS],        // startjingle vlak na het nummer: meteen zacht
      ["21:58:30", null, ADS],
      ["21:59:00", null, ADS],           // reclame, ging tot v12 hard door het vaste nieuwsvenster
      ["21:59:50", null, ADS],
      ["22:00:07", "end", NEWS],
      ["22:01:50", null, NEWS],
      ["22:02:08", "start", ADS],        // idem
      ["22:03:30", null, ADS],
      ["22:04:30", null, ADS],           // volgende nummer al bekend, maar nog niet te horen
      ["22:04:37", "end", MUSIC],        // blok voorbij: alvast hard voor het nummer
    ]),
    scenario(browser, "startjingle gemist: na het nieuws weer zacht", "21:56:00", [
      ["22:00:07", "end", NEWS],
      ["22:03:00", null, NEWS],
      ["22:03:40", null, DJ],
    ]),
    scenario(browser, "eindjingle van het tweede blok gemist: nummer toch hard", "21:56:00", [
      ["22:00:07", "end", NEWS],
      ["22:02:08", "start", ADS],
      ["22:04:30", null, ADS],
      ["22:04:51", null, MUSIC],         // nog vóór het nummer (te horen vanaf ~22:04:59)
    ]),
    scenario(browser, "geen enkele jingle: nieuws na de terugvaltijd", "21:56:00", [
      ["21:59:30", null, DJ],
      ["22:01:00", null, NEWS],
      ["22:03:00", null, NEWS],
    ]),
    scenario(browser, "geen reclame voor het nieuws, wel erna", "21:56:00", [
      ["21:59:30", null, DJ],
      ["22:00:25", null, NEWS],
      ["22:01:30", "start", ADS],
      ["22:02:45", "end", DJ],
      ["22:03:00", null, DJ],
    ]),
    scenario(browser, "pas tijdens het blok voor het nieuws gestart", "21:59:20", [
      ["21:59:40", null, DJ],
      ["22:00:07", "end", NEWS],
    ]),
    scenario(browser, "pas tijdens het nieuws gestart: nieuws hoorbaar", "22:00:30", [
      ["22:00:40", null, NEWS],
      ["22:02:08", "start", ADS],
      ["22:04:20", "end", DJ],           // na het tweede blok komt geen nieuws meer
    ]),
    // 26-12 om 12:00 (hier als 22:00): nieuws ruim voor het hele uur, en een blok van 274 s.
    scenario(browser, "26-12 12:00: vroeg nieuws en een lang blok", "21:56:00", [
      ["21:57:58", null, DJ],
      ["21:58:06", "end", NEWS],          // v16: pas hard om 21:58:45
      ["22:00:20", null, NEWS],
      ["22:00:31", "start", ADS],
      ["22:04:55", null, ADS],
      ["22:05:03", null, ADS],           // v16: na 270 s "Verkeer" op normaal volume
      ["22:05:05", "end", TRAFFIC],
    ], { songs: LATE }),
    scenario(browser, "26-12 12:00: geopend tijdens dat blok", "22:02:04", [
      ["22:04:40", null, DJ],
      ["22:04:55", null, DJ],            // v16: "Verkeer" op normaal volume
      ["22:05:05", "end", TRAFFIC],
    ], { songs: LATE }),
    // De klacht van 26-12: app geopend tijdens het blok na het nieuws. Tot v15 heette dat "Nieuws" en stond het hard.
    scenario(browser, "pas tijdens het blok na het nieuws gestart: zacht", "22:02:30", [
      ["22:02:40", null, DJ],
      ["22:03:30", null, DJ],
      ["22:04:20", "end", DJ],
      ["22:04:51", null, MUSIC],
    ]),
    scenario(browser, "zonder herkenning: alleen het stuk dat zeker nieuws is", "21:56:00", [
      ["21:59:00", null, DJ],
      ["22:00:40", null, NEWS],
      ["22:02:10", null, DJ],
      ["22:04:00", null, DJ],
      ["22:05:10", null, MUSIC],
    ], { detector: false }),
  ]);
  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
