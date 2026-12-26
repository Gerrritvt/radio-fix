// Scenariotest voor "Vorige nummers" (v20, renderPast() in top2000.js): volgorde, verhaal en grafiek per nummer, een nummer
// dat NPO oversloeg of dubbel meldde, een storing, en een nummer buiten de Top 2000. Nepklok, nep-lijst, nep-streams.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-vorige.js stukje.mp3
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const at = (s) => new Date(`2026-12-26T${s}+01:00`).getTime();
const J = { "content-type": "application/json", "access-control-allow-origin": "*" };
// Nummer 110 speelt nu; 111 t/m 125 waren eerder, elke 4 minuten. Geplande tijden: 1 minuut later dan echt.
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const startMin = (pos) => 14 * 60 + 40 - (pos - 110) * 4;
const chart = { positions: Array.from({ length: 20 }, (_, i) => 106 + i).map((pos) => ({ position: { current: pos, previous: pos + 5 }, broadcastUnixTime: at(`${hhmm(startMin(pos) + 1)}:00`),
  track: { artist: "Artiest " + pos, title: "Titel " + pos, historyUrl: `/top2000/statistieken/door-de-jaren-heen/a/t${pos}` } })) };
const track = (pos, artist = "Artiest " + pos, title = `#${pos}: Titel ${pos}`, start = startMin(pos)) => ({ artist, title, startdatetime: `2026-12-26T${hhmm(start)}:00`, enddatetime: `2026-12-26T${hhmm(start + 3)}:50` });
let tracks = Array.from({ length: 16 }, (_, i) => 110 + i).map((pos) => pos === 112 ? track(113, undefined, undefined, startMin(112)) : track(pos));   // 112 verkeerd gemeld als 113
tracks.splice(6, 0, { ...track(115), startdatetime: `2026-12-26T${hhmm(startMin(115))}:20` });   // twee keer, 20 s na elkaar
let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : String(got) === String(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block" });
  await context.route(/^https:/, (r) => r.abort());
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/config.js*", (r) => r.fulfill({ status: 200, contentType: "text/javascript",
    body: fs.readFileSync(require("path").join(__dirname, "../config.js"), "utf8") + '\nwindow.RADIO_CONFIG.top2000.people = [{ name: "Anna", pos: [111] }, { name: "Bram", pos: [111, 114] }];' }));
  await context.route("**/www.nporadio2.nl/api/**", (r) => {
    const u = r.request().url(), ok = (o) => r.fulfill({ status: 200, headers: J, body: JSON.stringify(o) });
    if (u.includes("/api/tracks")) return ok({ data: tracks });
    if (u.includes("/api/charts/")) return ok(chart);
    const s = /search\/track\/Titel%20(\d+)/.exec(u), p = /positions\/track\/(\d+)/.exec(u);
    if (s) return ok([{ id: +s[1], artist_slug: "a", title_slug: "t" + s[1] }]);
    if (p) return ok([["2024", 300], ["2025", +p[1] + 5], ["2026", +p[1]]].map(([name, position]) => ({ name, position, release_year: 1980 })));
    return ok({ data: {} });
  });
  await context.addInitScript(() => {
    const begin = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { set() {},
      get() { if (this.paused) return 0; if (!begin.has(this)) begin.set(this, Date.now()); return (Date.now() - begin.get(this)) / 1000 - 0.0004; } });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  const run = async (ms) => { await page.waitForTimeout(250); await page.clock.runFor(ms); await page.waitForTimeout(150); await page.clock.runFor(1000); };
  const goTo = async (s) => { const n = await page.evaluate(() => Date.now()); await page.clock.fastForward(Math.max(0, at(s) - n - 13000)); await run(12000); };
  const rows = () => page.evaluate(() => [...document.querySelectorAll("#pastList > *")].map((d) => (d.querySelector("summary") || d).innerText.replace(/\s+/g, " ").trim()));
  const nrs = async () => (await rows()).map((r) => r.split(" ")[0]).join(" ");
  const text = (sel) => page.evaluate((q) => document.querySelector(q).innerText.replace(/\s+/g, " ").trim(), sel);

  await page.clock.install({ time: at("14:41:00") });
  await page.goto("http://localhost:8123/");
  await run(1500);
  check("nu op de radio", await text("#title"), "Titel 110");
  check("vorige nummers: dichtgeklapt", await text("#past"), "Vorige nummers");
  await page.click("#past > summary"); await page.waitForTimeout(200);
  check("de laatste 5, zonder het nummer van nu", await nrs(), "111 112 113 114 115");
  const list = await rows();
  check("met tijd, stijger en van wie", list[0], "111 Titel 111 Artiest 111 ★ Favoriet van Anna en Bram 14:36 ▲ 5");
  check("overgeslagen nummer uit het schema", list[1], "112 Titel 112 Artiest 112 rond 14:33 ▲ 5");
  check("dubbel gemeld: één rij, eerste tijd", list[4], "115 Titel 115 Artiest 115 14:20 ▲ 5");
  await page.click("#pastMore");
  check("meer nummers", await nrs(), Array.from({ length: 15 }, (_, i) => 111 + i).join(" "));
  check("alles in beeld: knop weg", await page.evaluate(() => document.getElementById("pastMore").checkVisibility()), "false");
  await page.click("#past > summary"); await page.waitForTimeout(100); await page.click("#past > summary"); await page.waitForTimeout(100);
  check("opnieuw openen: weer 5", await nrs(), "111 112 113 114 115");

  await page.click('#pastList [data-pos="115"] > summary'); await page.waitForTimeout(400);
  check("openklappen: feiten en grafiek", await text('#pastList [data-pos="115"] .about-body'), /^Nummer 115 · Vorig jaar op 120 · uit 1980 Door de jaren heen .*2026: nummer 115 \(beste jaar\)/);
  check("grafieklijn", await page.evaluate(() => document.querySelectorAll('#pastList [data-pos="115"] svg .line').length), 1);
  await page.click('#pastList [data-pos="115"] .hist-wrap > button');

  // Luisteren: er komt een nummer bij, de open grafiek (ingezoomd) blijft staan.
  await page.click("#play"); await run(1000);
  tracks = [track(109), ...tracks];
  await goTo("14:44:45");
  check("nieuw nummer", `${await text("#title")} | ${await text("#volText")}`, "Titel 109 | Normaal");
  check("vorige schuift door, open rij blijft", await nrs(), "110 111 112 113 114 115");
  check("grafiek nog open en ingezoomd", await text('#pastList [data-pos="115"] .hist-wrap > button'), "Hele lijst (1 tot 2000)");
  await page.click('#pastList [data-pos="115"] > summary');
  await goTo("14:48:32");
  check("tussen de nummers: het laatste staat bovenaan", `${await text("#kindText")} | ${await nrs()}`, /^DJ en tussendoor \| 109 110 111 112 113/);

  // Storing: NPO meldt niets meer. Het geschatte nummer is van nu, wat ervoor was komt uit het schema.
  await goTo("14:55:30");
  check("storing: geschat nummer", `${await text("#kindText")} | ${await text("#title")}`, "Waarschijnlijk nu | Titel 107");
  check("storing: vorige uit het schema", (await rows())[0], /^108 Titel 108 Artiest 108 rond 14:49/);

  // Buiten de Top 2000: gewoon een rij, zonder grafiek.
  tracks = [track(0, "Nu", "Nog iets", startMin(110) + 21), track(0, "Onbekend", "Niet in de lijst", startMin(110) + 17), ...tracks];
  await goTo("15:01:40");
  check("nummer buiten de lijst", (await rows())[0], "Niet in de lijst Onbekend 14:57");
  check("niet open te klappen", await page.evaluate(() => document.querySelector("#pastList > *").tagName), "DIV");

  // NPO onbereikbaar en niets bekend: geen lege kaart.
  tracks = [];
  await page.reload(); await run(1000);
  check("niets bekend: kaart weg", await page.evaluate(() => document.getElementById("past").checkVisibility()), "false");

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
