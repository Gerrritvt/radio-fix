// Test van de titels uit de stream (ICY) als de verbinding blijft hangen, zoals op een telefoon
// bij wisselen tussen wifi en 4G: geen fout, maar er komt niets meer binnen. Een nep-ICY-server
// stuurt een nummer en blijft na 12 s hangen. Verwacht: de app verbindt na ~15 s opnieuw, en het
// nummer blijft intussen hard (de tracklijst is leeg, dus alleen ICY weet dat er muziek is).
// Echte klok, duurt ~50 s. Start eerst: python3 -m http.server 8123 (in de repo).
// Gebruik: node tools/e2e-icy-waakhond.js stukje.mp3
const fs = require("fs");
const http = require("http");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);

const METAINT = 16000;
function block(title) {
  const parts = [Buffer.alloc(METAINT)];
  if (!title) parts.push(Buffer.from([0]));
  else {
    const m = Buffer.from(`StreamTitle='${title}';`), len = Math.ceil(m.length / 16);
    const b = Buffer.alloc(1 + len * 16); b[0] = len; m.copy(b, 1); parts.push(b);
  }
  return Buffer.concat(parts);
}
let connections = 0;
const server = http.createServer((req, res) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Icy-MetaData",
    "access-control-expose-headers": "Icy-MetaInt, Icy-Br" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const n = ++connections;
  res.writeHead(200, { ...cors, "content-type": "audio/aac", "icy-metaint": String(METAINT), "icy-br": "32" });
  // Burst van 32 s (8 blokken van 4 s), daarna elke 4 s een blok. Eerste verbinding: na 3 blokken hangen.
  for (let i = 0; i < 8; i++) res.write(block(i === 0 ? "Testartiest - Testnummer" : null));
  let sent = 0;
  const timer = setInterval(() => {
    if (n === 1 && sent >= 3) return;          // hangen: niets meer sturen, verbinding blijft open
    res.write(block(null)); sent++;
  }, 4000);
  req.on("close", () => clearInterval(timer));
});

let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  await new Promise((r) => server.listen(8125, r));
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3,
    headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/api/tracks**", (r) => r.fulfill({ status: 200, body: '{"data":[]}',
    headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, body: "{}",
    headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
  // ICY-adres in de instellingen omzetten naar de nep-server.
  await context.addInitScript(() => {
    let c;
    Object.defineProperty(window, "RADIO_CONFIG", { configurable: true, get: () => c,
      set: (v) => { v.icy.url = "http://localhost:8125/icy"; c = v; } });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click("#play");

  const t0 = Date.now();
  const seen = new Set();
  let last = "";
  while (Date.now() - t0 < 48000) {
    const s = await page.evaluate(() => `${document.getElementById("kindText").textContent} | ${document.getElementById("volText").textContent} | ${document.getElementById("title").textContent}`);
    if (Date.now() - t0 > 3000) seen.add(s);
    if (s !== last) { last = s; console.log(`   +${((Date.now() - t0) / 1000).toFixed(0)} s  ${s}`); }
    await page.waitForTimeout(500);
  }
  const logText = await page.textContent("#log");
  check("opnieuw verbonden na hangen", String(connections >= 2), "true");
  check("logboek: verbinding weg gemeld", /Titels uit de stream: geen verbinding/.test(logText) ? "ja" : "nee", "ja");
  check("nummer bleef steeds hard", [...seen].join(" / "), "Muziek | Normaal | Testnummer");
  console.log("--- logboek ---\n" + logText);
  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  server.close();
  process.exit(fails ? 1 : 0);
})();
