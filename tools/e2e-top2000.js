// Scenariotest voor top2000.js (v11): positie in de titel ("#19: ..."), info over het nummer,
// favorieten van de groep (voor iedereen hetzelfde scherm), afvinken, het nummer al vóór het afspelen (v17), en: het geluid gaat door als NPO's lijst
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
  // Voorbeeldgroep in plaats van de echte uit config.js (17-20 staan in de nep-lijst).
  await context.route("**/config.js*", (r) => r.fulfill({ status: 200, contentType: "text/javascript",
    body: fs.readFileSync(require("path").join(__dirname, "../config.js"), "utf8") + '\nwindow.RADIO_CONFIG.top2000.people = [{ name: "Anna", pos: [20, 18, 17], missed: [{ artist: "Iemand", title: "Gemist nummer" }] }, { name: "Bram", pos: [18, 19], missed: [] }, { name: "Cas", pos: [16], missed: [] }];' }));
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
    delete window.PerformanceObserver;      // de nep-stream is een eindig bestand: dat is hier geen weggevallen verbinding
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000 - 0.0004321; },
      set(v) { real.set.call(this, v); },
    });
  });
  // Eerst met de echte namen uit config.js: geen keuze of invoer, iedereen even groot in beeld.
  const first = await context.newPage();
  await first.route("**/config.js*", (r) => r.continue());
  await first.clock.install({ time: at("11:59:00") });
  await first.goto("http://localhost:8123/");
  await first.waitForTimeout(300); await first.clock.runFor(1500);
  const group = await first.evaluate(() => window.RADIO_CONFIG.top2000.people.map((p) => p.name).join(" "));
  const all = (sel) => first.evaluate((q) => [...document.querySelectorAll(q)].map((e) => e.textContent).join(" "), sel);
  check("iedereen staat erin", await all(".person-name"), group);
  check("uitklapper per persoon", await first.evaluate(() => [...document.querySelectorAll("#mine details[data-name]")].map((e) => e.dataset.name).join(" ")), group);
  check("geen keuze of invoer", String(await first.evaluate(() => document.querySelectorAll("#mine button, #mine input, #mine textarea").length)), "0");
  const before = await first.evaluate(() => document.getElementById("mine").innerText);
  // Wie in een oudere versie een eigen lijst bewaarde, of een oude persoonlijke link opent, ziet hetzelfde.
  await first.evaluate(() => localStorage.setItem("radiofix.mijntop", JSON.stringify({ edition: "2026-12-25", pos: [20, 19], missed: [] })));
  await first.goto("http://localhost:8123/?x#mijntop=20-19"); await first.waitForTimeout(300); await first.clock.runFor(500);
  const squash = (s) => s.replace(/over \d+ min|Over \d+ min/g, "").replace(/\s+/g, " ");
  check("oude eigen lijst of link: zelfde scherm", String(squash(await first.evaluate(() => document.getElementById("mine").innerText)) === squash(before)), "true");
  await first.evaluate(() => localStorage.clear());
  await first.close();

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
  const row = (name) => page.evaluate((n) => [...document.querySelectorAll(".person")].find((e) => e.firstChild.textContent === n).innerText.replace(/\s+/g, " "), name);
  const fold = (name) => page.evaluate((n) => document.querySelector(`#mine details[data-name="${n}"]`).innerText.replace(/\s+/g, " "), name);
  check("volgende van de groep", await text("nextUp"), /^Volgende favoriet, van Bram Dancing Queen ABBA · nr. 19 Over 1 min · vandaag rond 12:00/);
  check("per persoon: Anna", await row("Anna"), /^Anna I Would Die 4 U Prince & The Revolution · nr. 18 over \d+ min$/);
  check("per persoon: Bram", await row("Bram"), /^Bram Dancing Queen ABBA · nr. 19 over 1 min$/);
  check("oud nummer telt als geweest", await text("groupCount"), "1 van 5 geweest");

  await page.click("#play");
  await goTo("12:01:00");
  check("titel zonder positie", await text("title"), "Dancing Queen");
  check("info in de kaart", await text("t2k"), /^★ Favoriet van Bram Nr\. 19 ＝/);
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
  check("gehoord nummer meteen afgevinkt", await text("groupCount"), "2 van 5 geweest");
  check("daarna het volgende", await text("nextUp"), /I Would Die 4 U/);
  await goTo("12:09:00");
  check("andere schrijfwijze, via positie", await text("t2k"), /Nr\. 18 ▲ 12/);
  check("nu bezig", await text("nextUp"), /Je hoort nu een favoriet van Anna en Bram Volgende favoriet, van Anna Nieuwe Derde <b>x<\/b>/);
  check("nummer van twee vrienden", await text("t2k"), /★ Favoriet van Anna en Bram/);
  check("nu bezig bij beiden", `${await row("Anna")} / ${await row("Bram")}`, /nr\. 18 nu \/ Bram .* nu$/);
  await page.evaluate(() => { for (const d of document.querySelectorAll("#mine details.sub")) d.open = true; });
  await page.waitForTimeout(300);
  check("samen: met namen", await text("groupList"), /Oud nummer Eerste Anna ✓ geweest.*I Would Die 4 U Prince & The Revolution Anna en Bram nu/);
  check("Anna: statistieken en lijst", await fold("Anna"), /^Anna 1 van 3 geweest 3 van 4 haalden de lijst.*1 gestegen · 1 gedaald · 1 nieuw.*Haalden het niet Gemist nummer Iemand Nummers .*Ook van Bram/);
  check("Bram: zelfde opzet", await fold("Bram"), /^Bram 1 van 2 geweest 2 van 2 haalden de lijst.*Nummers .*Ook van Anna/);
  check("Cas: ook met één nummer", await fold("Cas"), /^Cas 0 van 1 geweest 1 van 1 haalden de lijst.*Slot Vierde/);

  // v17: nog niet op afspelen getikt, dan staat het nummer dat nu op de radio is er al, met info, en het loopt mee.
  await page.reload(); await page.waitForTimeout(300); await page.clock.runFor(500);
  check("voor afspelen: nummer", `${await text("kindText")} | ${await text("title")} | ${await text("artist")}`, "Nu op Radio 2 | I Would Die For You | Prince");
  check("voor afspelen: info", await text("t2k"), /★ Favoriet van Anna en Bram Nr\. 18 ▲ 12/);
  check("voor afspelen: over dit nummer", await text("about"), /^Over I Would Die 4 U/);
  check("voor afspelen: favoriet", await text("nextUp"), /^★ Nu op de radio: een favoriet van Anna en Bram/);
  check("voor afspelen: uitleg", `${await text("statusText")} | ${await text("volBadge")}`, "Tik op afspelen om te luisteren | (verborgen)");
  tracks.data.unshift({ artist: "Derde", title: "#17: Nieuwe", startdatetime: "2026-12-26T12:11:10", enddatetime: "2026-12-26T12:14:00" });
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  await goTo("12:11:30"); await page.waitForTimeout(300); await page.clock.runFor(12000); await page.waitForTimeout(300); await page.clock.runFor(1000);
  check("voor afspelen: volgend nummer vanzelf", await text("title"), "Nieuwe");
  check("voor afspelen: geen stream", String(asked.filter((u) => u.includes("icecast")).length), "0");
  tracks.data.shift();
  await goTo("12:15:00");
  check("voor afspelen: tussen de nummers", `${await text("kindText")} | ${await text("title")} | ${await text("artist")}`, "Radio | NPO Radio 2 | Top 2000");
  check("voor afspelen: info weg", await text("t2k"), "(verborgen)");

  await page.clock.setSystemTime(at("12:09:30"));
  // Lijst van NPO onbereikbaar en niets bewaard: de radio werkt gewoon.
  chartDown = true;
  await page.evaluate(() => { localStorage.removeItem("radiofix.top2000"); });
  await page.reload(); await page.click("#play");
  await goTo("12:10:00");
  check("lijst weg: geluid gewoon aan", await sound(), "Muziek/Normaal");
  check("lijst weg: melding", await text("nextUp"), /wordt opgehaald/);
  chartDown = false;
  await goTo("12:11:20");
  check("lijst terug: vanzelf opnieuw", await text("groupCount"), /van 5 geweest/);

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
