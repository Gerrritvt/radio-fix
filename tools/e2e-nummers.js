// Scenariotest voor "Nummer bewaren" (v24: nummers.js, spotify.js en "nummer bewaren" in app.js): hartje, twee keer snel op pauze,
// ⏭, het belletje, de lijst, vorige nummers, en de weg naar Spotify met een nagebootste Spotify. Nepklok, nep-tracklijst, nep-streams.
// Start eerst: python3 -m http.server 8123 (in de repo). Gebruik: node tools/e2e-nummers.js stukje.mp3 [map voor schermafbeeldingen]
const fs = require("fs"), crypto = require("crypto");
const { chromium, devices } = require("playwright");
const mp3 = fs.readFileSync(process.argv[2]), shots = process.argv[3];
const at = (s) => new Date(`2027-01-02T${s}+01:00`).getTime();
const J = { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST" };
const track = (artist, title, from, to) => ({ artist, title, startdatetime: `2027-01-02T${from}`, enddatetime: `2027-01-02T${to}` });
const tracks = [track("The Killers", "Runaways", "12:10:00", "12:14:00"), track("John Lennon", "(Just Like) Starting Over", "12:06:10", "12:09:55"), track("Chris Rea", "Road To Hell", "12:00:00", "12:06:00"),
  track("ABBA", "Dancing Queen", "11:50:00", "11:54:00"), track("ABBA", "Dancing Queen", "11:49:40", "11:50:00"), track("Onbekend", "Bestaat <b>Niet</b>", "11:40:00", "11:44:00")];
let fails = 0;
function check(name, got, want) {
  const ok = want instanceof RegExp ? want.test(got) : String(got) === String(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: "${got}"${ok ? "" : ` (verwacht ${want})`}`);
}

// Nagebootste Spotify: controleert PKCE, geeft sleutels en houdt lijsten bij.
const CLIENT = "0123456789abcdef0123456789abcdef";
const sp = { log: [], lists: [], token: 0, valid: "", code: null, deny: false, fail: null, expired: false };
const hit = (id, name, ...artists) => ({ uri: "spotify:track:" + id, name, artists: artists.map((n) => ({ name: n })), album: { name: "Album" } });
const catalog = [hit("kar", "Runaways (Karaoke Version)", "The Killers Tribute"), hit("live", "Runaways - Live", "The Killers"), hit("run", "Runaways", "The Killers"),
  hit("len", "(Just Like) Starting Over - Remastered 2010", "John Lennon"), hit("rea", "The Road to Hell, Pt. 2", "Chris Rea"), hit("abba", "Dancing Queen", "ABBA")];
async function spotify(r) {
  const req = r.request(), u = new URL(req.url()), ok = (o, status = 200, h = {}) => r.fulfill({ status, headers: { ...J, ...h }, body: JSON.stringify(o) });
  if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: J });
  if (u.pathname === "/authorize") {
    const q = Object.fromEntries(u.searchParams);
    sp.auth = q;
    sp.code = { value: "code" + ++sp.token, challenge: q.code_challenge };
    const back = new URL(q.redirect_uri);
    back.search = new URLSearchParams(sp.deny ? { error: "access_denied", state: q.state } : { code: sp.code.value, state: q.state });
    return r.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href)})</script>` });
  }
  if (u.pathname === "/api/token") {
    const b = Object.fromEntries(new URLSearchParams(req.postData()));
    sp.log.push("token " + b.grant_type);
    if (b.grant_type === "refresh_token" ? sp.expired : !sp.code || b.code !== sp.code.value || b.redirect_uri !== sp.auth.redirect_uri ||
      crypto.createHash("sha256").update(b.code_verifier).digest("base64url") !== sp.code.challenge) return ok({ error: "invalid_grant" }, 400);
    sp.code = null;
    sp.valid = "sleutel" + ++sp.token;
    return ok({ access_token: sp.valid, expires_in: 3600, refresh_token: "ververs" + sp.token });
  }
  if (req.headers().authorization !== "Bearer " + sp.valid) return ok({ error: { status: 401, message: "expired" } }, 401);
  if (sp.fail) { const f = sp.fail; sp.fail = null; return f === "weg" ? r.abort() : ok({ error: { status: f, message: "nee" } }, f, { "retry-after": "1", "access-control-expose-headers": "retry-after" }); }
  const path = u.pathname.replace("/v1", "");
  if (path === "/search") {
    if (Number(u.searchParams.get("limit")) > 10) return ok({ error: { message: "Invalid limit" } }, 400);
    const words = u.searchParams.get("q").toLowerCase().replace(/(track|artist):/g, "").split(/\W+/).filter((w) => w.length > 2);
    sp.log.push("zoek");
    return ok({ tracks: { items: catalog.filter((t) => words.filter((w) => (t.name + t.artists[0].name).toLowerCase().includes(w)).length >= 2) } });
  }
  const body = JSON.parse(req.postData() || "{}");
  if (path === "/me/playlists") { const l = { id: "lijst" + (sp.lists.length + 1), ...body, uris: [] }; sp.lists.push(l); return ok({ id: l.id, external_urls: { spotify: "https://open.spotify.com/playlist/" + l.id } }, 201); }
  const m = /^\/playlists\/(\w+)\/items$/.exec(path), list = m && sp.lists.find((l) => l.id === m[1] && !l.weg);
  if (!list) return ok({ error: { message: "Not found" } }, 404);
  list.uris.push(...body.uris.map((x) => x.split(":").pop()));
  return ok({ snapshot_id: "x" }, 201);
}

(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
  await context.route(/^https:/, (r) => r.abort());
  await context.route(/^https:\/\/(accounts|api)\.spotify\.com\//, spotify);
  await context.route("**/icecast.omroep.nl/radio2-bb-mp3**", (r) => r.fulfill({ status: 200, body: mp3, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } }));
  await context.route("**/www.nporadio2.nl/api/**", async (r) => {
    const t = await page.evaluate(() => Date.now()).catch(() => 0);
    const known = tracks.filter((x) => new Date(x.startdatetime + "+01:00").getTime() + 11e3 < t);
    return r.fulfill({ status: 200, headers: J, body: JSON.stringify(r.request().url().includes("/api/tracks") ? { data: known } : { data: {} }) });
  });
  await context.addInitScript(() => {
    delete window.PerformanceObserver;      // de nep-stream is een eindig bestand: dat is hier geen weggevallen verbinding
    const begin = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { set() {},
      get() { if (this.paused) return 0; if (!begin.has(this)) begin.set(this, Date.now()); return (Date.now() - begin.get(this)) / 1000 - 0.0004; } });
    // De knoppen van de meldingsbalk en de koptelefoon, en het belletje.
    window.media = {}; window.belletjes = 0;
    navigator.mediaSession.setActionHandler = (k, f) => { window.media[k] = f; };
    const make = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { window.belletjes += 0.5; return make.call(this); };
  });
  let page = await context.newPage();
  page.on("pageerror", (e) => { fails++; console.log("pageerror:", e.message); });
  page.on("dialog", (d) => d.accept());
  await page.clock.install({ time: at("12:08:00") });
  await page.goto("http://localhost:8123/");
  const run = async (ms) => { await page.waitForTimeout(150); await page.clock.runFor(ms); await page.waitForTimeout(50); };
  const goTo = async (s) => { const n = await page.evaluate(() => Date.now()); await page.clock.fastForward(Math.max(0, at(s) - n - 3000)); await run(3000); };
  const text = (id) => page.evaluate((i) => { const e = document.getElementById(i); return e.checkVisibility() ? e.innerText.replace(/\s+/g, " ").trim() : "(verborgen)"; }, id);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("radiofix.nummers") || "[]").map((x) => x.title).join(", "));
  const like = () => page.evaluate(() => { const b = document.getElementById("like"); return b.checkVisibility() ? b.getAttribute("aria-pressed") : "weg"; });
  const press = (k) => page.evaluate((x) => window.media[x](), k);
  const bells = () => page.evaluate(() => window.belletjes);
  const vol = async () => `${await text("kindText")}/${await text("volBadge")}`;
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

  // ---------- hartje, ook vóór het afspelen ----------
  await run(1500);
  check("nummer in beeld, hartje leeg", `${await text("title")} ${await like()}`, "(Just Like) Starting Over false");
  check("geen Top 2000", await page.evaluate(() => /Top 2000/i.test(document.body.innerText) || !!document.getElementById("mine")), "false");
  await page.click("#like");
  check("hartje: bewaard", `${await like()} ${await saved()}`, "true (Just Like) Starting Over");
  await page.click("#like");
  check("nog een keer: weer weg", `${await like()} [${await saved()}]`, "false []");
  await page.click("#saved > summary");
  check("lege lijst: uitleg", await text("saved"), /^Bewaarde nummers Nog leeg\. Hoor je iets leuks\? .* twee keer snel op pauze\.$/);
  await page.click("#saved > summary");

  // ---------- twee keer snel op pauze ----------
  await page.click("#play"); await run(1500);
  check("speelt", await vol(), "Muziek/Normaal");
  await press("pause"); await run(300);
  check("na één keer: nog niet gestopt", await vol(), "Muziek/Normaal");
  await press("pause"); await run(300);
  check("twee keer: bewaard en speelt door", `${await saved()} | ${await vol()} | ${await text("statusText")}`, "(Just Like) Starting Over | Muziek/Normaal | ♥ Bewaard: (Just Like) Starting Over");
  check("belletje", await bells(), 1);
  check("ook in de meldingsbalk", await page.evaluate(() => navigator.mediaSession.metadata.artist), "♥ Bewaard: (Just Like) Starting Over");
  await run(3000);
  check("na een paar seconden nog steeds aan", await vol(), "Muziek/Normaal");
  await run(5000);
  check("melding weer weg", `${await text("statusText")} | ${await page.evaluate(() => navigator.mediaSession.metadata.artist)}`, "NPO Radio 2 | John Lennon");
  await press("pause"); await run(200); await press("play"); await run(300);
  check("pauze en dan afspelen telt ook; stond er al in", `${await saved()} | ${await text("statusText")}`, "(Just Like) Starting Over | ♥ Stond er al in: (Just Like) Starting Over");
  await press("pause"); await run(1500);
  check("één keer: gestopt", `${await vol()} ${await text("statusText")}`, "Nu op Radio 2/(verborgen) Tik op afspelen om te luisteren");
  await page.click("#play"); await run(1500);
  check("weer gestart", await vol(), "Muziek/Normaal");
  await page.click("#play"); await page.waitForTimeout(100); await page.click("#play"); await run(300);
  check("twee tikken op de knop in de app", await text("statusText"), /^♥ Stond er al in/);
  check("speelt nog", await vol(), "Muziek/Normaal");

  // ---------- volgend nummer staat al in beeld, maar je hoort het vorige nog ----------
  await goTo("12:10:16");
  check("kaart is al een nummer verder", await text("title"), "Runaways");
  await page.evaluate(() => localStorage.removeItem("radiofix.nummers"));
  await press("nexttrack"); await run(300);
  check("⏭ bewaart wat je hoort, niet wat eraan komt", `${await text("statusText")}`, "♥ Stond er al in: (Just Like) Starting Over");
  await goTo("12:11:30");
  await press("nexttrack"); await run(300);
  check("⏭ tijdens het nummer", `${await text("statusText")} | ${await vol()}`, "♥ Bewaard: Runaways | Muziek/Normaal");

  // ---------- tussen de nummers ----------
  await goTo("12:14:25"); await run(16000);       // het eind in kleine stapjes: de app kijkt elke seconde wat je hoort
  check("na het nummer: DJ, geen hartje", `${await vol()} ${await like()}`, "DJ en tussendoor/Zachter weg");
  await press("nexttrack"); await run(300);
  check("⏭ net na het eind: nog het nummer", await text("statusText"), "♥ Stond er al in: Runaways");
  await goTo("12:15:30");
  await press("pause"); await run(200); await press("pause"); await run(300);
  check("twee keer pauze, minuut na het eind: nog het nummer", await text("statusText"), "♥ Stond er al in: Runaways");
  await press("nexttrack"); await run(300);
  check("⏭ tussen de nummers: stil", `${await vol()} ${await text("statusText")}`, /^DJ en tussendoor\/Stil ♥/);
  await press("previoustrack"); await goTo("12:19:00");
  const before = await bells();
  await press("pause"); await run(200); await press("pause"); await run(300);
  check("niets om te bewaren: melding, geen belletje, speelt door", `${await text("statusText")} | ${await bells() - before} | ${await text("kindText")}`, "Er speelt nu geen nummer om te bewaren | 0 | DJ en tussendoor");

  // ---------- vorige nummers ----------
  await page.click("#past > summary"); await run(1500);
  check("vorige nummers, nieuwste eerst, dubbel één keer", (await text("pastList")).replace(/ \d\d:\d\d/g, ""), "Runaways The Killers (Just Like) Starting Over John Lennon Road To Hell Chris Rea Dancing Queen ABBA Bestaat <b>Niet</b> Onbekend");
  const row = (box, n) => page.locator(`#${box} .row`).nth(n);
  check("hartjes kloppen", await page.$$eval("#pastList .heart", (l) => l.map((b) => b.getAttribute("aria-pressed")).join()), "true,true,false,false,false");
  for (const n of [2, 3, 4]) { await row("pastList", n).locator(".heart").click(); await page.clock.runFor(1000); }
  check("bewaard vanuit vorige nummers", await saved(), "(Just Like) Starting Over, Runaways, Road To Hell, Dancing Queen, Bestaat <b>Niet</b>");
  await page.click("#past > summary");

  // ---------- de lijst ----------
  await page.click("#saved > summary");
  check("aantal", await text("savedCount"), "5");
  check("rij", (await row("savedList", 0).innerText()).replace(/\s+/g, " "), /^Bestaat <b>Niet<\/b> Onbekend Radio 2 · vandaag 12:19$/);
  check("link naar Spotify", await row("savedList", 1).locator("a").getAttribute("href"), "https://open.spotify.com/search/ABBA%20Dancing%20Queen");
  await row("savedList", 1).locator(".heart").click();
  check("weghalen: blijft nog even staan", `${await saved()} | ${await row("savedList", 1).getAttribute("class")}`, "(Just Like) Starting Over, Runaways, Road To Hell, Bestaat <b>Niet</b> | row plain gone");
  await row("savedList", 1).locator(".heart").click();
  check("terugzetten: weer op dezelfde plek", await saved(), "(Just Like) Starting Over, Runaways, Road To Hell, Dancing Queen, Bestaat <b>Niet</b>");
  await page.click("#savedCopy"); await page.waitForTimeout(100);
  check("lijst kopiëren", await page.evaluate(() => navigator.clipboard.readText()), /^Onbekend - Bestaat <b>Niet<\/b>\nABBA - Dancing Queen\nChris Rea - Road To Hell\nThe Killers - Runaways\nJohn Lennon - \(Just Like\) Starting Over$/);
  check("waar je hem plakt", await text("copyHelp"), /tunemymusic\.com/);
  await shot("lijst");

  // ---------- koppelen ----------
  check("knop, niet gekoppeld", await text("spAdd"), "Zet in Spotify");
  await page.click("#spAdd");
  check("uitleg met het goede adres", await text("spSetup"), /Create app.*http:\/\/localhost:8123\/ .*Client ID/);
  await shot("koppelen");
  await page.fill("#spClient", "kort"); await page.click("#spLink");
  check("verkeerde Client ID", await text("spStatus"), /lijkt geen Client ID/);
  const back = async () => { await page.waitForURL("http://localhost:8123/"); await page.waitForTimeout(500); await page.clock.runFor(1500); };
  sp.deny = true;
  await page.fill("#spClient", ` ${CLIENT} `); await page.click("#spLink"); await page.waitForTimeout(300); await back();
  check("toestemming geweigerd", await text("spStatus"), "Je hebt Spotify geen toestemming gegeven.");
  check("Client ID staat er nog", await page.inputValue("#spClient"), CLIENT);
  sp.deny = false;
  await page.click("#spLink"); await page.waitForTimeout(300); await back();
  check("aanvraag klopt", `${sp.auth.client_id === CLIENT} ${sp.auth.response_type} ${sp.auth.code_challenge_method} ${sp.auth.scope} ${sp.auth.redirect_uri}`, "true code S256 playlist-modify-private playlist-modify-public http://localhost:8123/");
  check("gekoppeld", `${await text("spStatus")} | ${await text("spAdd")} | ${page.url()}`, 'Gekoppeld met Spotify. Tik op de knop om je nummers in een lijst te zetten. | Zet 5 nummers in Spotify | http://localhost:8123/');
  check("nummers staan er nog", await text("savedCount"), "5");

  // ---------- in de lijst zetten ----------
  const add = async () => { await page.click("#spAdd"); for (let i = 0; i < 12; i++) { await page.waitForTimeout(100); await page.clock.runFor(300); } };
  sp.fail = "weg"; await add();
  check("geen verbinding", `${await text("spStatus")} | ${await text("spAdd")}`, "Geen verbinding met Spotify. Probeer het straks nog eens. | Zet 5 nummers in Spotify");
  sp.fail = 429; await add();
  check("in Spotify (na even wachten)", await text("spStatus"), '4 nummers staan nu in je lijst "Radio Fix". 1 niet gevonden. Tik op het pijltje om zelf te zoeken.');
  check("lijst bij Spotify", sp.lists.map((l) => `${l.name} ${l.public} ${l.uris}`).join("; "), "Radio Fix false len,run,rea,abba");
  check("klaar: geen knop, wel de lijst", `${await text("spAdd")} | ${await page.getAttribute("#spOpen", "href")}`, "(verborgen) | https://open.spotify.com/playlist/lijst1");
  check("rijen", (await text("savedList")), /niet gevonden op Spotify Dancing Queen ABBA ✓ in je Spotify-lijst/);
  check("link naar het gevonden nummer", await row("savedList", 1).locator("a").getAttribute("href"), "https://open.spotify.com/track/abba");
  await shot("klaar");

  // Sleutel verlopen, lijst weg bij Spotify, koppeling verlopen.
  sp.valid = "anders"; catalog.push(hit("nieuw", "Bestaat Niet", "Onbekend"));
  await page.evaluate(() => { window.RadioNummers.save({ artist: "ABBA", title: "Dancing Queen 2" }); });
  catalog.push(hit("abba2", "Dancing Queen 2", "ABBA"));
  check("nieuw nummer: knop terug", await text("spAdd"), "Zet 1 nummer in Spotify");
  sp.log = []; await add();
  check("sleutel ververst, alleen het nieuwe erbij", `${sp.log[0]} | ${sp.lists[0].uris} | ${await text("spStatus")}`, 'token refresh_token | len,run,rea,abba,abba2 | 1 nummer staat nu in je lijst "Radio Fix".');
  sp.lists[0].weg = true;
  await page.evaluate(() => { window.RadioNummers.save({ artist: "The Killers", title: "Runaways 2" }); }); catalog.push(hit("run2", "Runaways 2", "The Killers"));
  await add();
  check("lijst bestaat niet meer: nieuwe lijst", `${sp.lists.length} ${sp.lists[1] && sp.lists[1].uris}`, "2 run2");
  check("en de andere nummers kunnen daar ook in", await text("spAdd"), "Zet 5 nummers in Spotify");
  sp.valid = "anders"; sp.expired = true; await add();
  check("koppeling verlopen: uitleg open", `${await text("spStatus")} | ${await text("spAdd")} | ${await page.isVisible("#spSetup")}`, "Je koppeling met Spotify is verlopen. Koppel opnieuw. | Zet in Spotify | true");
  sp.expired = false;
  await page.click("#spLink"); await page.waitForTimeout(300); await back();
  check("opnieuw gekoppeld, zelfde lijst", `${await text("spAdd")} | ${await page.getAttribute("#spOpen", "href")}`, "Zet 5 nummers in Spotify | https://open.spotify.com/playlist/lijst2");
  sp.fail = 403; await add();
  check("geweigerd door Spotify", await text("spStatus"), /^Spotify staat dit niet toe \("nee"\)/);
  await page.click("#spUnlink");
  check("ontkoppeld", `${await text("spAdd")} | ${await text("savedCount")} | ${await page.evaluate(() => localStorage.getItem("radiofix.spotify"))}`, "Zet in Spotify | 7 | null");

  // ---------- het goede nummer kiezen (schrijfwijzen zoals de zenders en Spotify ze geven) ----------
  const pick = (song, ...options) => page.evaluate(([s, o]) => { const n = o.map(([name, ...a]) => window.RadioSpotify.score(s, { name, artists: a.map((x) => ({ name: x })) })); const m = Math.max(...n); return m > 0 ? o[n.indexOf(m)][0] : "-"; }, [song, options]);
  const cases = [
    [{ artist: "JOHN LENNON", title: "(JUST LIKE) STARTING OVER" }, [["Starting Over", "Chris Stapleton"], ["(Just Like) Starting Over - Remastered 2010", "John Lennon"]], "(Just Like) Starting Over - Remastered 2010"],
    [{ artist: "TOM PETTY & THE HEARTBREAKERS", title: "AMERICAN GIRL" }, [["American Girl - Live", "Tom Petty and the Heartbreakers"], ["American Girl", "Tom Petty and the Heartbreakers"]], "American Girl"],
    [{ artist: "Brandy & Monica", title: "The Boy Is Mine" }, [["the boy is mine", "Ariana Grande"], ["The Boy Is Mine", "Brandy", "Monica"]], "The Boy Is Mine"],
    [{ artist: "Paul McCartney & Wings", title: "Band On The Run" }, [["Band On The Run - Remastered 2010", "Paul McCartney", "Wings"]], "Band On The Run - Remastered 2010"],
    [{ artist: "Meat Loaf", title: "I'd Do Anything For Love (But I Won't Do That)" }, [["I’d Do Anything For Love (But I Won’t Do That) - Single Edit", "Meat Loaf"]], "I’d Do Anything For Love (But I Won’t Do That) - Single Edit"],
    [{ artist: "Céline Dion", title: "That's The Way It Is" }, [["That's the Way It Is", "Celine Dion"]], "That's the Way It Is"],
    [{ artist: "U2", title: "One" }, [["One", "Metallica"], ["One", "U2"]], "One"],
    [{ artist: "THE THE", title: "THIS IS THE DAY" }, [["This Is the Day", "The The"]], "This Is the Day"],
    [{ artist: "Keane", title: "Sovereign Light Cafe" }, [["Sovereign Light Café", "Keane"]], "Sovereign Light Café"],
    [{ artist: "Snelle & Ronnie Flex", title: "in De Schuur" }, [["In De Schuur", "Snelle", "Ronnie Flex"]], "In De Schuur"],
    [{ artist: "Queen", title: "Innuendo" }, [["Innuendo", "Queen Tribute Band"], ["We Will Rock You", "Queen"]], "Innuendo"],
    [{ artist: "Ashe", title: "Stop The Wedding!" }, [["Wedding", "Iemand"], ["Stop", "Spice Girls"]], "-"],
  ];
  for (const [song, options, want] of cases) check(`Spotify: ${song.artist} - ${song.title}`, await pick(song, ...options), want);

  await browser.close();
  console.log(fails ? `${fails} FOUT(EN)` : "Alles goed");
  process.exit(fails ? 1 : 0);
})();
