// Scenariotest (v11) voor de Top 2000: lijst ophalen, nummers herkennen, "Nu"-kaart, zoeken,
// bewaren, seintje vooraf, en de kaart vóór, tijdens en na de uitzending. Nepklok en nep-lijst
// (2000 nummers, 12 per uur vanaf 25-12 00:02), nep-tracklijst. Moet "Alles goed" geven.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-top2000.js stukje.mp3
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);

const fmt = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T");
const T0 = Date.parse("2026-12-25T00:02:00+01:00");
// Geplande tijd van plek p: in volgorde van uitzenden (2000 eerst), 12 per uur, om de 290 s.
const planned = (p) => { const i = 2000 - p; return T0 + Math.floor(i / 12) * 3600e3 + (i % 12) * 290e3; };
const special = {
  1: ["Queen", "Bohemian Rhapsody", "stale", 1],
  11: ["Dire Straits", "Brothers In Arms (Albumversie)", "risen", 14],
  50: ["Eagles", "Hotel California", "fallen", 40],
  56: ["Youp van 't Hek", "Flappie", "risen", 1656],
  90: ["Sam Fender & Olivia Dean", "Rein Me In", "new", 0],
  542: ["Elton John", "Rocket Man", "fallen", 300],
  543: ["Simon & Garfunkel", "The Boxer", "risen", 600],
  544: ["Guns N' Roses", "Sweet Child O' Mine", "risen", 560],
  545: ["Golden Earring", "Radar Love", "fallen", 500],
  700: ["Eagles", "Hotel California (Live)", "risen", 900],
};
const chart = {
  chartDate: "2026-12-25 00:00:00", editionIsActive: false, slug: "npo-radio-2-top-2000-van-2026-12-25",
  positions: Array.from({ length: 2000 }, (_, k) => {
    const p = k + 1, [artist, title, type, previous] = special[p] || [`Artiest ${p}`, `Nummer ${p}`, p % 2 ? "risen" : "fallen", p % 2 ? p + 7 : p - 3];
    const t = planned(p);
    return {
      broadcastTime: new Date(t).toISOString(), broadcastUnixTime: t, id: `id-${p}`, totalPositions: 1,
      position: { current: p, previous, type, label: "" },
      track: { artist, title, id: `id-${p}`, coverUrl: null, isAvailable: true },
    };
  }),
};

let tracks = { data: [] };
const song = (artist, title, startMs, durSec) => ({ artist, title, startdatetime: fmt(startMs), enddatetime: fmt(startMs + durSec * 1000),
  image_url_400x400: "http://localhost:8123/icons/icon-192.png" });

let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  // channel "chromium" (nieuwe headless-modus): alleen daarin werken meldingen.
  const browser = await chromium.launch({ channel: "chromium", args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  await context.grantPermissions(["notifications"], { origin: "http://localhost:8123" });
  const json = (body) => ({ status: 200, body: JSON.stringify(body), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  let chartUrls = [];
  await context.route("**/api/charts/**", (r) => { chartUrls.push(r.request().url()); r.fulfill(json(chart)); });
  await context.route("**/api/tracks**", (r) => r.fulfill(json(tracks)));
  await context.route("**/api/miniplayer/**", (r) => r.fulfill(json({ data: { radioBroadcasts: { data: [{ name: "Top 2000", radioPresenters: [] }] } } })));
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3,
    headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  // Speeltijd van het geluid volgt de nepklok (anders lijkt elke sprong in de tijd een hapering).
  await context.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000; },
      set(v) { real.set.call(this, v); },
    });
  });

  const text = (page, sel) => page.evaluate((q) => { const el = document.querySelector(q); return el ? el.textContent.replace(/\s+/g, " ").trim() : "(weg)"; }, sel);
  const hidden = (page, sel) => page.evaluate((q) => String(!document.querySelector(q).checkVisibility()), sel);
  async function open(at, clear) {
    const page = await context.newPage();
    page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
    await page.clock.install({ time: at });
    await page.goto("http://localhost:8123/?e2e=" + Date.now());
    if (clear) { await page.evaluate(() => localStorage.clear()); await page.reload(); }
    await page.waitForFunction(() => !document.getElementById("t2kCard").hidden, null, { timeout: 5000 }).catch(() => {});
    return page;
  }
  // Nepklok vooruit, en dan even echt wachten: de nep-API's antwoorden in echte tijd.
  async function run(page, ms) {
    await page.clock.runFor(ms);
    await page.waitForTimeout(400);
    await page.clock.runFor(1000);
  }

  // ---------- vóór de Top 2000 (21-12, 16:00) ----------
  console.log("-- vóór de Top 2000");
  let page = await open(Date.parse("2026-12-21T16:00:00+01:00"), true);
  check("lijst van dit jaar opgehaald", chartUrls[0] || "", /npo-radio-2-top-2000-van-2026-12-25$/);
  check("kaart zichtbaar", await hidden(page, "#t2kCard"), "false");
  check("aftellen", await text(page, "#t2kStatus"), "Begint vrijdag 25 december om 00:00: nog 3 dagen en 8 uur.");
  check("als eerste", await text(page, "#t2kNext .t2k-row:first-child"), /^2000 Nummer 2000 Artiest 2000 · vr 25 dec rond 00:02/);
  check("geen eigen nummers", await hidden(page, "#t2kFavBox"), "true");

  // Herkennen: andere schrijfwijzen in tracklijst en stream.
  const find = (a, t) => page.evaluate(([a, t]) => { const e = window.RadioTop2000.find(a, t); return e ? String(e.p) : "-"; }, [a, t]);
  check("hoofdletters", await find("ELTON JOHN", "rocket man"), "542");
  check("zonder (Albumversie)", await find("Dire Straits", "Brothers In Arms"), "11");
  check("& = and", await find("Simon and Garfunkel", "The Boxer"), "543");
  check("leestekens", await find("Guns N Roses", "Sweet Child O Mine"), "544");
  check("deel van de artiesten", await find("Sam Fender", "Rein Me In"), "90");
  check("toevoeging na ' - '", await find("Queen", "Bohemian Rhapsody - Remastered 2011"), "1");
  check("twee versies: gewone", await find("Eagles", "Hotel California"), "50");
  check("twee versies: live", await find("Eagles", "Hotel California (Live)"), "700");
  check("andere artiest", await find("Iemand Anders", "Rocket Man"), "-");
  check("staat er niet in", await find("Elton John", "Nikita"), "-");

  // "Nu"-kaart met een nummer uit de lijst.
  const now0 = Date.parse("2026-12-21T16:00:00+01:00");
  tracks = { data: [song("Elton John", "Rocket man", now0 - 60e3, 280)] };
  await page.click("#play");
  await run(page, 4000);
  check("plek in de Nu-kaart", await text(page, "#t2k"), /^Top 2000 #542 ▼ 242 Te horen wo 30 dec rond 01:31$/);
  check("hoes zichtbaar", await page.evaluate(() => { const i = document.getElementById("cover"); return !i.hidden && i.src.endsWith("icon-192.png") ? "ja" : "nee"; }), "ja");
  check("meldingsbalk", await page.evaluate(() => navigator.mediaSession.metadata ? navigator.mediaSession.metadata.album : "-"), "Top 2000 · #542");
  await page.click("#t2k .star");
  await run(page, 1000);
  check("bewaard via de Nu-kaart", await text(page, "#t2kFavs"), /^542 Rocket Man Elton John · wo 30 dec rond 01:31/);
  check("ster aan", await page.evaluate(() => document.querySelector("#t2k .star").classList.contains("on") ? "aan" : "uit"), "aan");

  // Zoeken.
  await page.fill("#t2kQuery", "bohemian");
  check("zoeken op titel", await text(page, "#t2kResults .t2k-row:first-child"), /^1 Bohemian Rhapsody Queen · do 31 dec rond 22:/);
  await page.fill("#t2kQuery", "eagles hotel");
  check("zoeken op artiest en titel", await page.evaluate(() => [...document.querySelectorAll("#t2kResults .pos")].map((x) => x.textContent).join(",")), "50,700");
  await page.fill("#t2kQuery", "xyzzy");
  check("niets gevonden", await text(page, "#t2kResults"), "Niet gevonden in de Top 2000");
  await page.fill("#t2kQuery", "flappie");
  await page.click("#t2kResults .star");
  await page.fill("#t2kQuery", "");
  check("twee eigen nummers, op volgorde", await page.evaluate(() => [...document.querySelectorAll("#t2kFavs .pos")].map((x) => x.textContent).join(",")), "542,56");
  await page.click(".t2k-facts > summary");
  check("weetjes", await text(page, "#t2kFacts"), /Op 1: Queen – Bohemian Rhapsody, net als vorig jaar\..*1 nieuwe nummers\. De hoogste: #90.*Grootste stijger: Youp van 't Hek – Flappie, van #1656 naar #56\./);
  check("nummer zonder Top 2000", await (async () => {
    tracks = { data: [song("Iemand Anders", "Nieuw Liedje", now0 + 290e3, 200)] };
    await run(page, 300e3);
    return (await hidden(page, "#t2k")) + "/" + (await page.evaluate(() => navigator.mediaSession.metadata.album));
  })(), "true/Radio Fix");
  await page.close();

  // ---------- tijdens de Top 2000 ----------
  // #545 begint 3 min later dan gepland; de rest van dat uur schuift mee. Rocket Man (#542, bewaard)
  // komt dan ~14 min later: na 4,5 min volgt een seintje.
  console.log("-- tijdens de Top 2000");
  const s545 = planned(545) + 180e3;
  tracks = { data: [song("Golden Earring", "Radar Love", s545, 420)] };
  page = await open(s545 + 40e3, false);
  await page.click("#play");
  await run(page, 4000);
  check("Nu-kaart", await text(page, "#t2k"), /^Top 2000 #545 ▼ 45/);
  check("status", await text(page, "#t2kStatus"), "Nu: #545 Golden Earring – Radar Love. Nog 544 te gaan. Loopt 3 min achter op het schema.");
  check("straks (3 min later)", await text(page, "#t2kNext .t2k-row:first-child"), new RegExp(`^544 Sweet Child O' Mine Guns N' Roses · over 4 min`));
  check("eigen nummers", await text(page, "#t2kFavs"), new RegExp(`^542 Rocket Man Elton John · over 1[34] min.*56 Flappie`));
  await page.evaluate(() => navigator.serviceWorker.ready);
  const notes = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title} | ${n.body}`).join(" / "));
  check("nog geen seintje", await notes(), "");
  await run(page, 270e3);
  check("seintje 10 min van tevoren", await notes(), /^Zo meteen: Rocket Man \| #542 Elton John · over ongeveer (9|10) min$/);
  check("bijna aan de beurt", await page.evaluate(() => document.querySelector("#t2kFavs .t2k-row").classList.contains("soon") ? "ja" : "nee"), "ja");
  check("tijd voorbij, nog niet gedraaid", await text(page, "#t2kNext .t2k-row:first-child"), /^544 Sweet Child O' Mine Guns N' Roses · zo meteen/);
  // Nummer afgelopen: tussen de nummers staat in de Nu-kaart wat er hierna komt.
  await run(page, 180e3);
  check("hierna", await text(page, "#t2k"), "Hierna #544 Guns N' Roses – Sweet Child O' Mine");
  check("net geweest", await text(page, "#t2kStatus"), /^Net geweest: #545 Golden Earring – Radar Love\./);
  await page.close();
  // Herladen: geen tweede seintje voor hetzelfde nummer (wel nog zichtbaar).
  page = await open(planned(542) + 120e3, false);
  await run(page, 20e3);
  check("geen dubbel seintje", await notes(), /^Zo meteen: Rocket Man [^/]*$/);
  check("volgens schema", await text(page, "#t2kStatus"), /^Volgens het schema rond #542\. Nog 541 te gaan\.$/);
  await page.close();

  // ---------- na de Top 2000 ----------
  console.log("-- na de Top 2000");
  chartUrls = [];
  page = await open(Date.parse("2027-01-02T12:00:00+01:00"), false);
  check("in januari de lijst van vorig jaar", chartUrls[0] || "", /npo-radio-2-top-2000-van-2026-12-25$/);
  check("afgelopen", await text(page, "#t2kStatus"), "Afgelopen. Op 1: Queen – Bohemian Rhapsody.");
  check("eigen nummer gedraaid", await text(page, "#t2kFavs .t2k-row:first-child"), /^542 Rocket Man Elton John · gedraaid wo 30 dec/);
  await page.close();
  chartUrls = [];
  page = await open(Date.parse("2027-01-20T12:00:00+01:00"), false);
  await page.waitForTimeout(500);
  check("na half januari weg", await hidden(page, "#t2kCard"), "true");
  check("en niet meer opgehaald", String(chartUrls.length), "0");
  await page.close();

  await browser.close();
  console.log(fails ? `${fails} FOUT(EN)` : "Alles goed");
  process.exit(fails ? 1 : 0);
})();
