// Speelt een stuk van een opname (tools/analyse/opnemen.py) na in de app, in Chromium (Pixel 7),
// alsof het live is: de klok van de pagina loopt mee met de opname (plus de Icecast-buffer),
// en de tracklijst geeft alleen wat er toen al in stond. Zonder ICY-titels (alleen tracklijst).
// Start eerst: python3 -m http.server 8123 (in de repo).
// Gebruik: node tools/naspelen.js rec 16:58:30 570
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, devices } = require("playwright");
const [dir, startHms, secs = "300"] = process.argv.slice(2);
const cfgText = fs.readFileSync(path.join(__dirname, "../config.js"), "utf8");
const bufferLag = Number(/bufferLagSec:\s*([\d.]+)/.exec(cfgText)[1]);

const tm = fs.readFileSync(path.join(dir, "timemap.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const C = Math.min(...tm.map((x) => x.t - x.pos / 24000));               // live-tijd van audio-seconde 0
const day = new Date(C * 1000).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
const L0 = new Date(`${day}T${startHms}+01:00`).getTime() / 1000;        // live-tijd van het begin
const a0 = L0 - C;
const clip = path.join(require("os").tmpdir(), `naspelen-${process.pid}.mp3`);
execFileSync("ffmpeg", ["-v", "quiet", "-y", "-ss", String(a0), "-t", String(Number(secs) + 30), "-i", path.join(dir, "stream.mp3"), "-c", "copy", clip]);
const mp3 = fs.readFileSync(clip);

// Tracklijst zoals die op elk moment was (eerste keer gezien).
const seen = new Map();
for (const line of fs.readFileSync(path.join(dir, "tracks.jsonl"), "utf8").trim().split("\n")) {
  const d = JSON.parse(line);
  for (const t of d.data || []) if (!seen.has(t.startdatetime)) seen.set(t.startdatetime, { t: d.t, track: t });
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  const T0 = (L0 + bufferLag) * 1000;     // app-tijd waarop het begin van het stuk te horen is
  let realStart = Date.now();
  const fakeNow = () => T0 + (Date.now() - realStart);
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3,
    headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  await context.route("**/api/tracks**", (r) => {
    const data = [...seen.values()].filter((x) => x.t * 1000 <= fakeNow()).map((x) => x.track)
      .sort((a, b) => b.startdatetime.localeCompare(a.startdatetime));
    r.fulfill({ status: 200, body: JSON.stringify({ data }), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.clock.install({ time: T0 });
  await page.goto("http://localhost:8123/?naspelen=" + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.clock.setSystemTime(T0);
  realStart = Date.now();
  await page.click("#play");
  let last = "";
  const fmt = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam" });
  while (Date.now() - realStart < Number(secs) * 1000) {
    const s = await page.evaluate(() => ({
      now: Date.now(), t: document.querySelector("audio").currentTime,
      k: document.getElementById("kindText").textContent, v: document.getElementById("volText").textContent,
      st: document.getElementById("statusText").textContent, ti: document.getElementById("title").textContent,
    }));
    const line = `${s.k} | ${s.v} | ${s.st.replace(/\d+:\d+$/, "")} | ${s.ti}`;
    if (line !== last) {
      last = line;
      console.log(`app ${fmt(s.now)} = live ${fmt(s.now - bufferLag * 1000)}  audio ${s.t.toFixed(1).padStart(6)}s  ${line}`);
    }
    await page.waitForTimeout(250);
  }
  console.log("--- logboek ---\n" + await page.textContent("#log"));
  await browser.close();
  fs.unlinkSync(clip);
})();
