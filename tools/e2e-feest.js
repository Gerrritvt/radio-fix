// Scenariotest voor het feestje bij een favoriet (v18, feest.js en renderParty() in top2000.js): op het moment dat je het
// nummer hoort beginnen, één keer per nummer, tikken = klein, weg na het nummer, niet zonder foto. Nepklok, nep-lijst.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-feest.js stukje.mp3
const fs = require("fs"), path = require("path");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]);
const at = (s) => new Date(`2026-12-26T${s}+01:00`).getTime();
const J = { "content-type": "application/json", "access-control-allow-origin": "*" };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const songs = [[20, "Eén", "A", "12:00:00", "12:04:00"], [19, "Twee", "B", "12:04:00", "12:08:00"], [18, "Drie", "C", "12:08:00", "12:12:00"], [17, "Vier", "D", "12:12:00", "12:16:00"]];
const chart = { positions: songs.map(([pos, title, artist, s]) => ({ position: { current: pos, previous: 0 }, broadcastUnixTime: at(s), track: { artist, title } })) };
const tracks = { data: songs.map(([pos, title, artist, s, e]) => ({ artist, title: `#${pos}: ${title}`, startdatetime: `2026-12-26T${s}`, enddatetime: `2026-12-26T${e}` })).reverse() };
// Anna (foto) koos 20 en 18, Bram (foto lukt niet) 18, Cas (geen foto) 19.
const people = [{ name: "Anna", photo: "fotos/nep-goed.png", colors: ["#fff", "#000"], pos: [20, 18] }, { name: "Bram", photo: "fotos/nep-weg.png", colors: ["#fff", "#000"], pos: [18] }, { name: "Cas", pos: [19] }];
let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : String(got) === String(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  async function open(time, query = "", options = {}) {
    const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block", ...options });
    await context.route(/^https:/, (r) => r.abort());
    await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
    await context.route("**/fotos/nep-goed.png*", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PIXEL }));
    await context.route("**/config.js*", (r) => r.fulfill({ status: 200, contentType: "text/javascript",
      body: fs.readFileSync(path.join(__dirname, "../config.js"), "utf8") + `\nwindow.RADIO_CONFIG.top2000.people = ${JSON.stringify(people)};` }));
    await context.route("**/www.nporadio2.nl/api/**", (r) => {
      const u = r.request().url(), ok = (o) => r.fulfill({ status: 200, headers: J, body: JSON.stringify(o) });
      return ok(u.includes("/api/tracks") ? tracks : u.includes("/api/charts/") ? chart : u.includes("/api/miniplayer") ? { data: {} } : []);
    });
    await context.addInitScript(() => {
      const begin = new WeakMap();
      Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { set() {},
        get() { if (this.paused) return 0; if (!begin.has(this)) begin.set(this, Date.now()); return (Date.now() - begin.get(this)) / 1000 - 0.0004; } });
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
    await page.clock.install({ time: at(time) });
    await page.goto("http://localhost:8123/" + query);
    const run = async (ms) => { await page.waitForTimeout(250); await page.clock.runFor(ms); await page.waitForTimeout(50); };
    const goTo = async (s) => { const n = await page.evaluate(() => Date.now()); if (at(s) > n + 2000) await page.clock.fastForward(at(s) - n - 2000); await run(2000); };
    // Groot in beeld | gezichten klein in de kaart | titel | volume
    const state = () => page.evaluate(() => {
      const big = document.querySelector(".feest-name"), mini = document.querySelector("#t2k .fav-pics");
      return [big ? "groot: " + big.textContent.replace(/\u00a0/g, " ") : "-", mini ? (mini.classList.contains("waiting") ? "wacht " : "klein ") + mini.children.length : "-",
        document.getElementById("title").textContent, document.getElementById("volText").textContent].join(" | ");
    });
    return { page, context, run, goTo, state };
  }

  // Tijdens het luisteren.
  let { page, context, run, goTo, state } = await open("11:58:00");
  await run(1500); await page.click("#play"); await run(1000);
  await goTo("12:00:15");
  check("nummer bekend, nog niet hoorbaar: geen feestje", await state(), "- | - | Eén | Normaal");
  await goTo("12:00:31");
  check("je hoort het begin: groot", await state(), "groot: Anna | wacht 1 | Eén | Normaal");
  await run(5900);
  check("daarna klein", await state(), /\| klein 1 \| Eén \| Normaal$/);
  await run(2500);
  check("grote weg", await state(), "- | klein 1 | Eén | Normaal");
  await goTo("12:02:00");
  check("blijft klein, niet nog een keer groot", await state(), "- | klein 1 | Eén | Normaal");
  await goTo("12:04:32");
  check("na het nummer weg, en geen feestje zonder foto", await state(), "- | - | Twee | Normaal");
  check("wel de gewone badge", await page.evaluate(() => document.querySelector(".fav-badge").textContent), "★ Favoriet van Cas");
  await goTo("12:08:31");
  check("samen", await state(), "groot: Anna & Bram | wacht 2 | Drie | Normaal");
  check("foto lukt niet: letter", await page.evaluate(() => [...document.querySelectorAll(".feest .face")].map((f) => (f.querySelector("img") ? "foto" : f.textContent)).join(" ")), "foto B");
  await page.click(".feest", { position: { x: 200, y: 300 } }); await run(1000);
  check("tik: meteen klein", await state(), /\| klein 2 \| Drie \| Normaal$/);
  await page.click("#muteBtn", { timeout: 2000 });
  check("knoppen werken meteen weer", await page.evaluate(() => document.getElementById("volText").textContent), "Stil");
  await goTo("12:12:33");
  check("volgend nummer: alles weg", await state(), /^- \| - \| Vier \|/);
  await context.close();

  // Nog niet op afspelen getikt: meteen bij het openen, en niet nog een keer als je daarna tikt.
  ({ page, context, run, goTo, state } = await open("12:01:30"));
  await run(1500);
  check("bij het openen: meteen groot", await state(), /^groot: Anna \| wacht 1 \| Eén/);
  await run(7500); await page.click("#play"); await run(2500);
  check("na afspelen: niet nog een keer", await state(), "- | klein 1 | Eén | Normaal");
  await context.close();

  // Uitproberen via de link, tijdens een ander nummer.
  ({ page, context, run, goTo, state } = await open("12:05:30", "?feest=bram,anna&x=1"));
  await run(1500);
  check("uitproberen: groot", await state(), /^groot: Anna & Bram \| wacht 2 \| Twee/);
  check("uitproberen: lijst blijft kloppen", await page.evaluate(() => document.getElementById("groupCount").textContent), "1 van 3 geweest");
  // Het voorbeeld is een ander nummer: niet doen alsof het nummer dat speelt iemands favoriet is (klacht 26-12).
  const tags = () => page.evaluate(() => { const e = document.querySelector("#t2k .t2k-tags"); return e && e.checkVisibility() ? e.innerText.replace(/\s+/g, " ").trim() : "-"; });
  check("uitproberen: kaart zegt voorbeeld", `${await tags()} | ${await page.evaluate(() => document.querySelector(".feest-top").textContent)}`, "Voorbeeld van het feestje | ★ Voorbeeld ★");
  check("uitproberen: uit de link", await page.evaluate(() => location.search), "?x=1");
  await run(20000);
  check("uitproberen: weer gewoon", await state(), /^- \| - \| Twee/);
  check("uitproberen: kaart weer van dit nummer", await tags(), /^★ Favoriet van Cas Nr\. 19 /);
  await page.reload(); await run(2500);
  check("na vernieuwen: niet nog een keer", `${await state()} ${await tags()}`, /^- \| - \| Twee.*★ Favoriet van Cas Nr\. 19 /);
  await context.close();

  // Minder beweging op het toestel: rustig in beeld, geen confetti.
  ({ page, context, run, goTo, state } = await open("12:01:30", "", { reducedMotion: "reduce" }));
  await run(1500);
  check("minder beweging: wel de foto, geen stralen", `${await state()} ${await page.evaluate(() => document.querySelectorAll(".feest-rays").length)}`, /^groot: Anna .* 0$/);
  await run(6000);
  check("minder beweging: daarna klein", await state(), /^- \| klein 1 \| Eén/);
  await context.close();

  console.log(fails ? `\n${fails} FOUT(EN)` : "\nAlles goed");
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
