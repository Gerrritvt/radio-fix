// Test van de reclame vooraf (v23): Arrow plakt voor sommige verbindingen een spot vóór de uitzending. Ook: de app openen terwijl
// er al reclame is (startgeluid van het blok nog te horen, of al geweest). Echte klok, ~1 min. ffmpeg nodig.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-vooraf.js opname.mp3
// (opname: >= 110 s MP3 van 192 kbps; de laatste 24 s dienen als spots, dus die moeten anders klinken dan het begin)
const fs = require("fs");
const { execFileSync } = require("child_process");
const Core = require("../detector-core.js");
const { chromium, devices } = require("playwright");
const nepIcecast = require("./nep-icecast.js");
const mp3 = fs.readFileSync(process.argv[2]), RATE = 24000, SPOT = 12;
const spotA = mp3.subarray(mp3.length - SPOT * RATE), spotB = mp3.subarray(mp3.length - 2 * SPOT * RATE, mp3.length - SPOT * RATE);
const BURST = 22;                    // zoveel seconden loop je bij de nep-stream achter zonder spot
// Een stukje van de opname (1,5 s vanaf `sec`) doet alsof het het startgeluid van een reclameblok is.
function jingle(sec) {
  const pcm = execFileSync("ffmpeg", ["-v", "quiet", "-i", process.argv[2], "-ss", String(sec - 0.5), "-t", "3", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"]);
  const fx = new Core.FeatureExtractor(48000), frames = [];
  fx.push(new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)), (f) => frames.push(...f));
  return frames.slice(25 * 32, 100 * 32);
}
const json = { "content-type": "application/json", "access-control-allow-origin": "*" };
let fails = 0;

// spot(nr): wat krijgt verbinding nr vooraf? 1 = de korte verbinding vooraf, 2 = het geluid, 3 = de vergelijking, 4 = opnieuw verbonden.
// loud: [vroegst, laatst] moment (s na het eerste geluid) waarop het hard mag en moet zijn. lag: zoveel loop je dan achter.
const cases = [
  { name: "geen spot", spot: () => null, loud: [0, 3.6], lag: BURST },
  { name: "spot voor wie net begint: de eerste verbinding vangt hem op", spot: (n) => (n === 1 ? spotA : null), loud: [0, 3.6], lag: BURST },
  { name: "alleen het geluid krijgt een spot: opnieuw verbinden helpt", spot: (n) => (n === 2 ? spotA : null), loud: [3, 8.5], lag: BURST, log: /Reclame vooraf: geluid zacht/ },
  { name: "elke verbinding krijgt dezelfde spot", spot: () => spotA, loud: [3 + SPOT, 7.5 + SPOT], lag: BURST + SPOT, log: /Reclame vooraf voorbij/ },
  { name: "elke verbinding krijgt een andere spot", spot: (n) => (n % 2 ? spotB : spotA), loud: [3 + SPOT, 7.5 + SPOT], lag: BURST + SPOT, log: /Reclame vooraf voorbij/ },
  { name: "eigen speler (iPhone), elke verbinding een spot", own: true, spot: () => spotA, loud: [3 + SPOT, 7.5 + SPOT], lag: BURST + SPOT, log: /Reclame vooraf voorbij/ },
  { name: "eigen speler (iPhone), geen spot, later verbinding weg", own: true, spot: () => null, loud: [0, 3.6], lag: BURST, kill: 12 },
  { name: "vergelijken lukt niet: geluid aan", spot: (n) => (n === 3 ? false : null), loud: [0, 5.5], log: /lukt niet: geluid aan/ },
  { name: "verbinding weg tijdens een nummer: blijft hard", spot: () => null, loud: [0, 3.6], lag: BURST, kill: 12, wait: 44 },      // (wat al binnen was, 22 s, speelt eerst op)
  // De lijst zegt bij het openen al "reclame". Zonder deze controle bleef het geluid 59 s hard (hier; echt: 72 s).
  { name: "geopend vlak voor de reclame: zacht na het startgeluid", ads: true, jingle: 20, spot: () => null, loud: [0, 3.6], soft: [20, 24], lag: BURST, wait: 30 },
  { name: "geopend midden in de reclame: zacht zodra dat zeker is", ads: true, jingle: 100, spot: () => null, loud: [0, 3.6], soft: [36, 47], lag: BURST, wait: 50 },
];

async function run(browser, c) {
  const server = await nepIcecast(mp3);
  server.spot = c.spot;
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block" });
  const ts = Math.round(Date.now() / 1000) - 200;
  await context.route("**/icecast.omroep.nl/**", (r) => r.abort());
  await context.route("**/www.nporadio2.nl/**", (r) => r.abort());
  await context.route("**/www.arrow.nl/api/nowplaying**", (r) => r.fulfill({ status: 200, headers: json, body: JSON.stringify(c.ads ? {
    artist: "Commercial break", title: "ARROW C R - COMMERCIALS", timestamp: ts, state: "live_no_track", nextPollAt: Date.now() + 55e3,
    recentTracks: [{ artist: "GOLDEN EARRING", title: "RADAR LOVE", timestamp: ts }] } : {
    artist: "GOLDEN EARRING", title: "RADAR LOVE", timestamp: ts, state: "music", nextPollAt: (ts + 430) * 1000, recentTracks: [{ artist: "GOLDEN EARRING", title: "RADAR LOVE", timestamp: ts }] }) }));
  await context.addInitScript(({ port, frames }) => {
    localStorage.setItem("radiofix.settings", JSON.stringify({ station: "arrow" }));
    let cfg;
    Object.defineProperty(window, "RADIO_CONFIG", { configurable: true, get: () => cfg, set: (v) => { cfg = v; Object.assign(v.stations.arrow, { streamUrl: `http://localhost:${port}/`, bufferLagSec: 22 }); v.stations.arrow.compare.songTailSec -= 13; } });
    if (frames) {
      let j;
      Object.defineProperty(window, "RADIO_JINGLES", { configurable: true, get: () => j, set: (v) => { j = v; v.templates.find((t) => t.id === "arrow-start").frames = frames; } });
    }
    // Elke 50 ms: is er al geluid, en hoe hard staat de volumeknop echt (de laatste GainNode voor de uitgang)?
    window.line = [];
    const nodes = [], make = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () { const g = make.call(this); nodes.push(g); return g; };
    window.probe = () => {
      const on = document.getElementById("hero") && document.getElementById("hero").classList.contains("playing");
      const g = nodes.filter((x) => x.gain.value !== 1.4 && x.gain.value !== 0);      // (1,4 = versterker na de compressor, 0 = stille uitgang)
      window.line.push([Date.now(), on, Math.min(1, ...g.map((x) => x.gain.value))]);
    };
    setInterval(window.probe, 50);
  }, { port: server.address().port, frames: c.jingle && jingle(c.jingle) });
  const page = await context.newPage(), out = [];
  const ok = (good, text) => { if (!good) fails++; out.push(`  ${good ? "OK  " : "FOUT"} ${text}`); };
  page.on("pageerror", (e) => ok(false, "pageerror: " + e.message));
  await page.goto("http://localhost:8123/" + (c.own ? "?speler=eigen" : ""));
  await page.click("#play");
  await page.waitForSelector("#hero.playing");
  if (c.kill) { await page.waitForTimeout(c.kill * 1000); server.kill(); }
  await page.waitForTimeout(((c.wait || (c.kill ? 28 : c.loud[1] > 10 ? 26 : 12)) - (c.kill || 0)) * 1000);
  const { line, log } = await page.evaluate(() => ({ line: window.line, log: document.getElementById("log").textContent }));
  const t0 = line.find((x) => x[1])[0];
  const loudAt = (line.find((x) => x[1] && x[2] > 0.9) || [Infinity])[0];
  const at = (loudAt - t0) / 1000;
  ok(at >= c.loud[0] && at <= c.loud[1], `hard na ${at.toFixed(1)} s (verwacht ${c.loud.join(" tot ")})`);
  ok(line.filter((x) => x[1] && x[0] < loudAt - 400).every((x) => x[2] < 0.2), "tot dan zacht");
  const softAt = (line.find((x) => x[0] > loudAt && x[2] < 0.2) || [Infinity])[0];
  if (c.soft) {
    const s = (softAt - t0) / 1000;
    ok(s >= c.soft[0] && s <= c.soft[1], `weer zacht na ${s.toFixed(1)} s (verwacht ${c.soft.join(" tot ")})`);
    ok(line.filter((x) => x[0] > softAt).every((x) => x[2] < 0.2), "daarna steeds zacht");
  } else ok(line.filter((x) => x[0] > loudAt + 400).every((x) => x[2] > 0.9), "daarna steeds hard");
  if (c.lag) {
    const lags = [...log.matchAll(/Je loopt ([\d,]+) s achter/g)].map((m) => Number(m[1].replace(",", ".")));
    ok(lags.length === (c.kill ? 2 : 1) && lags.every((x) => Math.abs(x - c.lag) < 1), `achterstand gemeten: ${lags.join(" en ")} s (verwacht ${c.lag})`);
  }
  if (c.log) ok(c.log.test(log), `logboek: ${c.log}`);
  console.log(`${c.name} (${server.connections} verbindingen)\n${out.join("\n")}${out.some((x) => x.includes("FOUT")) ? "\n" + log.replace(/^/gm, "       | ") : ""}`);
  await context.close(); server.kill(); server.close();
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const only = process.argv[3], list = cases.filter((c) => !only || c.name.includes(only));
  // Vijf tegelijk (meer kan het geluid laten haperen), de langste eerst.
  const todo = [...list].reverse();
  await Promise.all([0, 1, 2, 3, 4].map(async () => { while (todo.length) await run(browser, todo.shift()); }));
  await browser.close();
  console.log(fails ? `${fails} FOUT` : "Alles goed");
  process.exit(fails ? 1 : 0);
})();
