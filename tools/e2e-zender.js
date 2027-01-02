// Test van de zenderkeuze (v22): NPO Radio 2 en Arrow Classic Rock, met nep-streams. Echte klok, ~40 s.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-zender.js stukje.mp3 (>= 60 s)
const fs = require("fs");
const { chromium, devices } = require("playwright");
const nepIcecast = require("./nep-icecast.js");
const mp3 = fs.readFileSync(process.argv[2]);
const json = { "content-type": "application/json", "access-control-allow-origin": "*" };
let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

// Nep-lijst van Arrow: het nummer van nu, begonnen `ago` s geleden en `len` s lang. null = de site is onbereikbaar.
let arrowSong = null;
const arrowList = () => {
  const { artist, title, ago, len } = arrowSong, ts = Math.round(Date.now() / 1000 - ago);
  arrowSong.ts = arrowSong.ts || ts;
  const old = { artist: "THE WHO", title: "MY GENERATION", timestamp: arrowSong.ts - 200, isNowPlaying: false };
  return { artist, title, timestamp: arrowSong.ts, recentTracks: [{ artist, title, timestamp: arrowSong.ts, isNowPlaying: true }, old],
    hasCurrentTrack: true, nextPollAt: (arrowSong.ts + len + 30) * 1000, state: "music", ...arrowSong.now };
};

(async () => {
  const npo = await nepIcecast(mp3), arrow = await nepIcecast(mp3);
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam" });
  const fmt = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T");
  let npoAsked = 0;
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  await context.route("**/api/tracks**", (r) => { npoAsked++; r.fulfill({ status: 200, headers: json, body: JSON.stringify({ data: [
    { artist: "ABBA", title: "Dancing Queen", startdatetime: fmt(Date.now() - 60e3), enddatetime: fmt(Date.now() + 120e3) }] }) }); });
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, headers: json,
    body: JSON.stringify({ data: { radioBroadcasts: { data: [{ name: "Testprogramma", radioPresenters: [{ name: "Test DJ" }] }] } } }) }));
  await context.route("**/api/charts/**", (r) => r.abort());
  await context.route("**/www.arrow.nl/api/nowplaying**", (r) => (arrowSong ? r.fulfill({ status: 200, headers: json, body: JSON.stringify(arrowList()) }) : r.abort()));
  await context.addInitScript(({ npoPort, arrowPort }) => {
    let c;
    Object.defineProperty(window, "RADIO_CONFIG", { configurable: true, get: () => c, set: (v) => {
      c = v; v.streamUrl = `http://localhost:${npoPort}/`;
      v.stations.arrow.streamUrl = `http://localhost:${arrowPort}/`;
      v.stations.arrow.pollMs = 1000;
    } });
  }, { npoPort: npo.address().port, arrowPort: arrow.address().port });

  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  await page.goto("http://localhost:8123/?e2e=" + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const st = () => page.evaluate(() => {
    const t = (id) => document.getElementById(id).textContent, v = (id) => document.getElementById(id).checkVisibility();
    return { nu: `${t("kindText")}/${v("volBadge") ? t("volText") : "-"}/${t("title")}`, station: t("stationName") + t("programme"), status: t("statusText"),
      sum: `${t("sumOn")} | ${t("sumOff")}`, rows: [...document.querySelectorAll(".cat[data-cat]")].filter((x) => x.checkVisibility()).map((x) => x.dataset.cat).join(","), artist: t("artist") };
  });
  const until = async (name, want, ms = 8000) => {
    const end = Date.now() + ms;
    let s = await st();
    while (!want.test(s.nu) && Date.now() < end) { await page.waitForTimeout(200); s = await st(); }
    check(name, s.nu, want);
    return s;
  };
  const pick = (id) => page.click(`.stations label:has(input[value="${id}"])`);

  let s = await until("start: Radio 2, nummer van nu", /^Nu op Radio 2\/-\/Dancing Queen$/);
  check("geen Top 2000 (staat uit)", await page.evaluate(() => [!!document.getElementById("mine"), !!window.TOP2000_CONFIG, document.body.innerText.includes("Top 2000")].join()), "false,false,false");
  await page.click("#play");
  await until("Radio 2 speelt", /^Muziek\/Normaal\/Dancing Queen$/);

  arrowSong = { artist: "GOLDEN EARRING", title: "RADAR LOVE", ago: 150, len: 300 };
  await pick("arrow");
  s = await until("overgestapt tijdens het spelen: Arrow speelt door", /^Muziek\/Normaal\/RADAR LOVE$/);
  check("zendernaam", s.station, "Arrow Classic Rock");
  check("artiest", s.artist, "GOLDEN EARRING");
  check("samenvatting Arrow", s.sum, "Muziek en nieuws (1× per 2 uur) | DJ en reclame");
  check("verbonden met de Arrow-stream", String(arrow.connections >= 1), "true");
  await page.click("#adjust > summary");
  check("onderdelen bij Arrow", (await st()).rows, "music,news,dj,ads");
  const before = npoAsked;
  await page.waitForTimeout(3500);
  check("geen vragen meer aan NPO", String(npoAsked - before), "0");

  // Nummer voorbij, het volgende is nog niet gemeld: tussen de nummers, dus zacht.
  arrowSong = { artist: "KISS", title: "CRAZY CRAZY NIGHTS", ago: 400, len: 230, now: { artist: "ARROW", title: "CLASSIC ROCK", state: "live_no_track" } };
  await page.click("#play"); await page.reload(); await page.click("#play");
  await until("na herladen nog steeds Arrow; eind van het nummer onbekend: nog hard", /^Muziek\/Normaal\/CRAZY CRAZY NIGHTS$/);
  arrowSong = { artist: "QUEEN", title: "INNUENDO", ago: 100, len: 300 };
  await until("nieuw nummer: meteen hard", /^Muziek\/Normaal\/INNUENDO$/, 3000);

  // Lijst onbereikbaar: wat bekend is blijft kloppen. Zonder enige info: geluid aan.
  arrowSong = null;
  await page.click("#play"); await page.reload(); await page.click("#play");
  await page.waitForTimeout(11000);
  s = await st();
  check("lijst onbereikbaar: geluid aan", s.nu, /\/Normaal\//);
  check("met uitleg", s.status, /Geen info over nummers/);
  // Lijst staat al lang stil (nummer had een half uur geleden voorbij moeten zijn, geen onderbreking gemeld): geluid aan.
  arrowSong = { artist: "U2", title: "ORDINARY LOVE", ago: 2000, len: 200 };
  await page.waitForTimeout(2500);
  s = await st();
  check("lijst staat stil: geluid aan", s.nu, /\/Normaal\//);

  await pick("radio2");
  s = await until("terug naar Radio 2", /^Muziek\/Normaal\/Dancing Queen$/);
  check("programma terug", s.station, "NPO Radio 2Testprogramma");
  // Snel heen en weer terwijl er nog verbonden wordt.
  await page.evaluate(() => { for (const v of ["arrow", "radio2", "arrow"]) document.querySelector(`input[value="${v}"]`).click(); });
  arrowSong = { artist: "QUEEN", title: "INNUENDO", ago: 100, len: 300 };
  s = await until("snel wisselen eindigt bij de laatste keuze", /\/Normaal\/INNUENDO$/);
  check("dat is Arrow", s.station, "Arrow Classic Rock");
  await page.waitForTimeout(1500);
  check("geluid loopt", String(await page.evaluate(async () => { const a = document.querySelector("audio"), t = a.currentTime; await new Promise((r) => setTimeout(r, 1000)); return a.currentTime > t; })), "true");
  if (process.argv[3]) await page.screenshot({ path: process.argv[3], fullPage: true });
  console.log("--- logboek ---\n" + await page.textContent("#log"));
  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
