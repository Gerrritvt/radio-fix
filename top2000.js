// Top 2000 (v11): de lijst van NPO Radio 2 met per nummer de geplande uitzendtijd.
//  - In de "Nu"-kaart: plek in de lijst van het nummer dat speelt (ook vóór 25 december).
//    Tussen de nummers door, tijdens de Top 2000: wat er hierna komt.
//  - Kaart "Top 2000": aftellen, wat er straks komt, zoeken ("wanneer komt mijn nummer?"),
//    eigen nummers bewaren (ster) met een seintje ~10 min van tevoren, en weetjes.
// Staat helemaal los van het volume: gaat hier iets mis, dan speelt de radio gewoon door.
// app.js roept find() en render() aan (zie update()).
window.RadioTop2000 = (() => {
  "use strict";

  const cfg = (window.RADIO_CONFIG || {}).top2000;
  const $ = (id) => document.getElementById(id);
  const TZ = "Europe/Amsterdam";
  const CACHE_KEY = "radiofix.top2000";
  const FAV_KEY = "radiofix.top2000.favs";
  const TOLD_KEY = "radiofix.top2000.told";
  // Hoezen staan bijna allemaal op dezelfde plek; zo blijft de bewaarde lijst klein.
  const COVER_PRE = "https://npo-artistdb.b-cdn.net/images/";
  const COVER_POST = "?aspect_ratio=501%3A500&width=500&height=500";

  const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (err) { console.warn(err); } };

  let list = null;      // [{ p, prev, type, artist, title, t, id, cover }], op volgorde van uitzenden (#2000 eerst)
  let index = null;     // titel (genormaliseerd) -> nummers
  let byId = null;
  let start = 0, end = 0;   // begin en eind van de uitzending (ms)
  let facts = [];
  let favs = load(FAV_KEY, []);
  let told = load(TOLD_KEY, []);
  let last = null;      // { e, start, at }: laatst herkend nummer uit de lijst, tijdens de Top 2000
  const memo = new Map();

  // ---------- lijst ophalen ----------
  // Het adres hangt af van het jaar ({jaar}); in januari geldt de lijst van vorig jaar.
  // Alleen in december en de eerste helft van januari: de rest van het jaar is er niets te zien.
  function chartUrl(d) {
    const y = d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
    return cfg.url.replace("{jaar}", y);
  }
  const inSeason = (d) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 15);

  function compact(json) {
    return (json.positions || []).map((x) => {
      const tr = x.track || {}, pos = x.position || {};
      let cover = tr.coverUrl || "";
      if (cover.startsWith(COVER_PRE) && cover.endsWith(COVER_POST)) cover = cover.slice(COVER_PRE.length, -COVER_POST.length);
      const t = Number(x.broadcastUnixTime) || Date.parse(x.broadcastTime) || 0;
      return [pos.current, pos.previous || 0, pos.type || "", tr.artist || "", tr.title || "", Math.round(t / 1000), tr.id || x.id || "", cover];
    }).filter((r) => r[0] > 0 && r[5] > 0 && r[4]);
  }

  function use(rows) {
    list = rows.map(([p, prev, type, artist, title, ts, id, cover]) => ({
      p, prev, type, artist, title, t: ts * 1000, id: id || "p" + p,
      cover: cover && !cover.startsWith("http") ? COVER_PRE + cover + COVER_POST : cover,
    })).sort((a, b) => a.t - b.t || b.p - a.p);
    if (!list.length) { list = null; return; }
    index = new Map();
    byId = new Map();
    for (const e of list) {
      byId.set(e.id, e);
      const k = titleKey(e.title);
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(e);
    }
    // Begin: het hele uur van het eerste nummer. Eind: het hele uur na het laatste.
    start = Math.floor(list[0].t / 3600e3) * 3600e3;
    end = Math.ceil((list[list.length - 1].t + 60e3) / 3600e3) * 3600e3;
    facts = computeFacts();
    memo.clear();
    if (last) { const e = byId.get(last.e.id); last = e ? { ...last, e } : null; }
    sig = "";
  }

  let loading = false, loadedAt = 0, shown = "";
  async function refresh() {
    const d = new Date();
    if (!cfg || !cfg.url || loading || !inSeason(d)) return;
    loading = true;
    const url = chartUrl(d);
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const rows = compact(await res.json());
      if (rows.length < 100) throw new Error("lijst te kort");
      const text = JSON.stringify(rows);
      if (text !== shown) { shown = text; save(CACHE_KEY, { url, rows }); use(rows); }
      loadedAt = Date.now();
    } catch (err) {
      console.warn("Top 2000-lijst niet opgehaald", err);
    } finally {
      loading = false;
    }
  }

  // ---------- nummer herkennen ----------
  // Tracklijst en stream schrijven titels soms anders dan de Top 2000-lijst:
  // "Brothers In Arms" = "Brothers In Arms (Albumversie)", "Rocket man" = "Rocket Man",
  // "Simon & Garfunkel" = "Simon and Garfunkel". De titel moet kloppen, en minstens één
  // naam van de artiest.
  const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const titleKey = (s) => fold(s).replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  const STOP = new Set(["the", "and", "en", "feat", "ft", "featuring", "with", "met", "vs", "x", "de", "het", "van", "der", "den", "of"]);
  const artistWords = (s) => fold(s).replace(/\(.*?\)/g, " ").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
  function sameArtist(a, b) {
    const A = artistWords(a), B = new Set(artistWords(b));
    if (!A.length || !B.size) return titleKey(a) === titleKey(b);
    return A.some((w) => B.has(w));
  }
  function titleVariants(title) {
    const v = [title, title.split(" - ")[0], title.replace(/\s(feat|ft|featuring)\b.*$/i, "")].map(titleKey).filter(Boolean);
    return [...new Set(v)];
  }
  function find(artist, title) {
    if (!index || !title) return null;
    const key = `${artist}|${title}`;
    if (memo.has(key)) return memo.get(key);
    let cands = [];
    for (const k of titleVariants(title)) {
      cands = (index.get(k) || []).filter((e) => sameArtist(e.artist, artist || ""));
      if (cands.length) break;
    }
    // Twee versies in de lijst (bijv. ook "(Live)")? Tijdens de Top 2000: die volgens het schema
    // nu aan de beurt is. Anders: precies dezelfde titel, en dan de hoogste.
    const t = Date.now();
    const exact = (e) => (fold(e.title) === fold(title) ? 0 : 1);
    cands.sort((x, y) => phase(t) === "during" ? Math.abs(x.t - t) - Math.abs(y.t - t) : exact(x) - exact(y) || x.p - y.p);
    const hit = cands[0] || null;
    if (memo.size > 300) memo.clear();
    memo.set(key, hit);
    return hit;
  }

  // ---------- tijd ----------
  function phase(t) {
    if (!list) return "none";
    return t < start ? "before" : t < end ? "during" : "after";
  }
  const fmt = (opts) => new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, ...opts });
  const fHM = fmt({ hour: "2-digit", minute: "2-digit" });
  const fDay = fmt({ weekday: "short", day: "numeric", month: "short" });
  const fLongDay = fmt({ weekday: "long", day: "numeric", month: "long" });
  const fDate = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayNo = (ms) => { const [y, m, d] = fDate.format(ms).split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  function whenText(ms, t, rough = true) {
    const diff = ms - t;
    if (diff > 0 && diff < 60 * 60e3) return `over ${Math.max(1, Math.round(diff / 60e3))} min`;
    const dd = dayNo(ms) - dayNo(t);
    const hm = (rough ? "rond " : "") + fHM.format(ms);
    if (dd === 0) return `vandaag ${hm}`;
    if (dd === 1) return `morgen ${hm}`;
    if (dd === -1) return `gisteren ${hm}`;
    return `${fDay.format(ms)} ${hm}`;
  }
  function countdown(ms) {
    const m = Math.max(1, Math.round(ms / 60e3)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    if (d) return `${d} ${d === 1 ? "dag" : "dagen"}` + (h ? ` en ${h} uur` : "");
    if (h) return `${h} uur` + (mm ? ` en ${mm} min` : "");
    return `${mm} min`;
  }

  // Loopt de uitzending uit op het schema? Gemeten aan het laatst herkende nummer (begintijd uit
  // de tracklijst). Geldt alleen voor de rest van hetzelfde uur: elk uur begint weer op tijd.
  function drift() {
    if (!last || !last.start) return 0;
    const d = last.start - last.e.t;
    return Math.abs(d) < 45 * 60e3 ? d : 0;
  }
  function expected(e) {
    if (last && e.p < last.e.p && Math.floor(e.t / 3600e3) === Math.floor(last.e.t / 3600e3)) return e.t + drift();
    return e.t;
  }
  // Waar is de uitzending? Het nummer dat speelt of net speelde, anders volgens het schema.
  function current(t) {
    if (last && t - last.at < 20 * 60e3) return { e: last.e, sure: true };
    let e = null;
    for (const x of list) { if (x.t <= t) e = x; else break; }
    return { e, sure: false };
  }
  function nextAfter(e, n) {
    const i = e ? list.indexOf(e) + 1 : list.findIndex((x) => x.t > Date.now());
    return i < 0 ? [] : list.slice(i, i + n);
  }
  function played(e, t, cur) {
    const ph = phase(t);
    if (ph === "after") return true;
    if (ph !== "during") return false;
    if (cur && cur.e) return e.p > cur.e.p;
    return expected(e) < t - 10 * 60e3;
  }

  // ---------- weergave ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function chg(e) {
    if (e.type === "new") return `<span class="chg new">Nieuw</span>`;
    if (e.type === "risen" && e.prev) return `<span class="chg up" title="Vorig jaar ${e.prev}">▲ ${e.prev - e.p}</span>`;
    if (e.type === "fallen" && e.prev) return `<span class="chg down" title="Vorig jaar ${e.prev}">▼ ${e.p - e.prev}</span>`;
    if (e.type === "stale") return `<span class="chg same" title="Zelfde plek als vorig jaar">=</span>`;
    return "";
  }
  const isFav = (e) => favs.includes(e.id);
  const star = (e) => `<button class="star${isFav(e) ? " on" : ""}" data-id="${esc(e.id)}" aria-pressed="${isFav(e)}" aria-label="${isFav(e) ? "Niet meer bewaren" : "Bewaren"}: ${esc(e.title)}"><svg class="ic"><use href="#i-star"/></svg></button>`;
  function row(e, sub, cls = "") {
    return `<li class="t2k-row${cls}"><span class="pos">${e.p}</span> ` +
      `<span class="t2k-main"><span class="t2k-title">${esc(e.title)}</span> <span class="t2k-sub">${esc(e.artist)}${sub ? ` · ${sub}` : ""}</span></span> ` +
      `${chg(e)} ${star(e)}</li>`;
  }
  function rowWhen(e, t, cur) {
    const ph = phase(t);
    if (ph === "after") return `gedraaid ${fDay.format(e.t)}`;
    if (cur && cur.sure && cur.e === e && lastHitNow) return "<b>nu op de radio</b>";
    if (played(e, t, cur)) return "geweest";
    // Tijd al voorbij maar nog niet gedraaid: de uitzending loopt uit.
    if (ph === "during" && expected(e) <= t) return "zo meteen";
    return whenText(expected(e), t);
  }

  // "Nu"-kaart: plek in de lijst, of (tussen de nummers, tijdens de Top 2000) wat er hierna komt.
  let lastHitNow = false;
  function renderHero(s, t, cur) {
    const el = $("t2k");
    if (!el) return;
    let html = "";
    if (s.hit) {
      const e = s.hit, ph = phase(t);
      const when = ph === "before" ? ` <span class="when">Te horen ${whenText(e.t, t)}</span>` : "";
      html = `<span class="tag">Top 2000</span> <b>#${e.p}</b> ${chg(e)}${when} ${star(e)}`;
    } else if (s.playing && phase(t) === "during") {
      const nx = nextAfter(cur.e, 1)[0];
      if (nx) html = `<span class="tag">Hierna</span> <b>#${nx.p}</b> <span class="next">${esc(nx.artist)} – ${esc(nx.title)}</span>`;
    }
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
    el.hidden = !html;
  }

  let sig = "";
  function renderCard(t, cur) {
    const card = $("t2kCard");
    if (!card) return;
    const ph = phase(t);
    const show = list && t < end + 14 * 864e5;
    card.hidden = !show;
    if (!show) return;
    // Alleen opnieuw tekenen als er iets verandert (niet elke seconde).
    const s = [Math.floor(t / 30e3), ph, cur.e && cur.e.p, cur.sure, lastHitNow, favs.join(), query, notifyState()].join("|");
    if (s === sig) return;
    sig = s;

    const first = list[0], one = list[list.length - 1];
    $("t2kDates").textContent = `${fDay.format(start).replace(/^\S+\s/, "")} t/m ${fDay.format(one.t).replace(/^\S+\s/, "")}`;
    let status, nextTitle = "", next = [];
    if (ph === "before") {
      status = `Begint ${fLongDay.format(start)} om ${fHM.format(start)}: nog <b>${countdown(start - t)}</b>.`;
      nextTitle = "Als eerste";
      next = list.slice(0, 3);
    } else if (ph === "during") {
      const e = cur.e;
      if (!e) status = "Net begonnen.";
      else if (cur.sure) status = `${lastHitNow ? "Nu" : "Net geweest"}: <b>#${e.p}</b> ${esc(e.artist)} – ${esc(e.title)}. Nog ${e.p - 1} te gaan.`;
      else status = `Volgens het schema rond <b>#${e.p}</b>. Nog ${e.p - 1} te gaan.`;
      const d = drift();
      if (cur.sure && Math.abs(d) >= 2 * 60e3) status += ` Loopt ${Math.round(Math.abs(d) / 60e3)} min ${d > 0 ? "achter" : "voor"} op het schema.`;
      nextTitle = "Straks";
      next = nextAfter(e, 3);
    } else {
      status = `Afgelopen. Op 1: <b>${esc(one.artist)} – ${esc(one.title)}</b>.`;
    }
    $("t2kStatus").innerHTML = status;
    $("t2kNextBox").hidden = !next.length;
    $("t2kNextTitle").textContent = nextTitle;
    $("t2kNext").innerHTML = next.map((e) => row(e, rowWhen(e, t, cur))).join("");

    // Jouw nummers, in volgorde van uitzenden.
    const mine = favs.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.t - b.t);
    $("t2kFavBox").hidden = !mine.length;
    $("t2kFavs").innerHTML = mine.map((e) => {
      const soon = ph === "during" && !played(e, t, cur) && expected(e) - t < 30 * 60e3;
      return row(e, rowWhen(e, t, cur), soon ? " soon" : played(e, t, cur) ? " done" : "");
    }).join("");
    const ns = notifyState();
    $("t2kNotify").hidden = !(mine.length && ns === "default" && ph !== "after");
    $("t2kNotifyInfo").textContent = !mine.length || ph === "after" ? ""
      : ns === "granted" ? "Je krijgt ~10 min van tevoren een seintje, als Radio Fix open staat."
      : ns === "denied" ? "Meldingen staan uit voor deze site (in Chrome: icoon links van het adres, Meldingen)."
      : "";
    $("t2kHint").hidden = !!mine.length;

    renderResults(t, cur);
    $("t2kFacts").innerHTML = facts.map((f) => `<li>${f}</li>`).join("");
  }

  // ---------- zoeken ----------
  let query = "";
  function renderResults(t, cur) {
    const out = $("t2kResults");
    const q = fold(query).trim();
    if (q.length < 2) { out.innerHTML = ""; return; }
    const words = q.split(/\s+/);
    const hits = list.filter((e) => { const h = fold(`${e.artist} ${e.title} ${e.p}`); return words.every((w) => h.includes(w)); })
      .sort((a, b) => a.p - b.p);
    out.innerHTML = hits.length
      ? hits.slice(0, 12).map((e) => row(e, rowWhen(e, t, cur))).join("") + (hits.length > 12 ? `<li class="more">en nog ${hits.length - 12}: typ meer van de titel</li>` : "")
      : `<li class="more">Niet gevonden in de Top 2000</li>`;
  }

  // ---------- bewaren en seintje ----------
  function toggleFav(id) {
    favs = favs.includes(id) ? favs.filter((x) => x !== id) : favs.concat(id);
    save(FAV_KEY, favs);
    sig = "";
    tick();
  }
  const notifyState = () => !("Notification" in window) ? "unsupported" : Notification.permission;
  async function askNotify() {
    try { await Notification.requestPermission(); } catch {}
    sig = "";
    tick();
  }
  // Seintje via de service worker (op Android kan het niet anders). true als het gelukt is.
  async function notify(e, ms) {
    if (notifyState() !== "granted") return false;
    const title = `Zo meteen: ${e.title}`;
    const body = `#${e.p} ${e.artist} · ${ms > 90e3 ? `over ongeveer ${Math.round(ms / 60e3)} min` : "nu bijna"}`;
    const opts = { body, tag: "t2k-" + e.id, icon: "icons/icon-192.png", badge: "icons/icon-192.png" };
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg && reg.active) { await reg.showNotification(title, opts); return true; }
    } catch (err) { console.warn("Seintje mislukt", err); }
    try { new Notification(title, opts); return true; } catch { return false; }
  }
  // Elke 15 s: komt een bewaard nummer binnen 10 min? Eén seintje per nummer per editie; lukt het
  // niet (nog geen toestemming), dan de volgende keer opnieuw proberen.
  let remindAt = 0;
  const busy = new Set();
  function remind(t, cur) {
    if (t - remindAt < 15e3 || phase(t) !== "during" || !favs.length) return;
    remindAt = t;
    for (const id of favs) {
      const e = byId.get(id), key = `${id}@${e && e.t}`;
      if (!e || told.includes(key) || busy.has(key) || played(e, t, cur)) continue;
      const ms = expected(e) - t;
      if (ms > 10 * 60e3 || ms < -3 * 60e3) continue;
      busy.add(key);
      notify(e, ms).then((ok) => {
        busy.delete(key);
        if (ok) { told = told.concat(key).slice(-200); save(TOLD_KEY, told); }
      });
    }
  }

  // ---------- weetjes ----------
  function computeFacts() {
    const byP = [...list].sort((a, b) => a.p - b.p);
    const name = (e) => `${esc(e.artist)} – ${esc(e.title)}`;
    const f = [];
    const one = byP[0];
    if (one && one.p === 1) f.push(`Op 1: <b>${name(one)}</b>${one.prev === 1 ? ", net als vorig jaar" : one.prev ? ` (vorig jaar #${one.prev})` : ", nieuw binnen"}.`);
    const nw = byP.filter((e) => e.type === "new");
    if (nw.length) f.push(`<b>${nw.length}</b> nieuwe nummers. De hoogste: #${nw[0].p} ${name(nw[0])}.`);
    const rise = byP.filter((e) => e.type === "risen" && e.prev).sort((a, b) => (b.prev - b.p) - (a.prev - a.p))[0];
    if (rise) f.push(`Grootste stijger: ${name(rise)}, van #${rise.prev} naar #${rise.p}.`);
    const fall = byP.filter((e) => e.type === "fallen" && e.prev).sort((a, b) => (b.p - b.prev) - (a.p - a.prev))[0];
    if (fall) f.push(`Grootste daler: ${name(fall)}, van #${fall.prev} naar #${fall.p}.`);
    const count = new Map();
    for (const e of list) count.set(e.artist, (count.get(e.artist) || 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) f.push(`Meeste nummers: ${top.map(([a, n]) => `${esc(a)} (${n})`).join(", ")}.`);
    const same = list.filter((e) => e.type === "stale").length;
    if (same) f.push(`<b>${same}</b> nummers staan op precies dezelfde plek als vorig jaar.`);
    return f;
  }

  // ---------- aansturen vanuit app.js ----------
  let state = { playing: false, hit: null, start: 0 };
  // s = { playing, hit (uit find(), alleen als er nu een nummer speelt), start (begin volgens de tracklijst) }
  function render(s) {
    state = s;
    tick();
  }
  function tick() {
    if (!list) { const c = $("t2kCard"); if (c) c.hidden = true; const h = $("t2k"); if (h) h.hidden = true; return; }
    const t = Date.now(), s = state;
    lastHitNow = !!s.hit && phase(t) === "during";
    if (lastHitNow) {
      if (!last || last.e !== s.hit) last = { e: s.hit, start: 0, at: t };
      last.at = t;
      if (s.start) last.start = s.start;
    }
    const cur = phase(t) === "during" ? current(t) : { e: null, sure: false };
    renderHero(s, t, cur);
    renderCard(t, cur);
    remind(t, cur);
  }

  // Knoppen (één keer koppelen; de lijsten worden steeds opnieuw getekend).
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("button.star[data-id]");
    if (b) { ev.preventDefault(); toggleFav(b.dataset.id); }
  });
  const q = $("t2kQuery");
  if (q) q.addEventListener("input", () => { query = q.value; sig = ""; tick(); });
  const n = $("t2kNotify");
  if (n) n.addEventListener("click", askNotify);

  // Eerst de bewaarde lijst (meteen zichtbaar), dan een verse ophalen. Tijdens de uitzending elk
  // half uur opnieuw (misschien schuift NPO de tijden bij), anders elke 6 uur.
  if (cfg) {
    const c = load(CACHE_KEY, null);
    if (c && Array.isArray(c.rows) && c.url === chartUrl(new Date())) { shown = JSON.stringify(c.rows); use(c.rows); }
    refresh();
    setInterval(() => {
      const t = Date.now();
      if (t - loadedAt > (phase(t) === "during" ? 30 : 360) * 60e3) refresh();
    }, 60e3);
  }

  return { find, render, label: (e) => `Top 2000 · #${e.p}` };
})();
