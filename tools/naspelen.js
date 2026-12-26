// Speelt een stuk van een opname (tools/analyse/opnemen.py) na in de app, in Chromium (Pixel 7),
// alsof het live is: de klok van de pagina loopt mee met de opname (plus de Icecast-buffer),
// en de tracklijst geeft alleen wat er toen al in stond. Titels uit de stream: alleen als je ook een
// map met de opname van radio2-sb-aac meegeeft (opnemen.py met die stream-URL).
// Start eerst: python3 -m http.server 8123 (in de repo). Andere versie testen: APP=http://localhost:poort
// Gebruik: node tools/naspelen.js rec 16:58:30 570 [aac-map]
// TOESTEL=iphone: bootst de beperkingen van een iPhone na (volume alleen-lezen, <audio> met een live stream
// gaat om Web Audio heen). De kolom dB is het geluid dat er echt uitkomt, gemeten vlak voor de luidspreker.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, devices } = require("playwright");
const http = require("http");
const nepIcecast = require("./nep-icecast.js");
const IPHONE = process.env.TOESTEL === "iphone";
const APP = process.env.APP || "http://localhost:8123";
const [dir, startHms, secs = "300", aacDir] = process.argv.slice(2);
const cfgText = fs.readFileSync(path.join(__dirname, "../config.js"), "utf8");
const bufferLag = Number(/bufferLagSec:\s*([\d.]+)/.exec(cfgText)[1]);

const tm = fs.readFileSync(path.join(dir, "timemap.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const C = Math.min(...tm.map((x) => x.t - x.pos / 24000));               // live-tijd van audio-seconde 0
const day = new Date(C * 1000).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
const L0 = new Date(`${day}T${startHms}+01:00`).getTime() / 1000;        // live-tijd van het begin
const a0 = L0 - C;
const clip = path.join(require("os").tmpdir(), `naspelen-${process.pid}.mp3`);
execFileSync("ffmpeg", ["-v", "quiet", "-y", "-ss", String(a0), "-t", String(Number(secs) + 40), "-i", path.join(dir, "stream.mp3"), "-c", "copy", clip]);
const mp3 = fs.readFileSync(clip);

// Tracklijst zoals die op elk moment was (eerste keer gezien).
const seen = new Map();
for (const line of fs.readFileSync(path.join(dir, "tracks.jsonl"), "utf8").trim().split("\n")) {
  const d = JSON.parse(line);
  for (const t of d.data || []) if (!seen.has(t.startdatetime)) seen.set(t.startdatetime, { t: d.t, track: t });
}

// Nep-ICY-server: de opgenomen titels, met ~60 s geschiedenis bij het verbinden en daarna live.
function icyServer(fakeNow) {
  const RATE = 4000, MI = 16000;
  const lines = (f) => fs.readFileSync(path.join(aacDir, f), "utf8").trim().split("\n").map(JSON.parse);
  const c0 = Math.min(...lines("timemap.jsonl").map((x) => x.t - x.pos / RATE));
  const metas = lines("meta.jsonl");
  const titleAt = (pos) => { let v = null; for (const m of metas) if (m.pos <= pos) v = m; return v; };
  const server = http.createServer((req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Icy-MetaData", "access-control-expose-headers": "Icy-Br, Icy-MetaInt" };
    if (req.method === "OPTIONS") { res.writeHead(200, cors); return res.end(); }
    res.writeHead(200, { "content-type": "audio/aac", "icy-metaint": String(MI), "icy-br": "32", ...cors });
    const livePos = () => (fakeNow() / 1000 - c0) * RATE;
    let pos = Math.max(0, Math.ceil((livePos() - 60 * RATE) / MI) * MI), sent = null;
    const tick = () => {
      while (pos + MI <= livePos()) {
        pos += MI;
        const m = titleAt(pos);
        let meta = Buffer.from([0]);
        if (m && m !== sent) {
          const b = Buffer.from(m.m), n = Math.ceil(b.length / 16);
          meta = Buffer.alloc(1 + n * 16); meta[0] = n; b.copy(meta, 1); sent = m;
        }
        res.write(Buffer.concat([Buffer.alloc(MI), meta]));
      }
    };
    const timer = setInterval(tick, 200); tick();
    req.on("close", () => clearInterval(timer));
  });
  return new Promise((ok) => server.listen(0, () => ok(server)));
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices[IPHONE ? "iPhone 15" : "Pixel 7"], timezoneId: "Europe/Amsterdam" });
  await context.addInitScript((iphone) => {
    // Meet wat er naar de luidspreker (of naar de MediaStream voor <audio>) gaat.
    const connect = AudioNode.prototype.connect, taps = window.__taps = [];
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode || to instanceof MediaStreamAudioDestinationNode) {
        const a = this.context.createAnalyser(); a.fftSize = 32768; connect.call(this, a); taps.push(a);
      }
      return connect.call(this, to, ...rest);
    };
    window.__db = () => {
      if (window.__direct && !document.querySelector("audio").srcObject) return document.querySelector("audio").muted ? "gedempt" : "vol, niet te regelen";
      let e = 0;
      for (const a of taps) { if (a.context.state !== "running") continue; const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); e += b.reduce((x, v) => x + v * v, 0) / b.length; }
      return (10 * Math.log10(e + 1e-12)).toFixed(0) + " dB";
    };
    if (!iphone) return;
    Object.defineProperty(HTMLMediaElement.prototype, "volume", { get: () => 1, set() {} });
    AudioContext.prototype.createMediaElementSource = function () { window.__direct = true; return this.createGain(); };
  }, IPHONE);
  const T0 = (L0 + bufferLag) * 1000;     // app-tijd waarop het begin van het stuk te horen is
  let realStart = Date.now();
  const fakeNow = () => T0 + (Date.now() - realStart);
  const ice = await nepIcecast(mp3);
  const icy = aacDir ? await icyServer(fakeNow) : null;
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  await context.route("**/config.js*", async (r) => {
    const res = await r.fetch();
    let body = (await res.text()).replace("https://icecast.omroep.nl/radio2-bb-mp3", `http://localhost:${ice.address().port}/mp3`);
    if (icy) body = body.replace("https://icecast.omroep.nl/radio2-sb-aac", `http://localhost:${icy.address().port}/icy`);
    r.fulfill({ response: res, body });
  });
  await context.route("**/api/tracks**", (r) => {
    const data = [...seen.values()].filter((x) => x.t * 1000 <= fakeNow()).map((x) => x.track)
      .sort((a, b) => b.startdatetime.localeCompare(a.startdatetime));
    r.fulfill({ status: 200, body: JSON.stringify({ data }), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.clock.install({ time: T0 });
  await page.goto(APP + "/?naspelen=" + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.clock.setSystemTime(T0);
  realStart = Date.now();
  await page.click("#play");
  let last = "", shown = 0;
  const fmt = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam" });
  while (Date.now() - realStart < Number(secs) * 1000) {
    const s = await page.evaluate(() => ({
      now: Date.now(), t: document.querySelector("audio").currentTime, db: window.__db(),
      k: document.getElementById("kindText").textContent, v: document.getElementById("volText").textContent,
      st: document.getElementById("statusText").textContent, ti: document.getElementById("title").textContent,
    }));
    const line = `${s.k} | ${s.v} | ${s.st.replace(/\d+:\d+$/, "")} | ${s.ti}`;
    // Bij een wissel, en daarna elke 15 s het gemeten geluid.
    if (line !== last || Date.now() - shown > 15000) {
      if (line !== last) await page.waitForTimeout(2000);     // het volume loopt in 1,5 s terug
      s.db = await page.evaluate(() => window.__db());
      last = line; shown = Date.now();
      console.log(`app ${fmt(s.now)} = live ${fmt(s.now - bufferLag * 1000)}  audio ${s.t.toFixed(1).padStart(6)}s  ${s.db.padStart(7)}  ${line}`);
    }
    await page.waitForTimeout(250);
  }
  console.log("--- logboek ---\n" + await page.textContent("#log"));
  await browser.close();
  ice.closeAllConnections(); ice.close();
  if (icy) { icy.closeAllConnections(); icy.close(); }
  fs.unlinkSync(clip);
})();
