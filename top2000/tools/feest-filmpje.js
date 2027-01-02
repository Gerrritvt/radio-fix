// Maakt een filmpje van het feestje bij een favoriet (v18), beeld voor beeld (dus altijd vloeiend). Nepklok, nep-tracklijst
// en stilte als stream; de lijst van NPO is echt (chart.json: opgeslagen antwoord van top2000.chartUrl).
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik:
//   node top2000/tools/feest-filmpje.js chart.json stukje.mp3 map 1112,1111 [seconden]
// Het eerste nummer hoor je na ~1,5 s beginnen. Een tweede (mag weg) volgt ~1 s na een sprong in de tijd op 8,5 s.
// Daarna: ffmpeg -framerate 30 -i map/%04d.jpg -c:v libx264 -pix_fmt yuv420p filmpje.mp4
const fs = require("fs"), aan = require("./aan.js");
const { chromium, devices } = require("playwright");
const [, , chartFile, mp3File, dir, list, secs] = process.argv;
const chart = JSON.parse(fs.readFileSync(chartFile)), mp3 = fs.readFileSync(mp3File);
const FPS = 30, KNIP = 8.5, SPRONG = 180000;
const seconds = Number(secs) || 10;
const J = { "content-type": "application/json", "access-control-allow-origin": "*" };
const t0 = Date.parse("2026-12-27T14:20:00+01:00");
const nl = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T");
const tracks = { data: list.split(",").map((n, i) => {
  const p = chart.positions.find((x) => x.position.current === Number(n)), start = i ? t0 + SPRONG + (KNIP + 1) * 1000 : t0 + 1500 - 30000;
  return { artist: p.track.artist, title: `#${n}: ${p.track.title}`, startdatetime: nl(start), enddatetime: nl(start + 200000) };
}).reverse() };

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], deviceScaleFactor: 2, timezoneId: "Europe/Amsterdam", serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await context.route(/^https:/, (r) => r.abort());
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/www.nporadio2.nl/api/**", (r) => {
    const u = r.request().url(), ok = (o) => r.fulfill({ status: 200, headers: J, body: JSON.stringify(o) });
    if (u.includes("/api/tracks")) return ok(tracks);
    if (u.includes("/api/miniplayer")) return ok({ data: { radioBroadcasts: { data: [{ name: "NPO Radio 2 Top 2000", radioPresenters: [] }] } } });
    return u.includes("/api/charts/") ? ok(chart) : ok([]);
  });
  // Speeltijd van het geluid volgt de nepklok (anders lijkt het één grote hapering).
  await aan(context);
  await context.addInitScript(() => {
    const begin = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { set() {},
      get() { if (this.paused) return 0; if (!begin.has(this)) begin.set(this, Date.now()); return (Date.now() - begin.get(this)) / 1000 - 0.0004; } });
  });
  await page.clock.install({ time: t0 - 60000 });
  await page.goto("http://localhost:8123/");
  await page.waitForTimeout(800);
  await page.clock.runFor(1500);
  if (process.env.SPEEL !== "0") await page.click("#play");
  await page.waitForTimeout(300);
  await page.clock.pauseAt(t0);
  await page.waitForTimeout(300);
  // Animaties van de browser stap voor stap meelopen met de nepklok.
  await page.evaluate(() => {
    const at = new Map();
    window.__stap = (ms) => {
      for (const a of document.getAnimations()) {
        if (!at.has(a)) { a.pause(); at.set(a, 0); }
        const t = at.get(a) + ms, end = a.effect.getComputedTiming().endTime;
        at.set(a, t);
        if (t >= end) a.finish(); else a.currentTime = t;
      }
    };
  });
  for (let i = 0; i < seconds * FPS; i++) {
    if (i === KNIP * FPS) await page.clock.fastForward(SPRONG);
    const ms = Math.round((i + 1) * 1000 / FPS) - Math.round(i * 1000 / FPS);
    await page.clock.runFor(ms);
    await page.evaluate((m) => window.__stap(m), ms);
    await page.screenshot({ path: `${dir}/${String(i).padStart(4, "0")}.jpg`, type: "jpeg", quality: 92 });
  }
  await browser.close();
})();
