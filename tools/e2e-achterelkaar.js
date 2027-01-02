// Scenariotest: twee nummers vlak na elkaar (korte jingle ertussen), terwijl de titels uit de
// stream (ICY) niet werken, zoals op 19-12 op de telefoon. De tracklijst komt laat binnen,
// zoals bij NPO gemeten: via de CDN pas ~39 s na het begin van een nummer, met een unieke ?t=
// (CDN overgeslagen) na ~12 s. Je hoort een nummer ~29 s na de begintijd in de tracklijst.
// Elke 3e verse lijst is nog de oude (zoals gezien op 19-12: servers van NPO lopen soms even
// uiteen). Daarna: tracklijst even onbereikbaar. Nepklok (Playwright clock), nep-tracklijst.
// Start eerst: python3 -m http.server 8123 (in de repo).
// Gebruik: node tools/e2e-achterelkaar.js stukje.mp3 [poort]
const fs = require("fs");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const port = process.argv[3] || "8123";

const at = (hhmmss) => new Date(`2026-12-19T${hhmmss}+01:00`).getTime();
const fmt = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam" });

// Tracklijst-tijden. Live-kant = +7 s, in de app (Icecast-buffer 22 s) = +29 s.
const songs = [
  { s: "10:20:00", e: "10:23:30", artist: "Artiest A", title: "Eerste nummer" },
  { s: "10:23:36", e: "10:27:00", artist: "Artiest B", title: "Tweede nummer" },   // 6 s jingle ertussen
  { s: "10:29:00", e: "10:32:00", artist: "Artiest C", title: "Na de DJ" },
];
const CDN_DELAY = 39e3, ORIGIN_DELAY = 12e3;
let pageNow = 0;            // nepklok van de pagina, bijgehouden door de test
let tracksDown = false;     // tracklijst onbereikbaar
let requests = { cdn: 0, bust: 0 };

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
  await context.route("**/icecast.omroep.nl/radio2-sb-aac**", (r) => r.abort());   // ICY werkt niet
  await context.route("**/api/tracks**", (r) => {
    if (tracksDown) return r.abort();
    const bust = /[?&]t=\d/.test(r.request().url());
    requests[bust ? "bust" : "cdn"]++;
    const delay = bust && requests.bust % 3 !== 0 ? ORIGIN_DELAY : CDN_DELAY;   // soms een oudere lijst
    const data = songs.filter((x) => at(x.s) + delay <= pageNow).reverse()
      .map((x) => ({ artist: x.artist, title: x.title, startdatetime: `2026-12-19T${x.s}`, enddatetime: `2026-12-19T${x.e}` }));
    r.fulfill({ status: 200, body: JSON.stringify({ data }), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  });
  await context.route("**/api/miniplayer/**", (r) => r.fulfill({ status: 200, headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
    body: JSON.stringify({ data: { radioBroadcasts: { data: [{ name: "Testprogramma", radioPresenters: [{ name: "Test DJ" }] }] } } }) }));
  // Speeltijd van het geluid volgt de nepklok (geen haperingen).
  await context.addInitScript(() => {
    delete window.PerformanceObserver;      // de nep-stream is een eindig bestand: dat is hier geen weggevallen verbinding
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    const t0 = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      get() { const r = real.get.call(this); if (this.paused) return r; if (!t0.has(this)) t0.set(this, Date.now() - r * 1000); return (Date.now() - t0.get(this)) / 1000 - 0.0004321; },
      set(v) { real.set.call(this, v); },
    });
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  pageNow = at("10:22:00");
  await page.clock.install({ time: pageNow });
  await page.goto(`http://localhost:${port}/?e2e=${Date.now()}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click("#play");

  const state = async () => page.evaluate(() => ({
    kind: document.getElementById("kindText").textContent,
    vol: document.getElementById("volText").textContent,
    title: document.getElementById("title").textContent,
    status: document.getElementById("statusText").textContent,
  }));
  // Klok in stappen van 1 s vooruit (de nep-tracklijst kijkt naar pageNow); elke wijziging tonen.
  let last = "";
  const timeline = [];
  async function runTo(hhmmss) {
    while (pageNow < at(hhmmss)) {
      await page.clock.runFor(1000);
      pageNow = await page.evaluate(() => Date.now());
      await new Promise((r) => setTimeout(r, 25));    // echte tijd voor het ophalen
      const s = await state();
      const line = `${s.kind} | ${s.vol} | ${s.title}`;
      timeline.push({ t: pageNow, ...s });
      if (line !== last) { last = line; console.log(`   ${fmt(pageNow)}  ${line}  (${s.status})`); }
    }
    return state();
  }
  const during = (from, to) => timeline.filter((x) => x.t >= at(from) && x.t <= at(to));

  // A loopt, jingle, B (te horen vanaf 10:24:05 tot 10:27:29). Om 10:26 valt de tracklijst weg.
  await runTo("10:26:00");
  tracksDown = true;
  let s = await runTo("10:26:30");
  check("tracklijst weg tijdens nummer: blijft hard", `${s.kind}/${s.vol}/${s.title}`, "Muziek/Normaal/Tweede nummer");
  await runTo("10:27:20");
  const softInB = during("10:24:06", "10:27:20").filter((x) => x.kind !== "Muziek" || x.vol !== "Normaal");
  check("tweede nummer vlak na het eerste: steeds hard", softInB.length ? `${softInB.length} s zacht, vanaf ${fmt(softInB[0].t)}` : "steeds hard", "steeds hard");
  const firstB = timeline.findIndex((x) => x.title === "Tweede nummer");
  const flicker = firstB < 0 ? [] : timeline.slice(firstB).filter((x) => x.t <= at("10:27:20") && x.kind !== "Muziek");
  check("tweede nummer eenmaal bekend: blijft bekend (ook bij een oudere lijst)", firstB < 0 ? "nooit bekend" : flicker.length ? `${flicker.length} s weer weg, vanaf ${fmt(flicker[0].t)}` : "ja", "ja");
  check("tracklijst met ?t= opgevraagd (zonder CDN)", requests.bust > 0 && requests.cdn === 0 ? "ja" : `nee (${JSON.stringify(requests)})`, "ja");
  // Na het nummer, nog steeds geen tracklijst (en geen ICY): de app weet niets, dus geluid aan.
  s = await runTo("10:28:00");
  check("geen info na het nummer: geluid aan", `${s.vol}/${s.status}`, "Normaal/Geen info over nummers: geluid aan");
  tracksDown = false;
  s = await runTo("10:28:20");
  check("tracklijst terug, DJ: zacht", `${s.kind}/${s.vol}`, "DJ en tussendoor/Zachter");

  // Nummer C na een praatje (te horen vanaf 10:29:29).
  await runTo("10:30:00");
  const softInC = during("10:29:30", "10:30:00").filter((x) => x.kind !== "Muziek" || x.vol !== "Normaal");
  check("nummer na DJ: hard vanaf het begin", softInC.length ? `${softInC.length} s zacht, vanaf ${fmt(softInC[0].t)}` : "steeds hard", "steeds hard");

  const logText = await page.textContent("#log");
  check("logboek meldt wegvallen tracklijst", /Tracklijst niet bereikbaar/.test(logText) ? "ja" : "nee", "ja");
  check("logboek noemt de bron van muziek", /Muziek \(tracklijst\)/.test(logText) ? "ja" : "nee", "ja");

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
