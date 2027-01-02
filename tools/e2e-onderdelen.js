// Scenariotest in Chromium (Pixel 7) voor de vinkjes per onderdeel en "nieuws hoogstens 1x per N uur".
// De klok van de pagina is nep (Playwright clock), de tracklijst en de streams ook.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-onderdelen.js stukje.mp3
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);

const fmt = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T");
const at = (hhmmss) => new Date(`2026-12-18T${hhmmss}+01:00`).getTime();

// Nep-tracklijst: nummers tussen de nieuwsbulletins door.
const songs = [
  ["16:50:00", "16:57:00", "Queen", "Bohemian Rhapsody"],
  ["17:06:00", "17:10:00", "ABBA", "Dancing Queen"],
  ["18:20:00", "18:24:00", "Golden Earring", "Radar Love"],
];
const tracks = { data: songs.map(([s, e, artist, title]) => ({ artist, title, startdatetime: `2026-12-18T${s}`, enddatetime: `2026-12-18T${e}` })).reverse() };

// Nep-ICY-stream (AAC, 32 kbps): eerst programma, dan een nummer dat nog loopt.
function icyBody(titles) {
  const metaint = 16000, parts = [];
  titles.forEach((t) => {
    parts.push(Buffer.alloc(metaint));
    if (t === null) { parts.push(Buffer.from([0])); return; }
    const m = Buffer.from(`StreamTitle='${t}';`);
    const len = Math.ceil(m.length / 16);
    const block = Buffer.alloc(1 + len * 16); block[0] = len; m.copy(block, 1);
    parts.push(block);
  });
  return Buffer.concat(parts);
}
let icyTitles = [];

let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3,
    headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.fulfill({ status: 200, body: icyBody(icyTitles),
    headers: { "content-type": "audio/aac", "icy-metaint": "16000", "icy-br": "32", "access-control-allow-origin": "*",
      "access-control-expose-headers": "Icy-Br, Icy-MetaInt" } }));
  await context.route("**/api/tracks**", (r) => r.fulfill({ status: 200, body: JSON.stringify(tracks),
    headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
    body: JSON.stringify({ data: { radioBroadcasts: { data: [{ name: "Testprogramma", radioPresenters: [{ name: "Test DJ" }] }] } } }) }));
  // Speeltijd van het geluid volgt de nepklok (anders lijkt elke sprong in de tijd een hapering).
  await context.addInitScript(() => {
    delete window.PerformanceObserver;      // de nep-stream is een eindig bestand: dat is hier geen weggevallen verbinding
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000 - 0.0004321; },   // met breuk: zoals echte currentTime
      set(v) { real.set.call(this, v); },
    });
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  await page.clock.install({ time: at("16:58:00") });
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Eenvoudige pagina (v10): de schakelaars zitten achter "Aanpassen", de samenvatting staat er al.
  const visible = (sel) => page.evaluate((q) => document.querySelector(q).checkVisibility(), sel);
  check("schakelaars eerst verborgen", String(await visible("#hear-dj")), "false");
  check("logboek eerst verborgen", String(await visible("#log")), "false");
  const sum = () => page.evaluate(() => `${document.getElementById("sumOn").textContent} | ${document.getElementById("sumOffWord").textContent}: ${document.getElementById("sumOff").textContent}`);
  check("samenvatting standaard", await sum(), "Muziek, nieuws (1× per 2 uur), weer en verkeer | Heel zacht: DJ en reclame");
  await page.click("#adjust > summary");
  check("na 'Aanpassen' zichtbaar", String(await visible("#hear-dj")), "true");
  const openAdjust = () => page.evaluate(() => { document.getElementById("adjust").open = true; });

  await page.click("#play");
  await page.clock.runFor(3000);

  const state = async () => page.evaluate(() => ({
    status: document.getElementById("statusText").textContent,
    kind: document.getElementById("kindText").textContent,
    vol: document.getElementById("volText").textContent,
    title: document.getElementById("title").textContent,
    news: document.getElementById("newsInfo").textContent,
  }));
  const goTo = async (hhmmss) => {
    const target = at(hhmmss);
    const nowMs = await page.evaluate(() => Date.now());
    if (target > nowMs + 2000) await page.clock.fastForward(target - nowMs - 2000);
    await page.waitForTimeout(300);   // echte tijd: tracklijst ophalen na de sprong (anders "geen info")
    await page.clock.runFor(2000);
    const s = await state();
    console.log(`-- ${hhmmss}  ${s.kind} | ${s.vol} | ${s.status} | ${s.title}`);
    return s;
  };

  let s = await goTo("16:58:10");
  check("na een nummer: DJ zacht", `${s.kind}/${s.vol}`, "DJ en tussendoor/Zachter");
  s = await goTo("17:02:00");
  check("nieuws 17:00 (eerste keer): hoorbaar", `${s.kind}/${s.vol}`, "Nieuws/Normaal");
  s = await goTo("17:06:30");
  check("nummer: hoorbaar", `${s.kind}/${s.vol}/${s.title}`, "Muziek/Normaal/Dancing Queen");
  s = await goTo("18:02:00");
  check("nieuws 18:00: al gehoord, zacht", `${s.kind}/${s.vol}`, "Nieuws/Zachter");
  check("reden", s.status, /al gehoord om 17:00/);
  s = await goTo("18:21:00");
  check("nummer na nieuws", `${s.kind}/${s.vol}`, "Muziek/Normaal");
  s = await goTo("19:02:00");
  check("nieuws 19:00: weer hoorbaar", `${s.kind}/${s.vol}`, "Nieuws/Normaal");
  check("info onder Nieuws", s.news, /Gehoord om 19:00 · volgende om 21:00/);

  // Elk uur
  await page.click('input[name="newsEvery"][value="1"]');
  s = await goTo("20:02:00");
  check("elk uur: 20:00 hoorbaar", `${s.kind}/${s.vol}`, "Nieuws/Normaal");

  // DJ aan, nieuws uit, stil-stand
  await page.click("#hear-dj");
  await page.click("#hear-news");
  check("samenvatting na wijzigen", await sum(), "Muziek, weer, verkeer en DJ | Heel zacht: Nieuws en reclame");
  s = await goTo("20:20:00");
  check("DJ aan: tussen nummers hoorbaar", `${s.kind}/${s.vol}`, "DJ en tussendoor/Normaal");
  s = await goTo("21:02:00");
  check("nieuws uit: zacht", `${s.kind}/${s.vol}`, "Nieuws/Zachter");
  await page.click("#override");
  s = await goTo("21:02:10");
  check("toch harder", `${s.vol}`, "Normaal");
  check("toch harder: reden", s.status, /Toch harder/);
  await page.click("#muteBtn");
  s = await goTo("21:02:30");
  check("stil voor 3 min", `${s.vol}`, "Stil");

  // Weer en verkeer rond half (geschat op tijd): standaard aan (v10). DJ staat hier aan.
  s = await goTo("21:31:30");
  check("weer rond half, standaard aan: hoorbaar", `${s.kind}/${s.vol}`, "Weer/Normaal");
  await page.click("#hear-weather");
  s = await goTo("21:31:35");
  check("weer uit: zacht", `${s.kind}/${s.vol}`, "Weer/Zachter");
  await page.click("#hear-traffic");
  s = await goTo("21:32:30");
  check("verkeer uit: zacht", `${s.kind}/${s.vol}`, "Verkeer/Zachter");
  await page.click("#hear-traffic");
  s = await goTo("21:32:40");
  check("verkeer weer aan: hoorbaar", `${s.kind}/${s.vol}`, "Verkeer/Normaal");
  s = await goTo("21:34:00");
  check("daarna weer DJ (aan)", `${s.kind}/${s.vol}`, "DJ en tussendoor/Normaal");
  await page.click("#hear-weather");

  // Na herladen: instellingen en 'laatst gehoord' blijven bewaard.
  await page.reload();
  const kept = await page.evaluate(() => ({
    dj: document.getElementById("hear-dj").checked, news: document.getElementById("hear-news").checked,
    music: document.getElementById("hear-music").checked,
    every: document.querySelector('input[name="newsEvery"]:checked').value,
  }));
  check("bewaard na herladen", JSON.stringify(kept), JSON.stringify({ dj: true, news: false, music: true, every: "1" }));

  // ICY: de stream zegt al dat er een nummer loopt, de tracklijst nog niet.
  icyTitles = ["NPO Radio 2 - Testprogramma - NPO", ...Array(19).fill(null), "Testartiest - Testnummer", ...Array(9).fill(null)];
  await openAdjust();
  await page.click("#hear-dj");   // DJ weer uit
  await page.click("#play");
  await page.waitForFunction(() => document.getElementById("kindText").textContent !== "Radio");
  await page.waitForTimeout(1000);   // echte tijd voor het ophalen van de ICY-stream
  await page.clock.runFor(2000);
  s = await state();
  check("ICY-titel: muziek voordat de tracklijst het weet", `${s.kind}/${s.vol}/${s.title}`, "Muziek/Normaal/Testnummer");

  // Instellingen van v9 (weer en verkeer uit, zonder hearV): eenmalig weer en verkeer aan.
  await page.click("#play");   // stoppen
  await page.evaluate(() => localStorage.setItem("radiofix.settings", JSON.stringify({ duckLevel: 0.25, newsEveryH: 2,
    hear: { music: true, news: true, weather: false, traffic: false, dj: false, ads: false } })));
  await page.reload();
  const hearState = () => page.evaluate(() => ({ weather: document.getElementById("hear-weather").checked,
    traffic: document.getElementById("hear-traffic").checked, dj: document.getElementById("hear-dj").checked,
    duck: document.querySelector('input[name="duckLevel"]:checked').value, hearV: JSON.parse(localStorage.getItem("radiofix.settings")).hearV }));
  check("v9-instellingen: weer en verkeer eenmalig aan", JSON.stringify(await hearState()),
    JSON.stringify({ weather: true, traffic: true, dj: false, duck: "0.25", hearV: 2 }));
  await openAdjust();
  await page.click("#hear-weather");   // zelf weer uit: moet zo blijven
  await page.reload();
  check("daarna zelf uitgezet: blijft uit", String((await hearState()).weather), "false");

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
