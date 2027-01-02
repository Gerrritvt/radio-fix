// Nummers bewaren die je leuk vindt (v24), en de lijst met vorige nummers. Los van het geluid: dit bestand luistert naar het bericht
// "radiofix:now" uit app.js. app.js roept alleen save() aan, bij twee keer snel op pauze en bij ⏭ (zie "nummer bewaren" in app.js).
// Alles staat op de telefoon zelf (localStorage radiofix.nummers); spotify.js zet het op verzoek in een Spotify-lijst.
window.RadioNummers = (() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const KEY = "radiofix.nummers", spotify = window.RadioSpotify;
  const STATIONS = { radio2: "Radio 2", arrow: "Arrow" };
  // Tekst altijd via textContent: titels van een zender worden nooit als HTML gelezen.
  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null && k !== false) e.append(k);
    return e;
  }
  function icon(id) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS("http://www.w3.org/2000/svg", "use");
    s.setAttribute("class", "ic");
    u.setAttribute("href", "#" + id);
    s.append(u);
    return s;
  }
  // Zelfde nummer herkennen, ook als de schrijfwijze iets verschilt: "American Pie (edit)" = "American pie".
  const norm = (x) => { const n = (y) => y.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); return n(x.replace(/\(.*?\)/g, "")) || n(x); };
  const keyOf = (s) => norm(s.artist) + "|" + norm(s.title);

  // ---------- bewaren ----------
  // [{ artist, title, at, station, uri?, list?, miss? }], oudste eerst. uri/list/miss: zie spotify.js.
  let songs = (() => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v.filter((x) => x && x.title) : []; } catch { return []; } })();
  let gone = [];                       // net weggehaald: blijft in beeld staan tot je de lijst dichtklapt, om terug te kunnen
  const find = (s) => { const k = keyOf(s); return songs.find((x) => keyOf(x) === k); };
  function store() { try { localStorage.setItem(KEY, JSON.stringify(songs)); return true; } catch (err) { console.warn(err); return false; } }

  // "nieuw" | "al" (stond er al in) | "" (bewaren lukt niet)
  function save({ artist, title }) {
    if (!title) return "";
    if (find({ artist, title })) return "al";
    const k = keyOf({ artist, title }), old = gone.find((x) => keyOf(x) === k);
    gone = gone.filter((x) => x !== old);
    songs.push(old || { artist, title, at: Date.now(), station: now.station || "radio2" });
    songs.sort((a, b) => a.at - b.at);
    if (!store()) { songs = songs.filter((x) => keyOf(x) !== k); return ""; }
    // Vraag de browser om dit niet op te ruimen als de telefoon vol raakt.
    try { navigator.storage.persist().catch(() => {}); } catch {}
    render();
    return "nieuw";
  }
  function remove(s) {
    const x = find(s);
    if (!x) return;
    songs = songs.filter((y) => y !== x);
    if ($("saved").open) gone.push(x);
    store();
    render();
  }

  // ---------- hartjes ----------
  function paint(b, s) {
    const on = !!find(s);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? `${s.title} niet meer bewaren` : `${s.title} bewaren`);
  }
  function toggle(s) { if (find(s)) remove(s); else if (!save(s)) alert("Bewaren lukt niet op dit toestel."); }
  function heart({ artist, title }) {
    const s = { artist, title }, b = el("button", "heart", icon("i-heart"));
    b.type = "button";
    b.addEventListener("click", (e) => { e.preventDefault(); toggle(s); });
    b.song = s;
    paint(b, s);
    return b;
  }
  function paintAll() {
    for (const b of document.querySelectorAll(".heart")) paint(b, b.song);
    if (current) paint($("like"), current);
  }

  // ---------- het nummer van nu ----------
  let now = { playing: false, kind: "", station: "" }, current = null;
  function renderLike() {
    current = now.kind === "music" && now.title ? { artist: now.artist, title: now.title } : null;
    $("like").hidden = !current;
    if (current) paint($("like"), current);
  }
  function pop() { const b = $("like"); b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); }
  $("like").addEventListener("click", () => { if (!current) return; toggle(current); if (find(current)) pop(); });

  // ---------- bewaarde nummers ----------
  const TZ = "Europe/Amsterdam";
  const fmtTime = new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const fmtDay = new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, day: "numeric", month: "short" });
  function when(t) {
    const d = fmtDay.format(t);
    return d === fmtDay.format(Date.now()) ? `vandaag ${fmtTime.format(t)}` : d;
  }
  const SAVED_FIRST = 25;
  let savedMax = SAVED_FIRST;
  function savedRow(s) {
    const a = el("a", "row-link", icon("i-open")), isGone = gone.includes(s);
    a.href = s.uri ? `https://open.spotify.com/track/${s.uri.split(":").pop()}` : `https://open.spotify.com/search/${encodeURIComponent(`${s.artist} ${s.title}`)}`;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.setAttribute("aria-label", `${s.title} ${s.uri ? "openen" : "zoeken"} in Spotify`);
    const state = spotify && spotify.inList(s) ? "✓ in je Spotify-lijst" : s.miss ? "niet gevonden op Spotify" : `${STATIONS[s.station] || ""} · ${when(s.at)}`;
    return el("div", "row plain" + (isGone ? " gone" : ""), el("span", "row-text", el("b", "", s.title), el("small", "", s.artist), el("small", "", state)), a, heart(s));
  }
  let busy = false;
  function renderSaved() {
    const n = songs.length;
    const all = [...songs, ...gone].sort((a, b) => b.at - a.at);
    $("savedCount").textContent = n ? String(n) : "";
    $("savedEmpty").hidden = all.length > 0;
    $("savedActions").hidden = !n;
    $("savedList").replaceChildren(...($("saved").open ? all.slice(0, savedMax).map(savedRow) : []));
    $("savedMore").hidden = all.length <= savedMax;
    const todo = spotify ? songs.filter((s) => !spotify.inList(s) && !s.miss).length : 0;
    $("spAdd").hidden = !spotify || (spotify.linked && !todo && !busy);
    $("spAdd").disabled = busy;
    $("spAdd").textContent = busy ? "Bezig…" : !spotify || !spotify.linked ? "Zet in Spotify" : `Zet ${todo} ${todo === 1 ? "nummer" : "nummers"} in Spotify`;
    $("spOpen").hidden = !(spotify && spotify.url);
    if (spotify && spotify.url) $("spOpen").href = spotify.url;
    $("spUnlink").hidden = !(spotify && spotify.linked);
  }
  $("saved").addEventListener("toggle", () => { gone = []; savedMax = SAVED_FIRST; renderSaved(); });
  $("savedMore").addEventListener("click", () => { savedMax += 50; renderSaved(); });

  async function copy(text, button) {
    const label = button.textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = "Gekopieerd"; } catch { prompt("Kopieer dit:", text); return false; }
    setTimeout(() => { button.textContent = label; }, 2000);
    return true;
  }
  $("savedCopy").addEventListener("click", async () => {
    await copy([...songs].reverse().map((s) => `${s.artist} - ${s.title}`).join("\n"), $("savedCopy"));
    $("copyHelp").hidden = false;
  });

  // ---------- Spotify ----------
  const say = (text) => { $("spStatus").textContent = text; };
  const explain = (err) => { if (!err.shown) console.warn(err); say(err.shown ? err.message : "Er ging iets mis met Spotify. Probeer het nog eens."); };
  function showSetup(on) {
    $("spSetup").hidden = !on;
    if (!on) return;
    $("spUri").textContent = spotify.redirectUri;
    if (!$("spClient").value) $("spClient").value = spotify.clientId;
  }
  if (spotify) {
    $("spAdd").addEventListener("click", async () => {
      if (busy) return;
      if (!spotify.linked) { say(""); showSetup($("spSetup").hidden); return; }
      busy = true;
      renderSaved();
      try {
        const r = await spotify.add(songs, store, (i, n) => say(`Zoeken op Spotify: ${i} van ${n}…`));
        say([r.added ? `${r.added} ${r.added === 1 ? "nummer staat" : "nummers staan"} nu in je lijst "Radio Fix".` : "",
          r.missing ? `${r.missing} niet gevonden. Tik op het pijltje om zelf te zoeken.` : ""].filter(Boolean).join(" "));
      } catch (err) {
        explain(err);
        if (!spotify.linked) showSetup(true);
      }
      busy = false;
      renderSaved();
    });
    $("spCopyUri").addEventListener("click", () => copy(spotify.redirectUri, $("spCopyUri")));
    $("spLink").addEventListener("click", () => { say(""); spotify.link($("spClient").value).catch(explain); });
    $("spUnlink").addEventListener("click", () => {
      if (!confirm("Koppeling met Spotify weghalen? Je lijst in Spotify blijft bestaan.")) return;
      spotify.unlink();
      say("Spotify is ontkoppeld.");
      renderSaved();
    });
    // Net terug van het inloggen bij Spotify.
    spotify.finish().then((ok) => {
      if (!ok) return;
      $("saved").open = true;
      say(songs.length ? "Gekoppeld met Spotify. Tik op de knop om je nummers in een lijst te zetten." : "Gekoppeld met Spotify.");
      renderSaved();
    }).catch((err) => { $("saved").open = true; explain(err); showSetup(true); });
  }

  // ---------- vorige nummers (v20) ----------
  // Wat er vóór het nummer van nu op de radio was, nieuwste bovenaan. Klopt ook als je de app net opent: de zender geeft de laatste
  // nummers zelf. Staat de Top 2000 aan, dan maakt top2000.js deze lijst (pastElsewhere), met verhaal en posities erbij.
  const PAST_FIRST = 5, PAST_MORE = 10;
  let pastMax = PAST_FIRST, pastKey = "";
  function renderPast() {
    if (api.pastElsewhere) return;
    const box = $("past"), known = (now.played || []).filter((t) => t.start <= now.heardAt);
    const live = current ? keyOf(current) : "";
    // Soms meldt een zender hetzelfde nummer twee keer achter elkaar: één rij, met het vroegste begin.
    const list = [];
    for (const t of known.slice(live ? Math.max(0, known.findIndex((t) => keyOf(t) === live)) : 0)) {
      const last = list[list.length - 1], id = keyOf(t);
      if (last && last.id === id) last.time = t.start;
      else list.push({ id, artist: t.artist, title: t.title, time: t.start });
    }
    if (live && list.length && list[0].id === live) list.shift();
    box.hidden = !list.length;
    if (!box.open) return;
    const key = [pastMax, ...list.map((e) => e.id + e.time)].join();
    if (key === pastKey) return;
    pastKey = key;
    $("pastList").replaceChildren(...list.slice(0, pastMax).map((e) => el("div", "row plain",
      el("span", "row-text", el("b", "", e.title), el("small", "", e.artist)), el("span", "row-side", fmtTime.format(e.time)), heart(e))));
    $("pastMore").hidden = list.length <= pastMax;
  }
  $("past").addEventListener("toggle", () => { pastMax = PAST_FIRST; pastKey = ""; renderPast(); });
  $("pastMore").addEventListener("click", () => { pastMax += PAST_MORE; renderPast(); });

  function render() { renderSaved(); paintAll(); }
  window.addEventListener("radiofix:now", (e) => { now = e.detail; renderLike(); renderPast(); });
  render();
  const api = { save, heart, paintAll, pop, pastElsewhere: false, get songs() { return songs; }, get now() { return now; } };
  return api;
})();
