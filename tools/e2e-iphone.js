// Test van de eigen speler (speler.js) in Chromium met de beperkingen van een iPhone: audio.volume alleen-lezen
// en <audio> met een live stream gaat om Web Audio heen. Meet het geluid dat er echt uitkomt.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-iphone.js stukje.mp3 (>= 60 s)
const fs = require("fs");
const { chromium, devices } = require("playwright");
const nepIcecast = require("./nep-icecast.js");
const mp3 = fs.readFileSync(process.argv[2]);
const cors = { "access-control-allow-origin": "*" };
let fails = 0;
const check = (name, ok, got) => { if (!ok) fails++; console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${got}`); };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function open(browser, { iphone = true, deadGraph = false, decoder = true } = {}) {
  const context = await browser.newContext({ ...devices[iphone ? "iPhone 15" : "Pixel 7"], timezoneId: "Europe/Amsterdam" });
  const ice = await nepIcecast(mp3);
  let song = null;
  await context.route("**/config.js*", async (r) => {
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()).replace("https://icecast.omroep.nl/radio2-bb-mp3", `http://localhost:${ice.address().port}/mp3`) });
  });
  await context.route("**/icecast.omroep.nl/**", (r) => r.abort());
  await context.route("**/api/tracks**", (r) => r.fulfill({ status: 200, body: JSON.stringify({ data: song ? [song] : [] }), headers: { "content-type": "application/json", ...cors } }));
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, body: "{}", headers: { "content-type": "application/json", ...cors } }));
  await context.route("**/api/charts/**", (r) => r.abort());
  if (!decoder) await context.route("**/lib/**", (r) => r.abort());
  await context.addInitScript(({ iphone, deadGraph }) => {
    // Vaste kloktijd buiten het nieuwsvenster (minuut 20), zodat alleen de tracklijst telt.
    const real = Date.now, base = new Date(); base.setMinutes(20, 0, 0);
    const shift = base.getTime() - real();
    const D = Date;
    window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(real() + shift); } static now() { return real() + shift; } };
    const connect = AudioNode.prototype.connect, taps = [];
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode || to instanceof MediaStreamAudioDestinationNode) { const a = this.context.createAnalyser(); a.fftSize = 32768; connect.call(this, a); taps.push(a); }
      return connect.call(this, to, ...rest);
    };
    window.__db = () => {
      let e = 0;
      for (const a of taps) { if (a.context.state !== "running") continue; const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); e += b.reduce((x, v) => x + v * v, 0) / b.length; }
      return Math.round(10 * Math.log10(e + 1e-12));
    };
    if (iphone) Object.defineProperty(HTMLMediaElement.prototype, "volume", { get: () => 1, set() {} });
    if (iphone || deadGraph) AudioContext.prototype.createMediaElementSource = function () { return this.createGain(); };
  }, { iphone, deadGraph });
  const page = await context.newPage();
  page.on("pageerror", (e) => check("geen fout in de pagina", false, e.message));
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.click("#play");
  const db = async () => { let m = []; for (let i = 0; i < 4; i++) { m.push(await page.evaluate(() => window.__db())); await sleep(500); } return m.reduce((a, b) => a + b) / m.length; };
  const text = (id) => page.textContent("#" + id);
  const setSong = async () => {
    const iso = (d) => page.evaluate((d) => new Date(Date.now() + d).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T"), d);
    song = { artist: "Test", title: "#12: Nummer", startdatetime: await iso(-40e3), enddatetime: await iso(300e3) };
  };
  return { page, ice, db, text, setSong, close: async () => { await context.close(); ice.closeAllConnections(); ice.close(); } };
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  await Promise.all([
    (async () => {
      const t = await open(browser);
      await sleep(5000);
      check("iPhone: eigen speler", /Speler: eigen/.test(await t.text("log")), (await t.text("log")).split("\n").pop());
      check("iPhone: herkenning luistert mee", /actief/.test(await t.page.textContent("#detectorInfo")), await t.page.textContent("#detectorInfo"));
      const soft = await t.db();
      check("iPhone: tussen de nummers echt zacht", soft < -24, soft + " dB");
      await t.setSong(); await sleep(5000);
      const loud = await t.db();
      check("iPhone: nummer hard", loud > soft + 12, loud + " dB");
      // Verbinding weg: het geluid moet doorspelen uit de buffer en daarna weer aansluiten.
      const before = t.ice.connections; t.ice.kill(); await sleep(400);
      const gap = await t.db(); await sleep(3000);
      check("iPhone: verbinding weg, muziek speelt door", gap > soft + 12, gap + " dB");
      const back = await t.db();
      check("iPhone: weer verbonden", t.ice.connections > before && back > soft + 12, `${t.ice.connections} verbindingen, ${back} dB`);
      // Stoppen en opnieuw starten.
      await t.page.click("#play"); await sleep(700);
      check("iPhone: stop is stil", (await t.db()) < -80, await t.text("statusText"));
      await t.page.click("#play"); await sleep(3000);
      const again = await t.db();
      check("iPhone: opnieuw starten", again > soft + 12, again + " dB");
      await t.close();
    })(),
    (async () => {
      const t = await open(browser, { decoder: false });
      await sleep(4000);
      const s = await t.page.evaluate(() => { const a = document.querySelector("audio"); return { muted: a.muted, paused: a.paused, t: a.currentTime }; });
      check("iPhone zonder decoder: speelt en is gedempt", s.muted && !s.paused && s.t > 1, JSON.stringify(s));
      await t.setSong(); await sleep(5000);
      check("iPhone zonder decoder: nummer hoorbaar", !(await t.page.evaluate(() => document.querySelector("audio").muted)), await t.text("statusText"));
      await t.close();
    })(),
    (async () => {
      const t = await open(browser, { iphone: false, deadGraph: true });
      await sleep(12000);
      const log = await t.text("log"), soft = await t.db();
      check("Web Audio krijgt niets binnen: overgestapt", /overstappen/.test(log) && soft > -60 && soft < -24, soft + " dB");
      await t.setSong(); await sleep(5000);
      const loud = await t.db();
      check("na overstappen: nummer hard", loud > soft + 12, loud + " dB");
      await t.close();
    })(),
    (async () => {
      const t = await open(browser, { iphone: false });
      await sleep(9000);
      const log = await t.text("log"), soft = await t.db();
      check("Android: gewone speler, geen overstap", /Speler: gewoon/.test(log) && !/overstappen/.test(log), soft + " dB");
      await t.setSong(); await sleep(5000);
      const loud = await t.db();
      check("Android: nummer hard", loud > soft + 12, loud + " dB");
      await t.close();
    })(),
  ]);
  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
