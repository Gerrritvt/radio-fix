(() => {
  "use strict";

  const cfg = window.RADIO_CONFIG;
  const $ = (id) => document.getElementById(id);
  let currentAudio = $("audio");

  // ---------- instellingen ----------
  const SETTINGS_KEY = "radiofix.settings";
  const settings = Object.assign(
    { duckNews: true, duckLevel: 0.1, leveler: true, muteMin: 3, autoAd: true },
    JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
  );
  const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

  $("duckNews").checked = settings.duckNews;
  $("duckLevel").value = String(settings.duckLevel);
  $("leveler").checked = settings.leveler;
  $("autoAd").checked = settings.autoAd;

  for (const id of ["duckNews", "leveler", "autoAd"]) {
    $(id).addEventListener("change", (e) => {
      settings[id] = e.target.checked;
      saveSettings();
      if (id === "leveler") applyLeveler();
      if (id === "autoAd" && !settings.autoAd) autoAdUntil = 0;
      update();
    });
  }
  $("muteMin").value = String(settings.muteMin);
  $("muteMin").addEventListener("change", (e) => {
    settings.muteMin = Number(e.target.value);
    saveSettings();
    update();
  });
  $("duckLevel").addEventListener("change", (e) => {
    settings.duckLevel = Number(e.target.value);
    saveSettings();
    update();
  });

  // ---------- toestand ----------
  // kind: "music" | "dj" | "news" | "ad" | "unknown"
  let now = { kind: "unknown", title: "", artist: "" };
  let overrideUntil = 0;
  let playing = false;

  // ---------- audio-keten (volume gelijk trekken) ----------
  let ctx = null, source = null, compressor = null, makeup = null, master = null;
  let webAudioOk = false;

  function setupWebAudio() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      source = ctx.createMediaElementSource(currentAudio);
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.3;
      makeup = ctx.createGain();
      makeup.gain.value = 1.4;
      master = ctx.createGain();
      master.connect(ctx.destination);
      webAudioOk = true;
      applyLeveler();
      setupDetector();
    } catch (err) {
      console.warn("Web Audio niet beschikbaar, val terug op gewoon afspelen", err);
      webAudioOk = false;
    }
  }

  function applyLeveler() {
    if (!webAudioOk) return;
    source.disconnect();
    compressor.disconnect();
    makeup.disconnect();
    if (settings.leveler) {
      source.connect(compressor).connect(makeup).connect(master);
    } else {
      source.connect(master);
    }
    if (detector) source.connect(detector);
  }

  // ---------- automatisch reclame herkennen ----------
  // Een AudioWorklet (detector-worklet.js) luistert mee, vóór de volumeknop, dus ook als
  // het geluid zacht staat, en vergelijkt het geluid met vingerafdrukken (jingles.js):
  //  - STER-tussengeluid (tussen twee reclames)  -> stil, en dat blijft zo zolang ze komen
  //  - STER-eindjingle                           -> weer aan
  //  - een eerder geleerde reclame               -> stil (een blok begint zonder jingle)
  // Het geluid gaat weer aan bij: de eindjingle, een nieuw nummer, cfg.ads.quietAfterSec
  // zonder nieuw reclamesignaal, of na in totaal cfg.ads.maxSec.
  let detector = null;
  let detectorState = "uit";          // "uit" | "laden" | "actief" | "niet beschikbaar"
  let autoAdSince = 0;
  let autoAdUntil = 0;
  let autoAdTrack = null;             // nummer dat speelde toen de reclame begon
  const builtin = (window.RADIO_JINGLES && window.RADIO_JINGLES.templates) || [];
  const LEARNED_KEY = "radiofix.learnedAds";
  const MAX_LEARNED = 80;
  let learned = loadLearned();        // [{ id, q (ingepakte frames), n (keer herkend), last }]
  const logLines = [];

  function log(text) {
    const t = new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    logLines.unshift(`${t}  ${text}`);
    logLines.length = Math.min(logLines.length, 60);
    $("log").textContent = logLines.join("\n");
  }

  // Geleerde reclames compact bewaren: 1 byte per getal (stapjes van 1/16).
  function packFrames(frames) {
    const q = new Int8Array(frames.length);
    for (let i = 0; i < frames.length; i++) q[i] = Math.max(-128, Math.min(127, Math.round(frames[i] * 16)));
    return btoa(String.fromCharCode.apply(null, new Uint8Array(q.buffer)));
  }
  function unpackFrames(str) {
    const bin = atob(str), out = new Array(bin.length);
    for (let i = 0; i < bin.length; i++) { const v = bin.charCodeAt(i); out[i] = (v > 127 ? v - 256 : v) / 16; }
    return out;
  }
  function loadLearned() {
    try { const v = JSON.parse(localStorage.getItem(LEARNED_KEY) || "[]"); return Array.isArray(v) ? v : []; }
    catch { return []; }
  }
  function saveLearned() {
    try { localStorage.setItem(LEARNED_KEY, JSON.stringify(learned)); } catch (err) { console.warn(err); }
  }
  function learnedTemplate(l) {
    return { id: l.id, role: "learned", threshold: cfg.ads.learnThreshold, frames: unpackFrames(l.q) };
  }
  function addLearned(tpl) {
    learned.push({ id: tpl.id, q: packFrames(tpl.frames), n: 0, last: Date.now() });
    if (learned.length > MAX_LEARNED) {
      // Langst niet meer gehoorde reclame vergeten.
      learned.sort((x, y) => y.last - x.last);
      for (const old of learned.splice(MAX_LEARNED)) detector && detector.port.postMessage({ type: "remove", id: old.id });
    }
    saveLearned();
    log(`Reclame geleerd (nu ${learned.length})`);
  }
  function forgetLearned() {
    learned = [];
    saveLearned();
    if (detector) detector.port.postMessage({ type: "forget" });
    log("Geleerde reclames vergeten");
    update();
  }
  $("forget").addEventListener("click", () => {
    if (confirm("Alle geleerde reclames vergeten?")) forgetLearned();
  });

  async function setupDetector() {
    if (detector || !builtin.length) return;
    if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") {
      detectorState = "niet beschikbaar";
      return;
    }
    detectorState = "laden";
    try {
      const v = cfg.assetVersion;
      await ctx.audioWorklet.addModule(`detector-core.js?v=${v}`);
      await ctx.audioWorklet.addModule(`detector-worklet.js?v=${v}`);
      const templates = builtin.map(({ id, role, threshold, frames }) => ({ id, role, threshold, frames }))
        .concat(learned.map(learnedTemplate));
      const node = new AudioWorkletNode(ctx, "jingle-detector", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        processorOptions: { templates, learnThreshold: cfg.ads.learnThreshold },
      });
      node.port.onmessage = (e) => onDetector(e.data);
      // Stille uitgang naar de luidspreker, zodat de browser de node blijft draaien.
      const sink = ctx.createGain();
      sink.gain.value = 0;
      node.connect(sink).connect(ctx.destination);
      detector = node;
      source.connect(detector);
      detectorState = "actief";
      log(`Reclameherkenning gestart (${learned.length} reclames geleerd)`);
    } catch (err) {
      console.warn("Reclameherkenning kon niet starten", err);
      detectorState = "niet beschikbaar";
      log("Reclameherkenning kon niet starten");
    }
    update();
  }

  let lastPeaks = {};
  function onDetector(msg) {
    if (msg.type === "stats") { lastPeaks = msg.peak || {}; return; }
    if (msg.type === "learned") { addLearned(msg.template); update(); return; }
    if (msg.type !== "hit") return;
    let label = msg.id;
    if (msg.role === "learned") {
      label = "Bekende reclame";
      const l = learned.find((x) => x.id === msg.id);
      if (l) { l.n++; l.last = Date.now(); saveLearned(); }
    } else {
      const j = builtin.find((x) => x.id === msg.id);
      if (j) label = j.label;
    }
    const pct = ` (${Math.round(msg.score * 100)}%)`;
    if (!settings.autoAd || !playing) { log(`${label}${pct}`); return; }
    const t = Date.now();
    if (msg.role === "end") {
      log(`${label}${pct}` + (t < autoAdUntil ? ": weer aan" : ""));
      autoAdUntil = 0;
    } else {
      // Een geleerde reclame tijdens een nummer: niets doen (misschien gebruikt een reclame dat nummer).
      if (msg.role === "learned" && now.kind === "music") { log(`${label} tijdens nummer: genegeerd${pct}`); return; }
      if (t >= autoAdUntil) {
        autoAdSince = t;
        autoAdTrack = now.kind === "music" ? now.key : null;
        log(`${label}${pct}: stil`);
      } else {
        log(`${label}${pct}`);
      }
      autoAdUntil = Math.min(t + cfg.ads.quietAfterSec * 1000, autoAdSince + cfg.ads.maxSec * 1000);
    }
    update();
  }

  let lastTarget = null;
  function setVolume(target) {
    if (target === lastTarget) return;
    lastTarget = target;
    if (webAudioOk) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      // Zachtjes omlaag, snel weer omhoog: nooit muziek missen.
      const rampSec = target < master.gain.value ? 1.5 : 0.3;
      master.gain.linearRampToValueAtTime(target, t + rampSec);
    } else {
      currentAudio.volume = target;
    }
  }

  // ---------- afspelen ----------
  async function start() {
    // Probeer eerst mét CORS (nodig voor volume gelijk trekken).
    // Lukt dat niet, dan zonder: afspelen gaat altijd voor.
    lastTarget = null;
    if (!ctx) currentAudio.crossOrigin = "anonymous";
    currentAudio.src = cfg.streamUrl + "?t=" + Date.now();
    if (currentAudio.crossOrigin) setupWebAudio();
    try {
      if (ctx && ctx.state === "suspended") await ctx.resume();
      await currentAudio.play();
    } catch (err) {
      console.warn("Afspelen met CORS mislukt, probeer zonder", err);
      await startWithoutCors();
    }
    playing = true;
    update();
  }

  async function startWithoutCors() {
    // Zonder CORS levert Web Audio stilte op, dus dan buiten Web Audio om.
    if (ctx) { try { source.disconnect(); master.disconnect(); await ctx.close(); } catch {} }
    webAudioOk = false;
    ctx = null;
    const fresh = currentAudio.cloneNode();
    fresh.removeAttribute("crossorigin");
    currentAudio.replaceWith(fresh);
    rebindAudio(fresh);
    fresh.src = cfg.streamUrl + "?t=" + Date.now();
    await fresh.play();
  }

  function rebindAudio(el) {
    currentAudio = el;
    el.addEventListener("error", onAudioError);
  }
  rebindAudio(currentAudio);

  function stop() {
    currentAudio.pause();
    currentAudio.removeAttribute("src");
    currentAudio.load();
    playing = false;
    autoAdUntil = 0;
    update();
  }

  let retryTimer = null;
  function onAudioError() {
    if (!playing) return;
    // Stream onderbroken (slecht bereik?): opnieuw proberen.
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      currentAudio.src = cfg.streamUrl + "?t=" + Date.now();
      currentAudio.play().catch(() => {});
    }, 2000);
  }

  $("play").addEventListener("click", () => (playing ? stop() : start()));

  // ---------- handmatig toch harder ----------
  $("override").addEventListener("click", () => {
    cancelMutes();
  });

  // ---------- wat speelt er nu ----------
  // NPO geeft een lijst nummers met begin- en eindtijd (Nederlandse tijd).
  // Tussen twee nummers in zit DJ, reclame of nieuws: dat is "onbekend".
  let tracks = [];

  function parseNpoTime(s) {
    // "2026-12-18T09:53:49" in Nederlandse tijd -> ms sinds epoch.
    const [d, t] = s.split("T");
    const [Y, M, D] = d.split("-").map(Number);
    const [h, m, sec] = t.split(":").map(Number);
    const asUtc = Date.UTC(Y, M - 1, D, h, m, sec);
    const offset = amsterdamOffsetMs(asUtc);
    return asUtc - offset;
  }
  function amsterdamOffsetMs(utcMs) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Amsterdam", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(utcMs)).reduce((o, p) => (o[p.type] = p.value, o), {});
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return local - utcMs;
  }

  async function pollNowPlaying() {
    if (!cfg.nowPlayingUrl) return;
    try {
      const res = await fetch(cfg.nowPlayingUrl, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      tracks = (json.data || []).map((t) => ({
        start: parseNpoTime(t.startdatetime),
        end: parseNpoTime(t.enddatetime),
        artist: t.artist || "",
        title: t.title || "",
      }));
    } catch (err) {
      // Geen info = onbekend = geluid blijft aan.
      tracks = [];
    }
    update();
  }

  // Wat hoor je op dit moment? De vertraging van de stream is niet precies bekend
  // (zie config.js), dus een nummer telt van het vroegst tot het laatst mogelijke moment.
  function computeNow() {
    const nowMs = Date.now();
    const m = cfg.songMarginSec * 1000;
    const t = tracks.find((t) =>
      nowMs >= t.start + cfg.streamDelayMinSec * 1000 - m &&
      nowMs <= t.end + cfg.streamDelayMaxSec * 1000 + m);
    if (t) return { kind: "music", title: t.title, artist: t.artist, key: t.start };
    return { kind: "unknown", title: "", artist: "" };
  }

  // ---------- reclameknop ----------
  // Stil tot het volgende nummer begint (of na maximaal 6 minuten).
  let adMuteUntil = 0;
  let timedMuteUntil = 0;

  // Stil voor X minuten (knop, meldingsbalk, of 'volgende' op je koptelefoon).
  function muteForMinutes() {
    timedMuteUntil = Date.now() + settings.muteMin * 60 * 1000;
    overrideUntil = 0;
    update();
  }
  function cancelMutes() {
    timedMuteUntil = 0;
    adMuteUntil = 0;
    if (Date.now() < autoAdUntil) log("Handmatig weer harder");
    autoAdUntil = 0;
    overrideUntil = Date.now() + 5 * 60 * 1000;
    update();
  }
  $("muteBtn").addEventListener("click", muteForMinutes);

  $("adBtn").addEventListener("click", () => {
    adMuteUntil = Date.now() + 6 * 60 * 1000;
    overrideUntil = 0;
    update();
  });

  function inNewsWindow(date = new Date()) {
    const secIntoHour = date.getMinutes() * 60 + date.getSeconds();
    const start = cfg.news.startOffsetSec;
    const end = start + cfg.news.durationSec;
    // Venster kan over het hele uur heen lopen (negatieve start).
    const s = ((secIntoHour - start) % 3600 + 3600) % 3600;
    return s < end - start;
  }

  // ---------- beslissen: zachter of niet ----------
  // Hoofdregel: bij twijfel blijft het geluid aan.
  function decide() {
    now = computeNow();
    if (now.kind === "music") adMuteUntil = 0; // nummer begint: reclame-stand vervalt
    // Automatisch herkende reclame vervalt zodra er een (nieuw) nummer begint.
    if (now.kind === "music" && autoAdUntil && now.key !== autoAdTrack) {
      log("Nummer begint: weer aan");
      autoAdUntil = 0;
    }
    if (autoAdUntil && Date.now() >= autoAdUntil) {
      log("Geen reclame meer gehoord: weer aan");
      autoAdUntil = 0;
    }
    const left = timedMuteUntil - Date.now();
    if (left > 0) {
      const m = Math.floor(left / 60000), sec = Math.ceil((left % 60000) / 1000);
      const txt = sec === 60 ? `${m + 1}:00` : `${m}:${String(sec).padStart(2, "0")}`;
      return { duck: true, level: 0, reason: `Stil nog ${txt}` };
    }
    if (Date.now() < overrideUntil) return { duck: false, reason: "Handmatig harder" };
    if (now.kind === "music") return { duck: false, reason: "Muziek" };
    if (now.kind === "dj") return { duck: false, reason: "DJ" };
    if (Date.now() < adMuteUntil) return { duck: true, reason: "Reclame (tot volgende nummer)" };
    if (settings.autoAd && Date.now() < autoAdUntil) return { duck: true, reason: "Reclame (automatisch herkend)" };
    if (settings.duckNews && now.kind === "news") return { duck: true, reason: "Nieuws" };
    if (settings.duckNews && now.kind === "unknown" && inNewsWindow()) {
      return { duck: true, reason: "Nieuws (rond het hele uur)" };
    }
    return { duck: false, reason: "DJ / tussen de nummers" };
  }

  function update() {
    const { duck, reason, level } = decide();
    if (playing) setVolume(duck ? (level ?? settings.duckLevel) : 1);

    $("play").textContent = playing ? "■" : "▶";
    $("play").setAttribute("aria-label", playing ? "Stoppen" : "Afspelen");
    $("statusDot").className = "dot" + (playing ? (duck ? " duck" : " ok") : "");
    $("statusText").textContent = playing
      ? (duck ? (level === 0 ? reason : `Zachter: ${reason}`) : reason)
      : "Gestopt";
    $("override").hidden = !(playing && duck);
    $("adBtn").hidden = !playing || duck || now.kind === "music";
    $("muteBtn").hidden = !playing || timedMuteUntil > Date.now();
    $("muteBtn").textContent = `Stil voor ${settings.muteMin} min`;

    $("detectorInfo").textContent = !settings.autoAd ? "uit"
      : !playing ? "start bij afspelen"
      : detectorState === "actief" ? `actief · ${learned.length} reclames geleerd`
      : detectorState === "laden" ? "starten…"
      : webAudioOk ? "niet beschikbaar op dit toestel" : "niet beschikbaar (geen toegang tot het geluid)";

    $("scores").textContent = detectorState === "actief" && playing ? peaksText() : "";

    $("title").textContent = now.title || (playing ? "NPO Radio 2" : "—");
    $("artist").textContent = now.artist || "";

    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: now.title || "NPO Radio 2",
        artist: now.artist || (duck ? reason : "Radio Fix"),
        artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }],
      });
    }
  }

  // Live scores in het logboek: handig om te zien of de herkenning meeluistert.
  function peaksText() {
    const pct = (v) => `${Math.max(0, Math.round((v || 0) * 100))}%`;
    const parts = builtin.map((j) => `${j.short || j.label} ${pct(lastPeaks[j.id])}`);
    if (learned.length) parts.push(`geleerd ${pct(lastPeaks.learned)}`);
    return "Nu gemeten: " + parts.join(" · ");
  }

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", () => start());
    navigator.mediaSession.setActionHandler("pause", () => stop());
    navigator.mediaSession.setActionHandler("stop", () => stop());
    // Sneltoetsen in de meldingsbalk, op het vergrendelscherm en op je koptelefoon:
    // 'volgende' = stil voor X minuten, 'vorige' = weer harder.
    try { navigator.mediaSession.setActionHandler("nexttrack", () => muteForMinutes()); } catch {}
    try { navigator.mediaSession.setActionHandler("previoustrack", () => cancelMutes()); } catch {}
  }

  setInterval(update, 1000);
  setInterval(pollNowPlaying, cfg.pollMs);
  pollNowPlaying();
  update();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
