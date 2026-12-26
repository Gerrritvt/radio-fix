// Scenariotest voor top2000.js (v11): positie in de titel ("#19: ..."), info over het nummer,
// eigen lijst via een persoonlijke link, afvinken, en: het geluid gaat door als NPO's lijst
// onbereikbaar is. Nepklok, nep-lijst (verzonnen favorieten), nep-streams.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-top2000.js stukje.mp3
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const at = (s) => new Date(`2026-12-26T${s}+01:00`).getTime();
const J = { "content-type": "application/json", "access-control-allow-origin": "*" };

const row = (pos, prev, artist, title, time, slug) => ({ position: { current: pos, previous: prev }, broadcastUnixTime: at(time),
  track: { artist, title, coverUrl: null, detailUrl: slug ? `/muziek/nummers/x/${slug}` : undefined, historyUrl: `/top2000/statistieken/door-de-jaren-heen/a/${slug || "geen"}` } });
const chart = { positions: [
  row(16, 14, "Vierde", "Slot", "13:00:00", "slot"), row(17, 0, "Derde <b>x</b>", "Nieuwe", "12:20:00", "nieuwe"),
  row(18, 30, "Prince & The Revolution", "I Would Die 4 U", "12:08:00", "die"), row(19, 19, "ABBA", "Dancing Queen", "12:00:00", "dq"),
  row(20, 10, "Eerste", "Oud nummer", "11:00:00", "oud")] };
const tracks = { data: [["12:08:00", "12:11:00", "Prince", "#18: I Would Die For You"], ["12:00:00", "12:04:00", "ABBA", "#19: Dancing Queen"]]
  .map(([s, e, artist, title]) => ({ artist, title, startdatetime: `2026-12-26T${s}`, enddatetime: `2026-12-26T${e}` })) };
let chartDown = false, fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block" });
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());
  // Voorbeeldvrienden in plaats van de echte uit config.js (17-20 staan in de nep-lijst).
  await context.route("**/config.js*", (r) => r.fulfill({ status: 200, contentType: "text/javascript",
    body: fs.readFileSync(require("path").join(__dirname, "../config.js"), "utf8") + '\nwindow.RADIO_CONFIG.top2000.friends = [{ name: "Anna", pos: [20, 18, 17] }, { name: "Bram", pos: [18, 19] }];' }));
  await context.route("**/www.nporadio2.nl/api/**", (r) => {
    const u = r.request().url(), ok = (o) => r.fulfill({ status: 200, headers: J, body: JSON.stringify(o) });
    if (u.includes("/api/tracks")) return ok(tracks);
    if (u.includes("/api/miniplayer")) return ok({ data: { radioBroadcasts: { data: [{ name: "Top 2000", radioPresenters: [] }] } } });
    if (chartDown) return r.abort();
    if (u.includes("/api/charts/")) return ok(chart);
    if (u.includes("/search/track/Dancing")) return ok([{ id: 7, artist_slug: "a", title_slug: "dq" }]);
    if (u.includes("/positions/track/7")) return ok([["2023", null], ["2024", 40], ["2025", 19], ["2026", 19]].map(([name, position]) => ({ name, position, release_year: 1976 })));
    return ok([]);
  });
  await context.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000 - 0.0004321; },
      set(v) { real.set.call(this, v); },
    });
  });
  // Eerst: de vaste lijst uit config.js staat er vanzelf.
  const first = await context.newPage();
  await first.clock.install({ time: at("11:59:00") });
  await first.goto("http://localhost:8123/");
  await first.waitForTimeout(300); await first.clock.runFor(1500);
  check("vaste lijst staat er vanzelf", String(await first.evaluate(() => document.getElementById("mineSetup").hidden && !document.getElementById("mineFold").hidden)), "true");
  await first.close();
  // De rest van de test gebruikt een eigen voorbeeldlijst: begin alsof de vaste lijst gewist is.
  await context.addInitScript(() => { if (!localStorage.getItem("radiofix.mijntop")) localStorage.setItem("radiofix.mijntop", JSON.stringify({ edition: "2026-12-25", none: true })); });

  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  const text = (id) => page.evaluate((i) => { const e = document.getElementById(i); return e.checkVisibility() ? e.innerText.replace(/\s+/g, " ").trim() : "(verborgen)"; }, id);
  const goTo = async (s) => {
    const n = await page.evaluate(() => Date.now());
    if (at(s) > n + 2000) await page.clock.fastForward(at(s) - n - 2000);
    await page.waitForTimeout(300);
    await page.clock.runFor(2000);
  };
  const sound = async () => `${await text("kindText")}/${await text("volText")}`;

  await page.clock.install({ time: at("11:59:00") });
  await page.goto("http://localhost:8123/");
  await page.clock.runFor(1500);
  check("zonder lijst: uitleg", await text("mine"), /nog niet op deze telefoon/);
  await page.fill("#minePaste", "Hallo daar"); await page.click("#mineSave");
  check("plakken zonder nummers", await text("mineNote"), /geen nummers/);
  await page.fill("#minePaste", "Hallo,\nABBA\nDancing Queen\nNummer 19\n26 dec.\n12:00 - 13:00\nVierde\nSlot\nNummer 16\nHelaas hebben deze favorieten van jou het niet gered:\nIemand\nGemist nummer\nDe uitzending van de Top 2000 begint");
  await page.click("#mineSave"); await page.waitForTimeout(300); await page.clock.runFor(1500);
  check("mail geplakt", await text("nextUp"), /Dancing Queen.*rond 12:00/);
  check("mail: gemist", await page.evaluate(() => localStorage.getItem("radiofix.mijntop")), /"pos":\[19,16\],"missed":\[\{"artist":"Iemand","title":"Gemist nummer"\}\]/);

  await page.goto("http://localhost:8123/#mijntop=20-19-18-17&gemist=" + encodeURIComponent("Iemand~Gemist nummer|Ander~Ook niet"));
  await page.waitForTimeout(300); await page.clock.runFor(1500);
  check("link: melding", await text("mineNote"), /4 nummers/);
  check("link uit de adresbalk", await page.evaluate(() => location.hash), "");
  check("vrienden: elk het volgende nummer", await text("friendsNext"), /Volgende van je vrienden Anna I Would Die 4 U.*nr\. 18 over \d+ min Bram Dancing Queen ABBA · nr\. 19 over \d+ min/);
  check("vrienden: samen in één lijst", await text("friendsCount"), "1 van 4 geweest");
  check("volgende", await text("nextUp"), /Dancing Queen ABBA · nr. 19 Over \d+ min?.* rond 12:00/);
  check("oud nummer telt als geweest", await text("mineCount"), "1 van 4 geweest");
  await page.reload(); await page.clock.runFor(1500);
  check("bewaard na herladen", await text("mineCount"), "1 van 4 geweest");

  await page.click("#play");
  await goTo("12:01:00");
  check("titel zonder positie", await text("title"), "Dancing Queen");
  check("info in de kaart", await text("t2k"), /★ Jouw favoriet ★ Bram Nr\. 19 ＝/);
  check("geluid", await sound(), "Muziek/Normaal");
  await page.click("#about > summary"); await page.waitForTimeout(300);
  check("verloop", await text("aboutBody"), /Nummer 19 · Vorig jaar ook op 19 · uit 1976.*2026: nummer 19 · beste|2026: nummer 19/);
  check("grafiek", String(await page.evaluate(() => document.querySelectorAll("#aboutBody svg .line").length)), "1");
  const axis = () => page.evaluate(() => [...document.querySelectorAll("#aboutBody svg text[text-anchor=end]")].map((e) => e.textContent).slice(0, -1).join(" "));
  check("as: hele lijst", await axis(), "1 500 1000 1500 2000");
  await page.click("#aboutBody .hist-wrap > button");
  check("ingezoomd", await axis(), "14 30 45");
  await page.evaluate(() => { const i = document.querySelectorAll("#aboutBody .zoom input")[1]; i.value = 2000; i.dispatchEvent(new Event("input")); });
  check("gebied kiezen, nooit boven 2000", await axis(), "14 1007 2000");
  await page.click("#aboutBody .hist-wrap > button");
  check("weer hele lijst", await axis(), "1 500 1000 1500 2000");
  await goTo("12:07:20");
  check("DJ: zacht", await sound(), "DJ en tussendoor/Zachter");
  check("DJ: geen info in de kaart", await text("t2k"), "(verborgen)");
  check("gehoord nummer meteen afgevinkt", await text("mineCount"), "2 van 4 geweest");
  check("daarna het volgende", await text("nextUp"), /I Would Die 4 U/);
  await goTo("12:09:00");
  check("andere schrijfwijze, via positie", await text("t2k"), /Nr\. 18 ▲ 12/);
  check("nu bezig", await text("nextUp"), /Je hoort nu een van jouw nummers.*Nieuwe Derde <b>x<\/b>/);
  check("nummer van twee vrienden", await text("t2k"), /★ Anna en Bram/);
  check("vrienden: nu bezig", await text("friendsNext"), /Anna I Would Die 4 U .* nu Bram I Would Die 4 U .* nu/);
  await page.evaluate(() => { for (const d of document.querySelectorAll("#mine details.sub")) d.open = true; });
  await page.waitForTimeout(300);
  check("vriendenlijst met namen", await text("friendsList"), /Anna, Bram en Gerrit/);
  check("eigen lijst: ook van", await text("mineList"), /Ook van Anna en Bram/);
  check("statistieken", await text("mineStats"), /4 van 6 haalden de lijst.*1 gestegen · 1 gedaald · 1 gelijk · 1 nieuw.*Gemist nummer/);

  // Lijst van NPO onbereikbaar en niets bewaard: de radio werkt gewoon.
  chartDown = true;
  await page.evaluate(() => { localStorage.removeItem("radiofix.top2000"); });
  await page.reload(); await page.click("#play");
  await goTo("12:10:00");
  check("lijst weg: geluid gewoon aan", await sound(), "Muziek/Normaal");
  check("lijst weg: melding", await text("nextUp"), /wordt opgehaald/);
  chartDown = false;
  await goTo("12:11:20");
  check("lijst terug: vanzelf opnieuw", await text("mineCount"), /van 4 geweest/);
  await page.evaluate(() => { document.getElementById("statsFold").open = true; });
  await page.click("#mineForget"); await page.click("#mineForget");
  check("wissen", await text("mine"), /nog niet op deze telefoon/);
  check("wissen: vrienden blijven", await text("friendsNext"), /Anna/);
  await page.reload(); await page.clock.runFor(1500);
  check("gewist blijft gewist", await text("mine"), /nog niet op deze telefoon/);

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
