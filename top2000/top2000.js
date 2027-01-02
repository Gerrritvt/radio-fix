// Top 2000: info over het nummer dat nu speelt (ook als je nog niet op afspelen tikte), en de favorieten van de groep (v15).
// Staat helemaal los van het geluid: dit bestand luistert alleen naar het bericht "radiofix:now"
// uit app.js en stuurt niets terug, behalve het uitzendschema (window.RadioSchema, een vangnet). Gaat hier iets mis, dan
// speelt de radio gewoon door.
// De lijsten staan in config.js in deze map (people). Iedereen ziet hetzelfde scherm: er is geen keuze "wie ben
// jij" en geen lijst per telefoon.
(() => {
  "use strict";
  const cfg = window.TOP2000_CONFIG;
  if (!cfg) return;
  const $ = (id) => document.getElementById(id);

  // Wat de Top 2000 aan de pagina toevoegt (v24: staat niet meer in index.html).
  document.querySelector(".hero-main").insertAdjacentHTML("afterbegin", '<img id="cover" class="cover" alt="" referrerpolicy="no-referrer" hidden>');
  document.querySelector(".hero-main").insertAdjacentHTML("afterend", '<div id="t2k" class="t2k" hidden></div>');
  $("saved").insertAdjacentHTML("beforebegin", `
    <details class="card fold" id="about" hidden>
      <summary><span class="about-title">Over <span id="aboutName">dit nummer</span></span></summary>
      <div id="aboutBody" class="about-body"></div>
    </details>`);
  $("past").insertAdjacentHTML("afterend", `
    <section class="card mine" id="mine" data-only="radio2">
      <h2>Onze Top 2000</h2>
      <div id="nextUp" class="next"></div>
      <div id="peopleNext" class="people" hidden></div>
      <details class="sub" id="groupFold" hidden>
        <summary><span>Alle favorieten</span><small id="groupCount"></small></summary>
        <div id="groupList"></div>
      </details>
    </section>`);
  // "Vorige nummers" neemt dit bestand over van ../nummers.js: hier met verhaal, grafiek en posities.
  const hearts = window.RadioNummers;
  if (hearts) hearts.pastElsewhere = true;
  const SITE = "https://www.nporadio2.nl";
  const LS_CHART = "radiofix.top2000", LS_HIST = "radiofix.top2000.jaren";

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

  // ---------- de groep ----------
  const people = (cfg.people || []).map((p) => ({ name: p.name, pos: [...p.pos].sort((a, b) => b - a), missed: p.missed || [],
    photo: p.photo && `${p.photo}?v=${window.RADIO_CONFIG.assetVersion}`, colors: p.colors || ["#ffd34d", "#ff5a36"] }));
  const everyone = [...new Set(people.flatMap((p) => p.pos))].sort((a, b) => b - a);
  const fansOf = (s) => (s ? people.filter((p) => p.pos.includes(s.pos)).map((p) => p.name) : []);
  const facesOf = (s) => (s ? people.filter((p) => p.photo && p.pos.includes(s.pos)) : []);
  const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} en ${list[list.length - 1]}` : list[0] || "");
  const songsAt = (pos) => pos.map((p) => byPos.get(p)).filter(Boolean);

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
    // Uitzendschema voor het vangnet in app.js (npoMissing): dat kan het geluid alleen aanzetten, nooit zachter.
    window.RadioSchema = songs.filter((s) => s.time).map((s) => ({ time: s.time, nr: s.pos, title: s.title, artist: s.artist })).sort((a, b) => a.time - b.time);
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
  let now = { playing: false, kind: "" }, current = null, shownKey = "", coverKey = "", shownPos = 0;
  function findSong(d, t = Date.now()) {
    const hit = byKey.get(keyOf(d.artist, d.title));
    if (hit) return hit;
    // Schrijfwijze verschilt soms ("I Would Die 4 U"): tijdens de uitzending telt het nummer in de titel.
    return d.nr && t > cfg.from && t < cfg.to ? byPos.get(d.nr) || null : null;
  }
  // Op een andere zender dan Radio 2 (v22) blijft de info over een nummer uit de lijst gewoon staan, maar zegt het niets
  // over hoe ver de uitzending van de Top 2000 is.
  const onRadio2 = () => now.station !== "arrow";
  function renderNow() {
    const real = now.kind === "music" ? findSong(now) : null, fans = fansOf(real);
    const key = demo ? "voorbeeld" : real ? real.key : "", cover = real ? real.key : "";
    shownPos = real ? real.pos : 0;
    if (real && onRadio2() && !now.guess && Date.now() > cfg.from && Date.now() < cfg.to) reached = Math.min(reached, real.pos);
    if (key !== shownKey) {
      shownKey = key;
      $("hero").classList.toggle("fav", fans.length > 0);
      $("t2k").hidden = !key;
      $("t2k").classList.remove("has-pics");
      // Een voorbeeld (?feest=...) gaat over een ander nummer dan er speelt: daar hoort geen favoriet of positie bij.
      $("t2k").replaceChildren(demo ? el("div", "t2k-tags", el("span", "fav-badge", "Voorbeeld van het feestje"))
        : real ? el("div", "t2k-tags", fans.length > 0 && el("span", "fav-badge", `★ Favoriet van ${names(fans)}`), el("span", "nr", onRadio2() ? `Nr. ${real.pos}` : `Top 2000: nr. ${real.pos}`), trend(real), real.year && el("span", "yr", String(real.year))) : "");
    }
    if (cover !== coverKey) {
      coverKey = cover;
      const img = $("cover");
      img.hidden = true;
      if (real && /^https:\/\//.test(real.cover)) img.src = real.cover.replace("width=500&height=500", "width=200&height=200");
    }
    renderParty(demo || real);
    // Tijdens de praatjes blijft de info over het laatste nummer staan.
    if (real && real !== current) {
      current = real;
      $("about").hidden = false;
      $("aboutName").textContent = real.title;
      if ($("about").open) fillAbout($("aboutBody"), real);
      else delete $("aboutBody").dataset.key;
    }
  }
  // Feestje (v18): begint er een favoriet van iemand met een foto, dan komt die groot in beeld en daarna klein in de
  // kaart, tot het nummer voorbij is. Eén keer per nummer, op het moment dat je het echt hoort beginnen (de kaart weet
  // het ~20 s eerder), en pas als de pagina in beeld is. Zonder feest.js gebeurt er gewoon niets.
  let partyKey = "", partyDone = false;
  function renderParty(song) {
    const feest = window.RadioFeest;
    if (!feest) return;
    const key = song ? song.key : "";
    if (key !== partyKey) { partyKey = key; partyDone = false; feest.stop(); }
    const who = facesOf(song);
    if (partyDone || !who.length || document.visibilityState !== "visible" || (!demo && (now.inMs > 0 || now.guess))) return;   // geschat nummer: geen feestje
    partyDone = true;
    const mini = el("div", "fav-pics", ...who.map(feest.face));
    $("t2k").classList.add("has-pics");
    $("t2k").prepend(mini);
    feest.show({ people: who, names: fansOf(song).join(" & "), example: !!demo, title: song.title, artist: song.artist, pos: song.pos, mini });
  }
  // Uitproberen zonder te wachten op een favoriet: ?feest=jur of ?feest=golan,ronald achter de link. Werkt één keer: daarna
  // gaat het uit de link, anders kwam het voorbeeld terug bij elke keer vernieuwen (ook als de app zichzelf bijwerkt).
  let demo = null;
  let demoFor = (new URLSearchParams(location.search).get("feest") || "").toLowerCase().split(",").filter(Boolean);
  if (demoFor.length) {
    const link = new URL(location.href);
    link.searchParams.delete("feest");
    history.replaceState(history.state, "", link);
  }
  function startDemo() {
    if (!demoFor.length || !songs.length) return;
    const has = (s) => { const f = facesOf(s).map((p) => p.name.toLowerCase()); return f.length === demoFor.length && demoFor.every((n) => f.includes(n)); };
    demo = songsAt(everyone).find(has) || null;
    demoFor = [];
    if (demo) setTimeout(() => { demo = null; renderAll(); }, 20000);
  }

  $("cover").addEventListener("load", () => { $("cover").hidden = !coverKey; });
  $("cover").addEventListener("error", () => { $("cover").hidden = true; });
  $("about").addEventListener("toggle", () => { if ($("about").open && current) fillAbout($("aboutBody"), current); });

  // ---------- vorige nummers (v20) ----------
  // Wat er vóór het nummer van nu op de radio was, nieuwste bovenaan. Dit klopt ook als je de app net opent: NPO geeft
  // de laatste 50 nummers. Wat NPO oversloeg (een storing, of twee keer hetzelfde nummer gemeld) komt uit het
  // schema van de Top 2000, met "rond" voor de tijd.
  const PAST_FIRST = 5, PAST_MORE = 10;
  let pastMax = PAST_FIRST, pastKey = "", pastRows = new Map();
  function pastSongs() {
    const entry = (t) => {
      const song = findSong(t, t.start);
      return { song, id: song ? song.key : keyOf(t.artist, t.title), title: t.title, artist: t.artist, time: t.start };
    };
    const known = (now.played || []).filter((t) => t.start <= now.heardAt).map(entry);
    const live = now.kind === "music" ? entry({ artist: now.artist, title: now.title, nr: now.nr, start: Date.now() }) : null;
    // Bovenaan het nummer van nu (dat gaat er aan het eind weer af). Twee keer achter
    // elkaar hetzelfde nummer gemeld: één rij, met het vroegste begin.
    const list = live ? [live] : [];
    for (const e of known.slice(live ? Math.max(0, known.findIndex((x) => x.id === live.id)) : 0)) {
      const last = list[list.length - 1];
      if (last && last.id === e.id) last.time = e.time;
      else list.push(e);
    }
    const out = [];
    list.forEach((e, i) => {
      const newer = list[i - 1];
      if (onRadio2() && newer && newer.song && e.song) {
        for (let p = newer.song.pos + 1; p < e.song.pos; p++) {
          const s = byPos.get(p);        // geplande tijden kloppen op ~2,5 min na
          if (!s || s.time < e.time - 180e3 || s.time > newer.time + 180e3) continue;
          out.push({ song: s, id: s.key, time: Math.min(newer.time, Math.max(e.time, s.time)), about: true });
        }
      }
      if (e !== live) out.push(e);
    });
    return out;
  }
  function renderPast() {
    const box = $("past"), list = now.played || [];
    box.hidden = !list.length;
    if (!box.open || !list.length) return;
    const key = [chartAt, list[0].start, list.length, list.filter((t) => t.start <= now.heardAt).length, now.kind === "music" && keyOf(now.artist, now.title), pastMax].join("|");
    if (key === pastKey) return;
    pastKey = key;
    const all = pastSongs(), rows = new Map();
    for (const e of all) {
      const id = `${e.id}|${e.time}`, fans = fansOf(e.song);
      const time = (e.about ? "rond " : "") + fmtTime.format(e.time), by = fans.length > 0 && `★ Favoriet van ${names(fans)}`;
      const heart = () => hearts && hearts.heart(e.song || e);
      rows.set(id, pastRows.get(id) || (e.song ? songRow(e.song, "", time, by, heart())
        : el("div", "row plain", el("span", "row-text", el("b", "", e.title), el("small", "", e.artist)), el("span", "row-side", time), heart())));
    }
    pastRows = rows;
    // Een rij die je opengeklapt hebt verdwijnt niet als er een nummer bij komt.
    const nodes = [...rows.values()];
    let n = pastMax;
    nodes.forEach((d, i) => { if (d.open) n = Math.max(n, i + 1); });
    // Alleen toevoegen en weghalen wat verandert: een open grafiek blijft staan zoals hij stond.
    const target = $("pastList"), show = nodes.slice(0, n);
    for (const d of [...target.children]) if (!show.includes(d)) d.remove();
    show.forEach((d, i) => { if (target.children[i] !== d) target.insertBefore(d, target.children[i] || null); });
    $("pastMore").hidden = nodes.length <= n;
    if (hearts) hearts.paintAll();
  }
  $("past").addEventListener("toggle", () => { pastMax = PAST_FIRST; renderPast(); });
  $("pastMore").addEventListener("click", () => { pastMax = $("pastList").children.length + PAST_MORE; renderPast(); });

  // ---------- favorieten van de groep ----------
  // Geweest: de uitzending is voorbij dit nummer (volgens wat er deze sessie voorbijkwam), of de
  // geplande tijd is ruim voorbij. Geplande tijden kloppen op ~2 min na (gemeten 25-12).
  let reached = Infinity;   // laagste positie die deze sessie voorbijkwam
  const isDone = (s) => s.pos > reached || (s.pos === reached && shownPos !== s.pos) || s.time + cfg.doneAfterMin * 60e3 < Date.now();
  // Eén nummer als rij: klapt open voor het verhaal en de grafiek. by: regel onder de artiest. heart: knop om te bewaren.
  function songRow(s, state, side, by, heart) {
    const body = el("div", "about-body");
    const d = el("details", "row" + (state ? " is-" + state : ""),
      el("summary", "", el("span", "row-nr", String(s.pos)),
        el("span", "row-text", el("b", "", s.title), el("small", "", s.artist), by && el("small", "row-who", by)),
        el("span", "row-side", el("span", "", side), trend(s)), heart), body);
    d.dataset.pos = s.pos;
    d.addEventListener("toggle", () => { if (d.open) fillAbout(body, s); });
    return d;
  }
  // Rijen per dag. who(s): namen onder de artiest.
  function fillList(box, list, playing, who) {
    const open = new Set([...box.querySelectorAll("details[open]")].map((d) => +d.dataset.pos));
    const nodes = [];
    let day = "";
    for (const s of list) {
      if (dayWord(s.time) !== day) { day = dayWord(s.time); nodes.push(el("h3", "", day)); }
      const st = s === playing ? "nu" : isDone(s) ? "geweest" : "";
      const d = songRow(s, st, st === "geweest" ? "✓ geweest" : st || fmtTime.format(s.time), who(s));
      if (open.has(s.pos)) d.open = true;
      nodes.push(d);
    }
    box.replaceChildren(...nodes);
  }

  let listKey = "";
  function renderGroup() {
    const all = songsAt(everyone);
    $("groupFold").hidden = $("peopleNext").hidden = !all.length;
    if (!all.length) { $("nextUp").replaceChildren(el("p", "muted", "De Top 2000 wordt opgehaald…")); return; }
    const playing = now.kind === "music" && !now.guess && fansOf(current).length ? current : null;
    const next = all.find((s) => s !== playing && !isDone(s));
    const up = [];
    if (playing) up.push(el("p", "next-now", `★ ${now.playing ? "Je hoort nu" : "Nu op de radio:"} een favoriet van ${names(fansOf(playing))}`));
    if (next) {
      const ms = next.time - Date.now();
      up.push(el("p", "next-label", `Volgende favoriet, van ${names(fansOf(next))}`), el("p", "next-title", next.title), el("p", "next-artist", `${next.artist} · nr. ${next.pos}`),
        el("p", "next-time", el("b", "", ms > 0 ? `Over ${until(ms)}` : "Kan elk moment komen"), ` · ${dayWord(next.time).toLowerCase()} rond ${fmtTime.format(next.time)}`));
    } else if (!playing) up.push(el("p", "next-title", "Alle favorieten zijn geweest"));
    $("nextUp").replaceChildren(...up);

    // Per persoon het eerstvolgende nummer.
    $("peopleNext").replaceChildren(el("p", "next-label", "Per persoon"), ...people.map((p) => {
      const on = playing && p.pos.includes(playing.pos);
      const s = on ? playing : songsAt(p.pos).find((x) => !isDone(x));
      const ms = s ? s.time - Date.now() : 0;
      return el("div", "person" + (on ? " is-nu" : ""), el("b", "person-name", p.name),
        el("span", "person-song", s ? s.title : "Alle nummers zijn geweest", s && el("small", "", `${s.artist} · nr. ${s.pos}`)),
        s && el("span", "person-time", on ? "nu" : ms > 0 ? `over ${until(ms)}` : "zo meteen"));
    }));

    const count = (list) => `${list.filter(isDone).length} van ${list.length} geweest`;
    const key = [chartAt, count(all), playing && playing.pos, dayKey(Date.now())].join("|");
    if (key === listKey) return;   // niet elke seconde opnieuw opbouwen (opengeklapte rijen blijven open)
    listKey = key;
    $("groupCount").textContent = count(all);
    fillList($("groupList"), all, playing, (s) => names(fansOf(s)));
    for (const p of people) {
      const list = songsAt(p.pos);
      p.fold.hidden = !list.length;
      if (!list.length) continue;
      p.count.textContent = count(list);
      renderStats(p, list);
      fillList(p.list, list, playing, (s) => { const more = fansOf(s).filter((n) => n !== p.name); return more.length > 0 && `Ook van ${names(more)}`; });
    }
  }

  // Voor iedereen dezelfde uitklapper: statistieken en daaronder de lijst.
  for (const p of people) {
    p.count = el("small"); p.stats = el("div"); p.list = el("div");
    p.fold = el("details", "sub", el("summary", "", el("span", "", p.name), p.count), p.stats, el("h3", "part", "Nummers"), p.list);
    p.fold.dataset.name = p.name;
    p.fold.hidden = true;
    p.fold.addEventListener("toggle", () => loadYears(p));
    $("mine").append(p.fold);
  }

  function renderStats(p, list) {
    const up = list.filter((s) => s.prev > s.pos), down = list.filter((s) => s.prev && s.prev < s.pos), fresh = list.filter((s) => !s.prev);
    const same = list.length - up.length - down.length - fresh.length;
    const box = [];
    const tile = (big, label, sub) => el("div", "tile", el("b", "", big), el("span", "", label), sub && el("small", "", sub));
    const top = list.reduce((a, b) => (b.pos < a.pos ? b : a));
    const total = list.length + p.missed.length;
    const tiles = [tile(`${list.length} van ${total}`, "haalden de lijst", `${list.filter((s) => s.pos <= 100).length} in de top 100`),
      tile(`Nr. ${top.pos}`, "hoogste", top.title)];
    if (up.length) { const s = up.reduce((a, b) => (b.prev - b.pos > a.prev - a.pos ? b : a)); tiles.push(tile(`▲ ${s.prev - s.pos}`, "grootste stijger", s.title)); }
    if (down.length) { const s = down.reduce((a, b) => (b.pos - b.prev > a.pos - a.prev ? b : a)); tiles.push(tile(`▼ ${s.pos - s.prev}`, "grootste daler", s.title)); }
    box.push(el("div", "tiles", ...tiles));
    box.push(el("p", "stat-line", [`${up.length} gestegen`, `${down.length} gedaald`, same && `${same} gelijk`, fresh.length && `${fresh.length} nieuw`].filter(Boolean).join(" · ")));

    const byArtist = new Map();
    for (const s of list) byArtist.set(s.artist, (byArtist.get(s.artist) || 0) + 1);
    const most = [...byArtist].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
    if (most.length) box.push(el("h3", "", "Vaker in de lijst"), el("p", "stat-line", most.map(([a, n]) => `${a} (${n}×)`).join(" · ")));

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
    if (p.missed.length) box.push(el("h3", "", "Haalden het niet"), el("ul", "missed", ...p.missed.map((m) => el("li", "", m.title, el("small", "", " " + m.artist)))));
    p.stats.replaceChildren(...box);
  }
  // Ontbrekende jaren ophalen als je iemand openklapt, één voor één.
  async function loadYears(p) {
    if (!p.fold.open || p.busy) return;
    p.busy = true;
    const list = songsAt(p.pos);
    let got = 0;
    for (const s of list) if (!s.year && !hist[s.key]) { try { await history_(s); got++; } catch { /* overslaan */ } }
    p.busy = false;
    if (got) renderStats(p, list);
  }

  // ---------- aan de slag ----------
  function renderAll() { startDemo(); renderNow(); renderPast(); renderGroup(); }
  window.addEventListener("radiofix:now", (e) => {
    if (now.station && e.detail.station !== now.station) { current = null; shownKey = pastKey = null; $("about").hidden = true; }   // andere zender
    now = e.detail;
    renderAll();
    loadChart();
  });

  const saved = read(LS_CHART);
  if (hearts) now = hearts.now;        // app.js was al bezig toen dit bestand binnenkwam
  if (saved && saved.edition === cfg.edition && Array.isArray(saved.rows)) { setChart(saved.rows); chartAt = saved.at; }
  renderAll();
  loadChart();
})();
