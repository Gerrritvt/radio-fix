// Speelt de echte antwoorden van arrow.nl na (tools/arrow-lijst.json, opgenomen 2-1-2027) met een nepklok, en kijkt of Arrow in de
// app op de juiste momenten hard en zacht gaat. Wat er echt te horen was is uitgeschreven met Whisper (live-kant van de stream); in de
// app hoor je dat LAG s later. Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-arrow.js stukje.mp3
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const LAG = 36, STEP = 2;
const snaps = JSON.parse(fs.readFileSync(path.join(__dirname, "arrow-lijst.json"), "utf8"));
const at = (hms) => new Date(`2027-01-02T${hms}+01:00`).getTime();
const clock = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam" });
const cors = { "access-control-allow-origin": "*" };
let fails = 0;
const check = (name, ok, got) => { if (!ok) fails++; console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${got}`); };

async function play(browser, from, to, { lastNews = 0 } = {}) {
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  let t = at(from), asked = 0;
  await context.route("**/stream.player.arrow.nl/**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", ...cors } }));
  await context.route("**/www.arrow.nl/api/nowplaying**", (r) => {
    asked++;
    const s = snaps.filter((x) => x.t * 1000 <= t).pop();
    r.fulfill({ status: 200, body: JSON.stringify(s.d), headers: { "content-type": "application/json", ...cors } });
  });
  await context.route("**/www.nporadio2.nl/**", (r) => r.abort());
  await context.addInitScript((lastNews) => {
    if (!localStorage.getItem("radiofix.settings")) localStorage.setItem("radiofix.settings", JSON.stringify({ station: "arrow", hearV: 2 }));
    if (lastNews) localStorage.setItem("radiofix.lastNews", String(lastNews));
    // Speeltijd van het geluid volgt de nepklok (anders lijkt elke sprong in de tijd een hapering).
    delete window.PerformanceObserver;      // de nep-stream is een eindig bestand: dat is hier geen weggevallen verbinding
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime"), t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000; },
      set(v) { real.set.call(this, v); },
    });
  }, lastNews);
  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  await page.clock.install({ time: t });
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.click("#play");
  const line = [];
  for (; t < at(to); t += STEP * 1000) {
    await page.clock.runFor(STEP * 1000);
    await page.waitForTimeout(8);                 // echte tijd voor het antwoord van de lijst
    const s = await page.evaluate(() => [document.getElementById("kindText").textContent, document.getElementById("volText").textContent,
      document.getElementById("title").textContent]);
    const key = s.join(" | ");
    if (!line.length || line[line.length - 1].key !== key) line.push({ t: t + STEP * 1000, key, kind: s[0], vol: s[1], title: s[2] });
  }
  await context.close();
  return { line, asked, heard: (hms) => line.filter((x) => x.t <= at(hms) + LAG * 1000).pop() };
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const [a, b] = await Promise.all([play(browser, "08:49:30", "09:16:40"), play(browser, "08:57:30", "09:04:00", { lastNews: at("08:00:00") })]);
  console.log("-- tijdlijn in de app (min 36 s = live-kant)");
  for (const x of a.line) console.log(`   ${clock(x.t)} (${clock(x.t - LAG * 1000)})  ${x.key}`);
  // [live-tijd, onderdeel, volume, titel]
  const truth = [
    ["08:52:30", "Muziek", "Normaal", "HEY DUDE"], ["08:53:10", "Muziek", "Normaal", "CHINA GROVE"], ["08:59:25", "Muziek", "Normaal", "LOVE IS STRONG"],
    ["08:59:58", "Nieuws", "Normaal", "Nieuws"], ["09:01:50", "Nieuws", "Normaal", "Nieuws"], ["09:02:12", "Muziek", "Normaal", "2-4-6-8 MOTORWAY"],
    // Reclame (Kiosk, Vriendenloterij, IKEA...) van 09:12:47 tot 09:15:02; het nummer begint om ~09:15:08.
    ["09:12:44", "Muziek", "Normaal", "CRACK THE SHUTTERS"], ["09:12:56", "Reclame", "Zachter", "Reclame"], ["09:14:50", "Reclame", "Zachter", "Reclame"],
    ["09:15:06", "Muziek", "Normaal", "WHO DO YOU LOVE?"],
  ];
  for (const [t, kind, vol, title] of truth) { const s = a.heard(t); check(`${t} live`, s.kind === kind && s.vol === vol && s.title === title, s.key); }
  let s = b.heard("09:00:10");
  check("nieuws al gehoord om 08:00: zachter", s.kind === "Nieuws" && s.vol === "Zachter", s.key);
  s = b.heard("09:02:12");
  check("en het nummer erna weer hard", s.vol === "Normaal" && s.kind === "Muziek", s.key);
  check("rustig met de site van Arrow: hoogstens 1x per 10 s", a.asked <= 27 * 6 + 4, a.asked + " keer in 27 min");
  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
