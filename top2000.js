// Top 2000: info over het nummer dat je nu hoort, en je eigen lijst met statistieken (v11).
// Staat helemaal los van het geluid: dit bestand luistert alleen naar het bericht "radiofix:now"
// uit app.js en stuurt niets terug. Gaat hier iets mis, dan speelt de radio gewoon door.
// De lijsten van de groep staan in config.js (top2000.people). Iedereen kiest op zijn eigen telefoon wie hij
// is (v15); die lijst is dan "Jouw", de anderen zijn vrienden. Sta je er niet bij: plak de mail van NPO of
// open een persoonlijke link (#mijntop=...). Keuze en geplakte lijst staan alleen in localStorage.
(() => {
  "use strict";
  const cfg = window.RADIO_CONFIG.top2000;
  if (!cfg) return;
  const $ = (id) => document.getElementById(id);
  const SITE = "https://www.nporadio2.nl";
  const LS_MINE = "radiofix.mijntop", LS_WHO = "radiofix.wie", LS_CHART = "radiofix.top2000", LS_HIST = "radiofix.top2000.jaren";

  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  // Tekst altijd via textContent: titels van NPO worden nooit als HTML gelezen.
  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null && k !== false) e.append(k);
    return e;
  }
  const norm = (s) => String(s).normalize("NFD").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");
  const keyOf = (artist, title) => norm(artist) + "|" + norm(title);
  const stories = new Map((window.TOP2000_VERHALEN || []).map(([a, t, year, text]) => [keyOf(a, t), { year, text }]));

  // ---------- wie ben jij ----------
  const people = (cfg.people || []).map((p) => ({ name: p.name, pos: [...p.pos].sort((a, b) => b - a), missed: p.missed || [] }));
  const OWN = "*";   // een zelf geplakte lijst in plaats van een naam uit de groep
  let own = read(LS_MINE);
  if (!own || own.edition !== cfg.edition || !Array.isArray(own.pos) || !own.pos.length) own = null;
  let who = null, mine = null, friends = people;
  let listKey = "", friendsKey = "", shownKey = "";
  // Is de geplakte lijst gewoon die van iemand uit de groep, dan ben je diegene (en niet ook je eigen vriend).
  const sameAs = (list) => { const k = [...list.pos].sort((a, b) => b - a).join(); const p = people.find((x) => x.pos.join() === k); return p ? p.name : OWN; };
  function setWho(name) {
    mine = name === OWN ? own : people.find((p) => p.name === name) || null;
    who = mine ? name : null;
    friends = people.filter((p) => p !== mine);
    listKey = friendsKey = ""; shownKey = "-";
  }
  setWho(read(LS_WHO) || (own ? sameAs(own) : null));
  const friendsOf = (s) => (s ? friends.filter((f) => f.pos.includes(s.pos)).map((f) => f.name) : []);
  const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} en ${list[list.length - 1]}` : list[0] || "");

  // Link: #mijntop=3-8-9&gemist=Artiest~Titel|Artiest~Titel (posities in de lijst van dit jaar).
  const cleanPos = (list) => [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 2000))];
  function parseLink(hash) {
    const p = new URLSearchParams(hash);
    return { pos: cleanPos((p.get("mijntop") || "").split("-").filter(Boolean)),
      missed: (p.get("gemist") || "").split("|").filter(Boolean).slice(0, 50).map((s) => { const [artist, title] = s.split("~"); return { artist, title: title || "" }; }) };
  }
  // Geplakt: de persoonlijke link, de mail van NPO ("Nummer 1898"), of alleen nummers ("3, 8, 9").
  function parsePasted(text) {
    const at = text.indexOf("mijntop=");
    if (at >= 0) return parseLink(text.slice(at).split(/\s/)[0]);
    if (/^[\d\s,;.-]+$/.test(text)) return { pos: cleanPos(text.match(/\d+/g) || []), missed: [] };
    const pos = cleanPos([...text.matchAll(/\bnummer\s+(\d{1,4})\b/gi)].map((m) => m[1]));
    // De nummers die het niet haalden: steeds een regel artiest en een regel titel.
    const part = /niet gered:?([^]*?)(?:De uitzending van|$)/i.exec(text);
    const lines = part ? part[1].split("\n").map((l) => l.trim()).filter(Boolean) : [];
    const missed = [];
    if (lines.length % 2 === 0 && lines.length <= 100) for (let i = 0; i < lines.length; i += 2) missed.push({ artist: lines[i], title: lines[i + 1] });
    return { pos, missed };
  }
  function saveMine({ pos, missed }) {
    own = { edition: cfg.edition, pos: pos.sort((a, b) => b - a), missed };
    setWho(sameAs(own));
    const ok = write(LS_MINE, own) && write(LS_WHO, who);
    choosing = false;
    note(ok ? `Je lijst staat nu op deze telefoon (${pos.length} ${pos.length === 1 ? "nummer" : "nummers"}).` : "Bewaren lukte niet: je lijst verdwijnt als je de app sluit.");
  }
  const note = (text) => { $("mineNote").textContent = text; $("mineNote").hidden = !text; };

  // Keuzelijst: staat open zolang je niets gekozen hebt, en daarna via de knop met je naam.
  let choosing = false;
  function renderWho() {
    $("mineTitle").textContent = mine ? "Jouw Top 2000" : "Top 2000";
    $("mineSetup").hidden = !!mine && !choosing;
    $("whoBtn").hidden = !mine;
    $("whoBtn").textContent = choosing ? "Sluiten" : who === OWN ? "Eigen lijst · wissel" : `${who} · wissel`;
    $("whoBtn").setAttribute("aria-expanded", String(choosing));
    const key = [who, !!own].join();
    if ($("whoList").dataset.key === key) return;   // niet elke seconde nieuwe knoppen
    $("whoList").dataset.key = key;
    $("whoList").replaceChildren(...[...people.map((p) => p.name), ...(own && sameAs(own) === OWN ? [OWN] : [])].map((name) => {
      const b = el("button", "pill" + (name === who ? " strong" : ""), name === OWN ? "Eigen lijst" : name);
      b.type = "button";
      b.setAttribute("aria-pressed", String(name === who));
      b.addEventListener("click", () => {
        setWho(name);
        choosing = false;
        note(write(LS_WHO, name) ? "" : "Bewaren lukte niet: kies je naam opnieuw als je de app weer opent.");
        renderAll();
        loadChart();
      });
      return b;
    }));
  }
  $("whoBtn").addEventListener("click", () => { choosing = !choosing; note(""); renderWho(); });

  function importFromLink() {
    if (!location.hash.includes("mijntop=")) return false;
    const got = parseLink(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + location.search);
    if (!got.pos.length) return false;
    saveMine(got);
    return true;
  }
  $("mineSave").addEventListener("click", () => {
    const got = parsePasted($("minePaste").value.trim());
    if (!got.pos.length) {
      note("Hier staan geen nummers uit de Top 2000 in. Plak de hele mail van NPO.");
      return;
    }
    saveMine(got);
    $("minePaste").value = "";
    renderAll();
    loadChart();
  });

  // ---------- de lijst van NPO ----------
  let songs = [], byPos = new Map(), byKey = new Map();
  function setChart(rows) {
    songs = rows.map(([pos, prev, artist, title, time, cover, page, slug]) => {
      const s = { pos, prev, artist, title, time, cover, page, slug, key: keyOf(artist, title) };
      const st = stories.get(s.key);
      s.year = st ? st.year : null;
      s.story = st ? st.text : "";
      return s;
    });
    byPos = new Map(songs.map((s) => [s.pos, s]));
    byKey = new Map(songs.map((s) => [s.key, s]));
  }
  async function getJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  let chartBusy = false, chartAt = 0, chartTry = 0;
  async function loadChart() {
    if (chartBusy || Date.now() - chartAt < cfg.refreshHours * 3600e3 || Date.now() - chartTry < 60e3) return;
    chartBusy = true;
    chartTry = Date.now();
    try {
      const json = await getJson(cfg.chartUrl);
      const rows = (json.positions || []).filter((p) => p.position && p.track).map((p) => [
        p.position.current, p.position.previous || 0, p.track.artist || "", p.track.title || "",
        p.broadcastUnixTime || 0, p.track.coverUrl || "", p.track.detailUrl || "",
        (p.track.historyUrl || "").split("/").slice(-2).join("/")]);
      if (!rows.length) throw new Error("lege lijst");
      setChart(rows);
      chartAt = Date.now();
      write(LS_CHART, { edition: cfg.edition, at: chartAt, rows });
      renderAll();
    } catch { /* oude lijst houden; over een minuut opnieuw */ } finally { chartBusy = false; }
  }

  // ---------- posities per jaar ----------
  const hist = read(LS_HIST) || {};
  const histBusy = new Map();
  function history_(song) {
    if (hist[song.key]) return Promise.resolve(hist[song.key]);
    if (histBusy.has(song.key)) return histBusy.get(song.key);
    const job = (async () => {
      const api = SITE + "/api/statistics/";
      const enc = (s) => encodeURIComponent(s.replace(/\//g, " "));
      // Schrijfwijze verschilt soms ("Red Eyes (Albumversie)" of "Police" zonder The): soepel zoeken,
      // en daarna controleren of de positie van dit jaar precies klopt.
      const core = (s) => norm(s.replace(/\b(ft|feat)\b.*$/i, "").replace(/^the /i, ""));
      const near = (x, y) => !!x && !!y && (x.includes(y) || y.includes(x));
      const match = (x) => `${x.artist_slug}/${x.title_slug}` === song.slug ||
        (norm(x.title || "") === norm(song.title) && near(core(x.artist || ""), core(song.artist)));
      const year = cfg.edition.slice(0, 4), tried = new Set();
      let out = null, failed = false;
      const plain = song.title.replace(/\(.*?\)/g, "").trim() || song.title;
      for (const q of new Set([`search/track/${enc(song.title)}`, `search/track/${enc(plain)}`, `search/tracks/${enc(song.artist)}`])) {
        try {
          const found = await getJson(api + q);
          for (const x of (Array.isArray(found) ? found : []).filter(match).slice(0, 4)) {
            if (tried.has(x.id)) continue;
            tried.add(x.id);
            const rows = await getJson(api + "positions/track/" + x.id);
            const own = rows.find((r) => r.name === year);
            if (!own || Number(own.position) !== song.pos) continue;
            out = { p: rows.map((r) => [Number(r.name), Number(r.position) || 0]), y: (rows.find((r) => r.release_year) || {}).release_year || null };
            break;
          }
        } catch { failed = true; }
        if (out) break;
      }
      if (!out) throw new Error(failed ? "geen verbinding" : "onbekend");
      hist[song.key] = out;
      write(LS_HIST, hist);
      return out;
    })();
    histBusy.set(song.key, job);
    job.catch(() => {}).then(() => histBusy.delete(song.key));
    return job;
  }

  // ---------- tijd ----------
  const TZ = "Europe/Amsterdam";
  const fmtTime = new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const fmtDay = new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
  const dayKey = (t) => fmtDay.format(t);
  function dayWord(t) {
    if (dayKey(t) === dayKey(Date.now())) return "Vandaag";
    if (dayKey(t) === dayKey(Date.now() + 86400e3)) return "Morgen";
    const d = dayKey(t); return d[0].toUpperCase() + d.slice(1);
  }
  function until(ms) {
    const min = Math.max(1, Math.round(ms / 60e3));
    const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    const dag = d === 1 ? "1 dag" : `${d} dagen`;
    if (d) return h ? `${dag} en ${h} uur` : dag;
    return h ? `${h} uur en ${m} min` : `${m} min`;
  }

  // ---------- bouwstenen ----------
  function trend(s) {
    const c = !s.prev ? ["new", "Nieuw", "nieuw ten opzichte van vorig jaar"]
      : s.prev > s.pos ? ["up", `▲ ${s.prev - s.pos}`, `gestegen, vorig jaar ${s.prev}`]
      : s.prev < s.pos ? ["down", `▼ ${s.pos - s.prev}`, `gedaald, vorig jaar ${s.prev}`]
      : ["same", "＝", "zelfde plek als vorig jaar"];
    const e = el("span", "trend " + c[0], c[1]);
    e.setAttribute("aria-label", c[2]);
    return e;
  }
  const trendText = (s) => !s.prev ? "Vorig jaar niet in de lijst" : s.prev === s.pos ? `Vorig jaar ook op ${s.prev}` : `Vorig jaar op ${s.prev}`;

  // Lijn met de positie per jaar: 1 bovenaan, geen lijn door jaren buiten de lijst. De as loopt
  // standaard van 1 tot 2000 (zo zie je meteen hoe hoog een nummer staat); met "Inzoomen" kies je
  // zelf een gebied, nooit buiten 1-2000.
  const svg = (tag, attrs) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const LAST = 2000, MIN_SPAN = 10;
  let chartId = 0;
  function chart(points) {
    const inList = points.filter((p) => p[1]);
    const W = 320, H = 170, L = 34, R = 12, T = 12, B = 22;
    const y0 = points[0][0], y1 = points[points.length - 1][0];
    const best = inList.reduce((a, b) => (b[1] < a[1] ? b : a)), last = inList[inList.length - 1];
    const x = (yr) => L + ((yr - y0) / (y1 - y0 || 1)) * (W - L - R);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "hist", role: "img" });
    s.setAttribute("aria-label", `Positie per jaar. Beste: ${best[1]} in ${best[0]}. Laatste: ${last[1]} in ${last[0]}.`);
    const out = el("p", "hist-read");
    let lo = 1, hi = LAST, sel = last, note = best[0] === last[0] ? " (beste jaar)" : ` · beste: ${best[1]} in ${best[0]}`;

    function draw() {
      const y = (p) => T + ((p - lo) / (hi - lo)) * (H - T - B);
      const clip = "hist-" + ++chartId;
      const cp = svg("clipPath", { id: clip });
      cp.append(svg("rect", { x: L - 6, y: T - 6, width: W - L - R + 12, height: H - T - B + 12 }));
      s.replaceChildren(cp);
      const ticks = lo === 1 && hi === LAST ? [1, 500, 1000, 1500, 2000] : [lo, Math.round((lo + hi) / 2), hi];
      for (const p of ticks) {
        s.append(svg("line", { x1: L, x2: W - R, y1: y(p), y2: y(p), class: "grid" }));
        const t = svg("text", { x: L - 6, y: y(p) + 3.5, "text-anchor": "end" }); t.textContent = p; s.append(t);
      }
      for (const [yr, anchor] of [[y0, "start"], [y1, "end"]]) {
        const t = svg("text", { x: x(yr), y: H - 6, "text-anchor": anchor }); t.textContent = yr; s.append(t);
      }
      const g = svg("g", { "clip-path": `url(#${clip})` });
      let d = "", pen = false;
      points.forEach(([yr, p], i) => {
        if (!p) { pen = false; return; }
        d += `${pen ? "L" : "M"}${x(yr).toFixed(1)} ${y(p).toFixed(1)}`;
        pen = true;
        const alone = !(points[i - 1] && points[i - 1][1]) && !(points[i + 1] && points[i + 1][1]);
        if (alone) g.append(svg("circle", { cx: x(yr), cy: y(p), r: 2.5, class: "dot" }));
      });
      g.append(svg("path", { d, class: "line" }));
      s.append(svg("line", { x1: x(sel[0]), x2: x(sel[0]), y1: T, y2: H - B, class: "cursor" }), g);
      if (sel[1]) g.append(svg("circle", { cx: x(sel[0]), cy: y(sel[1]), r: 4.5, class: "dot ring" }));
      out.textContent = `${sel[0]}: ${sel[1] ? "nummer " + sel[1] : "niet in de lijst"}${note}`;
    }
    const move = (e) => {
      const r = s.getBoundingClientRect();
      const yr = y0 + (((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (y1 - y0);
      const p = points.reduce((a, b) => (Math.abs(b[0] - yr) < Math.abs(a[0] - yr) ? b : a));
      if (p === sel && !note) return;
      sel = p; note = "";
      draw();
    };
    s.addEventListener("pointerdown", move);
    s.addEventListener("pointermove", move);

    // Inzoomen: begint passend om dit nummer, daarna zelf bij te stellen met twee schuiven.
    const slider = (label) => {
      const i = el("input"); i.type = "range"; i.min = 1; i.max = LAST; i.step = 1;
      const v = el("b");
      return { i, v, row: el("label", "zoom-row", el("span", "", label, " ", v), i) };
    };
    const from = slider("Van nummer"), to = slider("Tot nummer");
    const sync = () => { from.i.value = lo; to.i.value = hi; from.v.textContent = lo; to.v.textContent = hi; draw(); };
    from.i.addEventListener("input", () => { lo = Math.min(Number(from.i.value), LAST - MIN_SPAN); hi = Math.max(hi, lo + MIN_SPAN); sync(); });
    to.i.addEventListener("input", () => { hi = Math.max(Number(to.i.value), 1 + MIN_SPAN); lo = Math.min(lo, hi - MIN_SPAN); sync(); });
    const zoomBox = el("div", "zoom", from.row, to.row);
    zoomBox.hidden = true;
    const btn = el("button", "pill small", "Inzoomen");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", () => {
      const on = zoomBox.hidden;
      zoomBox.hidden = !on;
      btn.textContent = on ? "Hele lijst (1 tot 2000)" : "Inzoomen";
      btn.setAttribute("aria-expanded", String(on));
      lo = 1; hi = LAST;
      if (on) {
        const a = Math.min(...inList.map((p) => p[1])), b = Math.max(...inList.map((p) => p[1]));
        const pad = Math.max(MIN_SPAN / 2, Math.round((b - a) * 0.08));
        lo = Math.max(1, Math.min(a - pad, LAST - MIN_SPAN)); hi = Math.min(LAST, Math.max(b + pad, lo + MIN_SPAN));
      }
      sync();
    });
    sync();

    const years = el("details", "years", el("summary", "", "Alle jaren"),
      el("p", "", inList.map(([yr, p]) => `${yr}: ${p}`).join(" · ")));
    return el("div", "hist-wrap", el("p", "hist-head", "Door de jaren heen"), s, out, btn, zoomBox, years);
  }

  // Verhaal, grafiek en link. De grafiek wordt pas opgehaald als je dit openklapt.
  function fillAbout(box, song) {
    if (box.dataset.key === song.key) return;
    box.dataset.key = song.key;
    const facts = el("p", "facts", [`Nummer ${song.pos}`, trendText(song), song.year && `uit ${song.year}`].filter(Boolean).join(" · "));
    const place = el("div", "", el("p", "muted", "Posities ophalen…"));
    box.replaceChildren(facts, ...(song.story ? [el("p", "story", song.story)] : []), place);
    if (/^\/muziek\//.test(song.page)) {
      const a = el("a", "more", "Meer bij NPO Radio 2");
      a.href = SITE + song.page; a.target = "_blank"; a.rel = "noopener noreferrer";
      box.append(a);
    }
    history_(song).then((h) => {
      if (box.dataset.key !== song.key) return;
      if (!song.year && h.y) facts.textContent += ` · uit ${h.y}`;
      place.replaceChildren(h.p.some((p) => p[1]) ? chart(h.p) : el("p", "muted", "Geen eerdere posities bekend."));
    }).catch((err) => {
      if (box.dataset.key !== song.key) return;
      place.replaceChildren(el("p", "muted", err.message === "onbekend" ? "Geen eerdere posities gevonden." : "Posities ophalen lukt nu niet."));
      if (err.message !== "onbekend") delete box.dataset.key;   // volgende keer openklappen: opnieuw
    });
  }

  // ---------- nu ----------
  let now = { playing: false, kind: "" }, current = null, shownPos = 0;
  function findSong(d) {
    if (!d.playing || d.kind !== "music") return null;
    const hit = byKey.get(keyOf(d.artist, d.title));
    if (hit) return hit;
    // Schrijfwijze verschilt soms ("I Would Die 4 U"): tijdens de uitzending telt het nummer in de titel.
    const t = Date.now();
    return d.nr && t > cfg.from && t < cfg.to ? byPos.get(d.nr) || null : null;
  }
  const isMine = (s) => !!(s && mine && mine.pos.includes(s.pos));
  function renderNow() {
    const song = findSong(now);
    const key = song ? song.key + isMine(song) : "";
    shownPos = song ? song.pos : 0;
    if (song && Date.now() > cfg.from && Date.now() < cfg.to) reached = Math.min(reached, song.pos);
    if (key !== shownKey) {
      shownKey = key;
      $("hero").classList.toggle("fav", isMine(song));
      $("t2k").hidden = !song;
      const img = $("cover");
      img.hidden = true;
      if (song) {
        $("t2k").replaceChildren(...[isMine(song) && el("span", "fav-badge", "★ Jouw favoriet"), friendsOf(song).length > 0 && el("span", "friend-badge", `★ ${names(friendsOf(song))}`), el("span", "nr", `Nr. ${song.pos}`), trend(song), song.year && el("span", "yr", String(song.year))].filter(Boolean));
        if (/^https:\/\//.test(song.cover)) img.src = song.cover.replace("width=500&height=500", "width=200&height=200");
      }
    }
    // Tijdens de praatjes blijft de info over het laatste nummer staan.
    if (song && song !== current) {
      current = song;
      $("about").hidden = false;
      $("aboutName").textContent = song.title;
      if ($("about").open) fillAbout($("aboutBody"), song);
      else delete $("aboutBody").dataset.key;
    }
  }
  $("cover").addEventListener("load", () => { $("cover").hidden = !shownKey; });
  $("cover").addEventListener("error", () => { $("cover").hidden = true; });
  $("about").addEventListener("toggle", () => { if ($("about").open && current) fillAbout($("aboutBody"), current); });

  // ---------- jouw Top 2000 en die van je vrienden ----------
  // Geweest: de uitzending is voorbij dit nummer (volgens wat je deze sessie hoorde), of de
  // geplande tijd is ruim voorbij. Geplande tijden kloppen op ~2 min na (gemeten 25-12).
  let reached = Infinity;   // laagste positie die je deze sessie hoorde
  const isDone = (s) => s.pos > reached || (s.pos === reached && shownPos !== s.pos) || s.time + cfg.doneAfterMin * 60e3 < Date.now();
  // Rijen per dag; elke rij klapt open voor het verhaal en de grafiek. who(s): namen onder de artiest.
  function fillList(box, list, playing, who) {
    const open = new Set([...box.querySelectorAll("details[open]")].map((d) => +d.dataset.pos));
    const nodes = [];
    let day = "";
    for (const s of list) {
      if (dayWord(s.time) !== day) { day = dayWord(s.time); nodes.push(el("h3", "", day)); }
      const st = s === playing ? "nu" : isDone(s) ? "geweest" : "", by = who(s);
      const d = el("details", "row" + (st ? " is-" + st : ""),
        el("summary", "", el("span", "row-nr", String(s.pos)),
          el("span", "row-text", el("b", "", s.title), el("small", "", s.artist), by && el("small", "row-who", by)),
          el("span", "row-side", el("span", "", st === "geweest" ? "✓ geweest" : st || fmtTime.format(s.time)), trend(s))));
      const body = el("div", "about-body");
      d.dataset.pos = s.pos;
      d.append(body);
      d.addEventListener("toggle", () => { if (d.open) fillAbout(body, s); });
      if (open.has(s.pos)) d.open = true;
      nodes.push(d);
    }
    box.replaceChildren(...nodes);
  }

  // Per vriend het eerstvolgende nummer, plus één lijst met alle nummers van vrienden samen.
  function renderFriends() {
    const all = [...new Set(friends.flatMap((f) => f.pos))].sort((a, b) => b - a).map((p) => byPos.get(p)).filter(Boolean);
    $("friendsNext").hidden = $("friendsFold").hidden = !all.length;
    if (!all.length) return;
    const playing = now.playing && now.kind === "music" && friendsOf(current).length ? current : null;
    const rows = friends.map((f) => {
      const on = playing && f.pos.includes(playing.pos);
      const s = on ? playing : f.pos.map((p) => byPos.get(p)).find((x) => x && !isDone(x));
      const ms = s ? s.time - Date.now() : 0;
      return el("div", "friend" + (on ? " is-nu" : ""), el("b", "friend-name", f.name),
        el("span", "friend-song", s ? s.title : "Alle nummers zijn geweest", s && el("small", "", `${s.artist} · nr. ${s.pos}`)),
        s && el("span", "friend-time", on ? "nu" : ms > 0 ? `over ${until(ms)}` : "zo meteen"));
    });
    $("friendsTitle").textContent = mine ? "Nummers van je vrienden" : "Alle nummers";
    $("friendsNext").replaceChildren(el("p", "next-label", mine ? "Volgende van je vrienden" : "Volgende nummers"), ...rows);

    const done = all.filter(isDone).length;
    $("friendsCount").textContent = `${done} van ${all.length} geweest`;
    const key = [chartAt, mine && mine.pos.join(), done, playing && playing.pos, dayKey(Date.now())].join("|");
    if (key === friendsKey) return;
    friendsKey = key;
    fillList($("friendsList"), all, playing, (s) => names([...friendsOf(s), ...(isMine(s) ? ["jij"] : [])]));
  }

  function renderMine() {
    const list = mine ? mine.pos.map((p) => byPos.get(p)).filter(Boolean) : [];
    $("nextUp").hidden = $("mineFold").hidden = $("statsFold").hidden = !mine;
    if (!mine) return;
    if (!list.length) { $("nextUp").replaceChildren(el("p", "muted", "De Top 2000 wordt opgehaald…")); return; }
    const playing = now.playing && now.kind === "music" && isMine(current) ? current : null;
    const next = list.find((s) => s !== playing && !isDone(s));
    const up = [];
    if (playing) up.push(el("p", "next-now", "★ Je hoort nu een van jouw nummers"));
    if (next) {
      const ms = next.time - Date.now();
      up.push(el("p", "next-label", "Jouw volgende nummer"), el("p", "next-title", next.title), el("p", "next-artist", `${next.artist} · nr. ${next.pos}`),
        el("p", "next-time", el("b", "", ms > 0 ? `Over ${until(ms)}` : "Kan elk moment komen"), ` · ${dayWord(next.time).toLowerCase()} rond ${fmtTime.format(next.time)}`));
    } else if (!playing) up.push(el("p", "next-title", "Al jouw nummers zijn geweest"));
    $("nextUp").replaceChildren(...up);

    const done = list.filter(isDone).length;
    $("mineCount").textContent = `${done} van ${list.length} geweest`;
    const key = [chartAt, mine.pos.join(), done, playing && playing.pos, dayKey(Date.now())].join("|");
    if (key === listKey) return;   // niet elke seconde opnieuw opbouwen (opengeklapte rijen blijven open)
    listKey = key;
    fillList($("mineList"), list, playing, (s) => friendsOf(s).length > 0 && `Ook van ${names(friendsOf(s))}`);
    renderStats(list);
  }

  function renderStats(list) {
    const up = list.filter((s) => s.prev > s.pos), down = list.filter((s) => s.prev && s.prev < s.pos), fresh = list.filter((s) => !s.prev);
    const same = list.length - up.length - down.length - fresh.length;
    const box = [];
    const tile = (big, label, sub) => el("div", "tile", el("b", "", big), el("span", "", label), sub && el("small", "", sub));
    const top = list.reduce((a, b) => (b.pos < a.pos ? b : a));
    const total = list.length + mine.missed.length;
    const tiles = [tile(`${list.length} van ${total}`, "haalden de lijst", `${list.filter((s) => s.pos <= 100).length} in de top 100`),
      tile(`Nr. ${top.pos}`, "je hoogste", top.title)];
    if (up.length) { const s = up.reduce((a, b) => (b.prev - b.pos > a.prev - a.pos ? b : a)); tiles.push(tile(`▲ ${s.prev - s.pos}`, "grootste stijger", s.title)); }
    if (down.length) { const s = down.reduce((a, b) => (b.pos - b.prev > a.pos - a.prev ? b : a)); tiles.push(tile(`▼ ${s.pos - s.prev}`, "grootste daler", s.title)); }
    box.push(el("div", "tiles", ...tiles));
    box.push(el("p", "stat-line", [`${up.length} gestegen`, `${down.length} gedaald`, same && `${same} gelijk`, fresh.length && `${fresh.length} nieuw`].filter(Boolean).join(" · ")));

    const byArtist = new Map();
    for (const s of list) byArtist.set(s.artist, (byArtist.get(s.artist) || 0) + 1);
    const most = [...byArtist].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
    if (most.length) box.push(el("h3", "", "Vaker in je lijst"), el("p", "stat-line", most.map(([a, n]) => `${a} (${n}×)`).join(" · ")));

    // Decennia: jaren die we nog niet weten worden opgehaald (en daarna bewaard).
    const yearOf = (s) => s.year || (hist[s.key] && hist[s.key].y) || null;
    const dec = new Map();
    for (const s of list) { const y = yearOf(s); if (y) { const d = Math.floor(y / 10) * 10; dec.set(d, (dec.get(d) || 0) + 1); } }
    if (dec.size) {
      const ds = [...dec.keys()], max = Math.max(...dec.values()), bars = [];
      for (let d = Math.min(...ds); d <= Math.max(...ds); d += 10) {
        const n = dec.get(d) || 0, bar = el("i");
        bar.style.width = `${(n / max) * 100}%`;
        bars.push(el("div", "bar-row", el("span", "bar-name", `Jaren ${d < 2000 ? "'" + String(d).slice(2) : d}`), el("span", "bar", bar), el("span", "bar-n", String(n))));
      }
      box.push(el("h3", "", "Uit welke tijd"), el("div", "bars", ...bars));
    }
    if (mine.missed.length) box.push(el("h3", "", "Haalden het niet"), el("ul", "missed", ...mine.missed.map((m) => el("li", "", m.title, el("small", "", " " + m.artist)))));
    $("mineStats").replaceChildren(...box);
  }
  // Ontbrekende jaren ophalen als je de statistieken openklapt, één voor één.
  let yearsBusy = false;
  $("statsFold").addEventListener("toggle", async () => {
    if (!$("statsFold").open || !mine || yearsBusy) return;
    yearsBusy = true;
    const list = mine.pos.map((p) => byPos.get(p)).filter(Boolean);
    let got = 0;
    for (const s of list) if (!s.year && !hist[s.key]) { try { await history_(s); got++; } catch { /* overslaan */ } }
    yearsBusy = false;
    if (got && mine) renderStats(list);
  });

  // ---------- aan de slag ----------
  function renderAll() { renderWho(); renderNow(); renderMine(); renderFriends(); }
  window.addEventListener("radiofix:now", (e) => {
    now = e.detail;
    renderAll();
    loadChart();
  });
  window.addEventListener("hashchange", () => { if (importFromLink()) { renderAll(); loadChart(); } });

  const saved = read(LS_CHART);
  if (saved && saved.edition === cfg.edition && Array.isArray(saved.rows)) { setChart(saved.rows); chartAt = saved.at; }
  importFromLink();
  renderAll();
  loadChart();
})();
