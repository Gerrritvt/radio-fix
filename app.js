(() => {
  "use strict";

  const base = window.RADIO_CONFIG;
  let cfg = base;                     // instellingen van de gekozen zender (setStation)
  const $ = (id) => document.getElementById(id);
  let currentAudio = $("audio");

  // ---------- onderdelen van de uitzending ----------
  // Per onderdeel kies je: aan (normaal volume) of uit (zachter, zie "Volume als iets uit staat").
  const KINDS = {
    music:   { label: "Muziek",           icon: "i-music" },
    news:    { label: "Nieuws",           icon: "i-news" },
    weather: { label: "Weer",             icon: "i-weather" },
    traffic: { label: "Verkeer",          icon: "i-traffic" },
    dj:      { label: "DJ en tussendoor", icon: "i-dj", short: "DJ" },
    ads:     { label: "Reclame",          icon: "i-ads" },
  };
  // Standaard (v10): muziek, nieuws, weer en verkeer aan; DJ en reclame zachter.
  const DEFAULT_HEAR = { music: true, news: true, weather: true, traffic: true, dj: false, ads: false };

  // ---------- instellingen ----------
  const SETTINGS_KEY = "radiofix.settings";
  const stored = (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {}; } catch { return {}; } })();
  const settings = { duckLevel: 0.1, leveler: true, muteMin: 3, newsEveryH: 2, plainPlayer: 0, ...stored };
  settings.hear = { ...DEFAULT_HEAR, ...(stored.hear || {}) };
  delete settings.duckNews;   // instellingen van v6, vervangen door settings.hear
  delete settings.autoAd;
  const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  // Tot v9 stonden weer en verkeer standaard uit en werd dat mee bewaard. Eenmalig aanzetten.
  if (stored.hear && !(stored.hearV >= 2)) {
    settings.hear.weather = true;
    settings.hear.traffic = true;
  }
  if (settings.hearV !== 2) { settings.hearV = 2; if (stored.hear) saveSettings(); }
  if (!Object.hasOwn(base.stations, settings.station)) settings.station = "radio2";
  cfg = { ...base, ...base.stations[settings.station] };

  for (const k of Object.keys(KINDS)) {
    const box = $("hear-" + k);
    box.checked = !!settings.hear[k];
    box.addEventListener("change", () => {
      settings.hear[k] = box.checked;
      saveSettings();
      log(`${KINDS[k].label}: ${box.checked ? "aan" : "uit"}`);
      update();
    });
  }
  function bindChoice(name, key, after) {
    const inputs = document.querySelectorAll(`input[name="${name}"]`);
    if (![...inputs].some((r) => Number(r.value) === Number(settings[key]))) settings[key] = Number(inputs[0].value);
    for (const r of inputs) {
      r.checked = Number(r.value) === Number(settings[key]);
      r.addEventListener("change", () => {
        if (!r.checked) return;
        settings[key] = Number(r.value);
        saveSettings();
        if (after) after();
        update();
      });
    }
  }
  bindChoice("duckLevel", "duckLevel");
  bindChoice("muteMin", "muteMin");
  bindChoice("newsEvery", "newsEveryH", () => { newsDecision = null; });
  bindChoice("plainPlayer", "plainPlayer", () => { if (playing) { stop(); start(); } });
  $("leveler").checked = settings.leveler;
  $("leveler").addEventListener("change", (e) => {
    settings.leveler = e.target.checked;
    saveSettings();
    applyLeveler();
    update();
  });

  // ---------- toestand ----------
  let now = { kind: "dj", title: "", artist: "" };
  let overrideUntil = 0;
  let playing = false;
  let starting = false;

  // ---------- welke speler ----------
  // Gewoon: <audio> speelt de stream, Web Audio regelt het volume en luistert mee (Android).
  // Eigen (speler.js): voor toestellen waar dat niet werkt. Op een iPhone is audio.volume alleen-lezen en
  // komt een live stream in <audio> niet door Web Audio heen: alles bleef daar op normaal volume, ook
  // reclame. Zekerheid voor andere toestellen: komt er na een paar seconden afspelen nog geen
  // geluid in Web Audio binnen (checkSignal), dan stapt de app ook over op de eigen speler.
  // Lukt ook dat niet: <audio> zonder Web Audio. Muziek gaat altijd voor.
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let volumeWorks = true;             // is audio.volume te regelen? (iOS: nee, blijft of springt terug naar 1)
  {
    const probe = document.createElement("audio");
    const check = () => { if (probe.volume !== 0.5) volumeWorks = false; };
    probe.volume = 0.5; check(); setTimeout(check, 300);
  }
  let needOwn = new URLSearchParams(location.search).get("speler") === "eigen";   // ?speler=eigen: om te testen
  const wantOwn = () => !settings.plainPlayer && !!window.RadioSpeler && (needOwn || isIOS || !volumeWorks);
  let player = null;                  // StreamPlayer als de eigen speler het geluid levert
  const deviceName = () => {
    const ua = navigator.userAgent, v = /(?:OS|Android) (\d+(?:[._]\d+)?)/.exec(ua);
    return (isIOS ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : "ander toestel") + (v ? " " + v[1].replace("_", ".") : "");
  };

  // ---------- audio-keten (volume gelijk trekken) ----------
  let ctx = null, source = null, compressor = null, makeup = null, master = null;
  let webAudioOk = false;

  let graphKind = "";                 // "gewoon" (vanuit <audio>) of "eigen" (vanuit speler.js)
  let meter = null, quiet = null;     // meter: komt er geluid binnen? quiet: stille uitgang naar de luidspreker
  let outNode = null;                 // waar het geluid naartoe gaat (voor het belletje bij "nummer bewaren")
  let signalSeen = false;

  // De keten achter de bron, voor beide spelers gelijk.
  function buildGraph(kind, context, input, output) {
    ctx = context;
    source = input;
    graphKind = kind;
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.3;
    makeup = ctx.createGain();
    makeup.gain.value = 1.4;
    master = ctx.createGain();
    master.connect(output);
    outNode = output;
    meter = ctx.createAnalyser();
    quiet = ctx.createGain();
    quiet.gain.value = 0;
    meter.connect(quiet).connect(ctx.destination);
    webAudioOk = true;
    applyLeveler();
    setupDetector();
  }

  function closeGraph() {
    endSync();
    if (player) { player.stop(); player = null; }
    if (ctx) { try { source.disconnect(); master.disconnect(); ctx.close().catch(() => {}); } catch {} }
    ctx = source = detector = null;
    graphKind = "";
    webAudioOk = false;
    if (detectorState !== "niet beschikbaar") detectorState = "uit";
  }

  function setupWebAudio() {
    if (ctx) return;
    try {
      const context = new (window.AudioContext || window.webkitAudioContext)();
      buildGraph("gewoon", context, context.createMediaElementSource(currentAudio), context.destination);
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
    source.connect(meter);
    if (detector && cfg.jingles) source.connect(detector);
    if (sync && sync.node) source.connect(sync.node);
  }

  // ---------- logboek ----------
  const logLines = [];
  const clock = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  function log(text) {
    const t = new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    logLines.unshift(`${t}  ${text}`);
    logLines.length = Math.min(logLines.length, 80);
    $("log").textContent = logLines.join("\n");
  }

  // ---------- automatisch reclame herkennen ----------
  // Een AudioWorklet (detector-worklet.js) luistert mee, vóór de volumeknop, dus ook als
  // het geluid zacht staat, en vergelijkt het geluid met vingerafdrukken (jingles.js):
  //  - STER-tussengeluid (tussen twee reclames)  -> reclame, en dat blijft zo zolang ze komen
  //  - STER-startjingle (blok na het nieuws)     -> reclame tot de eindjingle
  //  - STER-eindjingle                           -> geen reclame meer
  //  - een eerder geleerde reclame               -> reclame (een blok begint zonder jingle)
  // Reclame houdt op bij: de eindjingle, een nieuw nummer, cfg.ads.quietAfterSec zonder
  // nieuw reclamesignaal (na een startjingle: cfg.ads.blockSec), of na in totaal cfg.ads.maxSec.
  let detector = null;
  let detectorState = "uit";          // "uit" | "laden" | "actief" | "niet beschikbaar"
  let detectorSince = 0;              // sinds wanneer de herkenning meeluistert (live-tijd)
  let autoAdSince = 0;
  let autoAdUntil = 0;
  let autoAdTrack = null;             // nummer dat speelde toen de reclame begon
  let marks = [];                     // laatste reclamesignalen: { role, at } in live-tijd (zie newsNow)
  const builtin = () => ((window.RADIO_JINGLES && window.RADIO_JINGLES.templates) || []).filter((j) => (j.station || "radio2") === settings.station);
  const LEARNED_KEY = "radiofix.learnedAds";
  const MAX_LEARNED = 80;
  let learned = loadLearned();        // [{ id, q (ingepakte frames), n (keer herkend), last }]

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

  const workletFor = new WeakMap();   // AudioContext -> geladen worklet-bestanden
  function loadWorklet(c) {
    if (!c.audioWorklet || typeof AudioWorkletNode === "undefined") return Promise.reject(new Error("geen AudioWorklet"));
    if (!workletFor.has(c)) {
      const v = cfg.assetVersion;
      workletFor.set(c, c.audioWorklet.addModule(`detector-core.js?v=${v}`).then(() => c.audioWorklet.addModule(`detector-worklet.js?v=${v}`)));
    }
    return workletFor.get(c);
  }

  async function setupDetector() {
    if (detector || !cfg.jingles || !builtin().length || detectorState === "laden") return;
    if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") {
      detectorState = "niet beschikbaar";
      return;
    }
    detectorState = "laden";
    const forCtx = ctx, forCfg = cfg;
    try {
      await loadWorklet(forCtx);
      if (ctx !== forCtx || cfg !== forCfg) return;     // intussen op een andere speler of zender overgestapt
      const templates = builtin().map(({ id, role, threshold, frames }) => ({ id, role, threshold, frames }))
        .concat(cfg.learnAds ? learned.map(learnedTemplate) : []);
      const node = new AudioWorkletNode(ctx, "jingle-detector", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        processorOptions: { templates, learnThreshold: cfg.ads.learnThreshold, learn: cfg.learnAds },
      });
      node.port.onmessage = (e) => { if (detector === node) onDetector(e.data); };
      // Stille uitgang naar de luidspreker, zodat de browser de node blijft draaien.
      node.connect(quiet);
      detector = node;
      if (cfg.jingles) source.connect(detector);
      detectorState = "actief";
      log("Reclameherkenning gestart" + (cfg.learnAds ? ` (${learned.length} reclames geleerd)` : ""));
    } catch (err) {
      if (ctx !== forCtx || cfg !== forCfg) return;
      console.warn("Reclameherkenning kon niet starten", err);
      detectorState = "niet beschikbaar";
      log("Reclameherkenning kon niet starten");
    }
    update();
  }

  // Andere zender: andere geluidjes. start() maakt een nieuwe.
  function dropDetector() {
    if (detector) { detector.port.onmessage = null; try { source.disconnect(detector); } catch {} detector.disconnect(); }
    detector = null;
    if (detectorState !== "niet beschikbaar") detectorState = "uit";
  }

  let lastPeaks = {};
  function onDetector(msg) {
    if (msg.type === "stats") { lastPeaks = msg.peak || {}; return; }
    if (msg.type === "learned") { addLearned(msg.template); update(); return; }
    if (msg.type !== "hit" || !cfg.jingles) return;
    let label = msg.id;
    if (msg.role === "learned") {
      label = "Bekende reclame";
      const l = learned.find((x) => x.id === msg.id);
      if (l) { l.n++; l.last = Date.now(); saveLearned(); }
    } else {
      const j = builtin().find((x) => x.id === msg.id);
      if (j) label = j.label;
    }
    const pct = ` (${Math.round(msg.score * 100)}%)`;
    if (!playing) { log(`${label}${pct}`); return; }
    const t = Date.now();
    marks.push({ role: msg.role, at: liveNow() });
    if (marks.length > 60) marks.shift();
    if (msg.role === "end") {
      log(`${label}${pct}` + (t < autoAdUntil ? ": reclame voorbij" : ""));
      autoAdUntil = 0;
    } else {
      // Een geleerde reclame tijdens een nummer: niets doen (misschien gebruikt een reclame dat nummer).
      if (msg.role === "learned" && now.kind === "music") { log(`${label} tijdens nummer: genegeerd${pct}`); return; }
      if (t >= autoAdUntil) {
        autoAdSince = t;
        autoAdTrack = now.kind === "music" ? now.key : null;
        log(`${label}${pct}: reclame`);
      } else {
        log(`${label}${pct}`);
      }
      // Na de startjingle duurt het blok tot de eindjingle; losse signalen daarna maken dat niet korter.
      const hold = msg.role === "start" ? cfg.ads.blockSec : cfg.ads.quietAfterSec;
      autoAdUntil = Math.min(Math.max(autoAdUntil, t + hold * 1000), autoAdSince + cfg.ads.maxSec * 1000);
    }
    update();
  }

  // ---------- reclame vooraf (v23) ----------
  // Arrow plakt voor wie een tijdje niet luisterde een spot vóór de uitzending. De lijst van Arrow weet daar niets van, en
  // alles erna hoor je zoveel later: de app zette het geluid dan te vroeg zacht en weer hard terwijl de reclame nog liep.
  // vergelijk.js haalt daarom de echte uitzending nog een keer op, en een AudioWorklet vergelijkt die met wat je hoort:
  //  - "zoeken"  net begonnen. Zacht, hoogstens cfg.compare.softSec: wie midden in een nummer inschakelt mist zo niets;
  //  - "spot"    er klinkt geluid, maar niet de uitzending: reclame. Eén keer opnieuw verbinden (dan is hij meestal op);
  //  - "live"    de uitzending is herkend: gewoon verder, en extraMs = hoeveel je verder achterloopt dan cfg.bufferLagSec.
  // Lukt het vergelijken niet, dan blijft het geluid aan, net als zonder deze controle.
  let sync = null;
  let extraMs = 0;
  let lagKnown = false;               // extraMs gemeten sinds de laatste keer verbinden
  const mayHaveSpot = () => !!cfg.compare && !!window.RadioVergelijk && !!window.DetectorCore && webAudioOk;
  const firstConnection = () => (mayHaveSpot() ? window.RadioVergelijk.primer(cfg.streamUrl) : Promise.resolve(null));

  // soft: zacht beginnen (na een tik op afspelen), niet als de stream onderweg opnieuw verbindt.
  function beginSync(soft, first) {
    endSync();
    if (!mayHaveSpot()) { if (first) first.stop(); return; }
    const c = cfg.compare, forCtx = ctx;
    const s = sync = { state: "zoeken", soft: soft && !settings.hear.ads, begun: Date.now(), first, node: null, ref: null,
      secs: new Map(), covered: 0, printsAt: 0, sound: false, C: null, offs: [], spotAt: 0, retried: false, again: false };
    if (s.soft) {
      const g = master.gain, t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(settings.duckLevel, t);
      lastTarget = settings.duckLevel;
    }
    const fail = (err) => {
      if (sync !== s) return;
      if (lagKnown) { stopSync(s); s.ref = null; return; }     // wat we wilden weten weten we al
      console.warn("Vergelijken met de uitzending lukt niet", err);
      if (playClockStart) log("Controle op reclame vooraf lukt niet: geluid aan");      // (zonder bereik: niet elke 2 s melden)
      endSync();
      update();
    };
    const ready = loadWorklet(forCtx).then(() => {
      if (sync !== s) return;
      s.node = new AudioWorkletNode(forCtx, "jingle-detector", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { templates: [], learn: false },
      });
      s.node.port.onmessage = (e) => { if (sync === s) onSync(s, e.data); };
      s.node.connect(quiet);
      source.connect(s.node);
    });
    ready.catch(fail);
    s.ref = window.RadioVergelijk.reference({
      url: cfg.streamUrl, ctx: forCtx, rate: cfg.streamKbps * 125, first, maxMs: (c.maxSpotSec + 30) * 1000,
      onPrints: (prints, totSec) => ready.then(() => {
        if (sync !== s || !s.node) return;
        for (const p of prints) {
          s.secs.set(p.id, p.sec);
          s.node.port.postMessage({ type: "add", template: { id: p.id, role: "live", threshold: c.threshold, frames: p.frames } });
        }
        if (prints.length) { s.covered = totSec; s.printsAt = s.printsAt || Date.now(); }
      }).catch(() => {}),
      onClock: (C) => { s.C = C; if (sync === s && s.offs.length) { useOffset(s); update(); } },
      onFail: fail,
    });
  }

  function endSync() {
    const s = sync;
    sync = null;
    extraMs = 0;
    lagKnown = false;
    if (s) stopSync(s);
  }
  function stopSync(s) {                // klaar met vergelijken; extraMs blijft gelden
    if (s.first) s.first.stop();
    if (s.ref) s.ref.stop();
    if (s.node) { try { source.disconnect(s.node); } catch {} s.node.disconnect(); s.node.port.onmessage = null; s.node = null; }
  }

  function onSync(s, msg) {
    if (msg.type === "stats") { if (Object.keys(msg.peak || {}).length) s.sound = true; return; }     // (stilte geeft geen scores)
    if (msg.type !== "hit" || !s.secs.has(msg.id) || s.again) return;
    // Het stukje dat in de andere verbinding op `sec` eindigt, hoorde je op `at`.
    const at = Date.now() - (ctx.currentTime - msg.time) * 1000;
    s.offs.push(at - s.secs.get(msg.id) * 1000 - rawStallMs());
    if (s.state !== "live") {
      if (s.state === "spot") log("Reclame vooraf voorbij");
      s.state = "live";
      s.liveAt = Date.now();
    }
    if (s.C != null) useOffset(s);
    update();
  }

  // Meerdere treffers: de plek waar de meeste het over eens zijn (een herhaald stukje muziek kan op twee plekken lijken).
  function useOffset(s) {
    const near = (o) => s.offs.filter((x) => Math.abs(x - o) < 150).length;
    const best = s.offs.reduce((a, b) => (near(b) > near(a) ? b : a));
    const extra = Math.round(best - s.C - cfg.bufferLagSec * 1000);
    // Minder ver achter dan de buffer kan niet: dan was die nog niet helemaal binnen (trage verbinding).
    lagKnown = extra > -4000;
    extraMs = lagKnown ? extra : 0;
  }

  function syncTick() {
    const s = sync, t = Date.now();
    if (!s || !playing || !s.ref) return;
    const c = cfg.compare, sec = playedSec();
    if (s.state === "zoeken") {
      // Hoor je al even geluid dat er niet bij is, terwijl het er wel bij had moeten zijn?
      if (s.sound && s.printsAt && t - s.printsAt > 2000 && sec >= c.spotAfterSec && s.covered > sec + 1) {
        s.state = "spot";
        s.spotAt = t;
        log("Reclame vooraf: geluid zacht");
        if (!s.retried) { s.retried = true; s.again = true; reconnect(); }
      } else if (s.soft && (sec > c.softSec || t - s.begun > 12000)) s.soft = false;
      if (t - s.begun > 40000) { log("Uitzending niet herkend"); endSync(); }
    } else if (s.state === "spot") {
      if (t - s.spotAt > c.maxSpotSec * 1000) { log("Uitzending niet herkend: geluid aan"); endSync(); }
    } else if (s.C != null && t - s.liveAt > 5000) {
      stopSync(s);
      s.ref = null;
      if (lagKnown) log(`Je loopt ${((cfg.bufferLagSec * 1000 + extraMs) / 1000).toFixed(1).replace(".", ",")} s achter op de uitzending`);
    }
  }

  // Dezelfde speler, nieuwe verbinding.
  function reconnect() {
    dropSec = 0;
    moved = { sec: -1, at: Date.now() };
    if (player) { player.again(); return; }
    setStreamSrc(currentAudio);
    currentAudio.play().catch(() => {});
  }

  // Verbinding weg (v23), bijvoorbeeld van wifi naar 4G. Chrome verbindt <audio> dan zelf opnieuw, zonder dat de pagina dat merkt,
  // en plakt de buffer van de nieuwe verbinding achter wat er nog lag: je hoort ~22 s (Arrow: ~35 s) dubbel en loopt daarna
  // zoveel verder achter, dus alles gaat te vroeg zacht en weer hard. De browser meldt wel dat de eerste verbinding klaar is.
  // Daarom: laten spelen wat er al binnen was, en op dat punt zelf opnieuw verbinden. Dan gaat het naadloos door.
  // (speler.js, voor de iPhone, regelt dit zelf.)
  let dropSec = 0;                    // plek in het geluid tot waar de oude verbinding kwam
  let moved = { sec: -1, at: 0 };     // wanneer het geluid voor het laatst vooruitging
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.initiatorType !== "audio" || e.name !== currentAudio.src || !playing || player || !playClockStart || dropSec) continue;
        dropSec = playedSec() + cfg.bufferLagSec + stallMs() / 1000 - (performance.now() - e.responseEnd) / 1000;
        log("Verbinding onderbroken");
      }
    }).observe({ type: "resource" });
  } catch {}
  function watchConnection() {
    const t = Date.now(), sec = playedSec();
    if (!playing || player || starting || currentAudio.paused) { moved = { sec: -1, at: t }; return; }
    if (sec !== moved.sec) moved = { sec, at: t };
    // Staat het geluid stil (buffer op en niets nieuws), dan ook opnieuw verbinden.
    const still = (t - moved.at) / 1000;
    if (!(dropSec && sec >= dropSec - 0.5) && still < (dropSec ? 4 : playClockStart ? 8 : 15)) return;
    log("Opnieuw verbinden");
    reconnect();
    beginSync(false);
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
    } else if (volumeWorks) {
      currentAudio.volume = target;
    } else {
      // Het volume is hier niet te regelen, dempen wel. Alleen met het scherm aan: op de achtergrond kan een
      // iPhone een gedempte pagina stilzetten, en dan zou het geluid niet meer terugkomen.
      currentAudio.muted = target < 1 && document.visibilityState === "visible";
    }
  }

  // ---------- afspelen ----------
  // Hoe ver je achterloopt: bij het verbinden stuurt Icecast een buffer mee (cfg.bufferLagSec),
  // en elke hapering (geluid wacht op het netwerk) komt daar bovenop. Die haperingen meten we:
  // verstreken tijd op de klok min de tijd die het geluid echt gespeeld heeft.
  let playClockStart = 0;
  let srcSetAt = 0, startupMs = 0;    // tijd tussen verbinden en geluid: zoveel loop je extra achter
  const playedSec = () => (player ? player.time() : currentAudio.currentTime);
  function rawStallMs() {
    if (!playClockStart) return 0;
    const s = Math.round(Date.now() - playClockStart - playedSec() * 1000);
    return Math.max(0, Math.min(s, 10 * 60 * 1000));
  }
  // extraMs: gemeten verschil met cfg.bufferLagSec (zie "reclame vooraf"), ook na een spot.
  const stallMs = () => (playing ? rawStallMs() + extraMs : 0);
  function startClock() {
    playClockStart = Date.now() - playedSec() * 1000;
    startupMs = Math.max(0, Math.min(playClockStart - srcSetAt, 15000));
  }
  function onPlaying() {
    if (playClockStart || player) return;
    startClock();
    if (sync) sync.again = false;
  }
  function setStreamSrc(el) {
    playClockStart = dropSec = 0;
    srcSetAt = Date.now();
    el.src = cfg.streamUrl + "?t=" + Date.now();
  }

  let switched = false;               // andere zender gekozen terwijl de vorige nog aan het verbinden was
  async function start() {
    if (starting) return;
    starting = true;
    switched = false;
    lastTarget = null;
    signalSeen = false;
    try {
      if (wantOwn()) {
        try { await startOwn(); } catch (err) {
          if (switched) throw err;
          console.warn("Eigen speler lukt niet, terug naar gewoon afspelen", err);
          log(`Eigen speler lukt niet (${err.message})`);
          await startPlain();
        }
      } else if (settings.plainPlayer) await startPlain();
      else await startElement();
    } catch (err) {
      if (!switched) throw err;        // de vorige zender lukte niet meer, we gaan naar de nieuwe
    } finally {
      starting = false;
    }
    playing = true;
    if (switched) { stop(); return start(); }
    if (ctx && detectorState === "uit") setupDetector();      // de vorige zender had misschien geen herkenning
    playStartedAt = Date.now();
    marks = [];
    detectorSince = liveNow();
    log(`Speler: ${player ? "eigen" : webAudioOk ? "gewoon" : "eenvoudig"} · ${deviceName()} · ${cfg.name}`);
    if ("mediaSession" in navigator && player) navigator.mediaSession.playbackState = "playing";
    startIcy();
    pollNowPlaying();
    update();
  }

  async function startElement() {
    // Probeer eerst mét CORS (nodig voor volume gelijk trekken en reclame herkennen).
    // Lukt dat niet, dan zonder: afspelen gaat altijd voor.
    if (graphKind === "eigen") { closeGraph(); currentAudio.srcObject = null; }
    if (!ctx) currentAudio.crossOrigin = "anonymous";
    if (currentAudio.crossOrigin) setupWebAudio();
    const resumed = ctx && ctx.state === "suspended" ? ctx.resume() : null;
    const first = await firstConnection();
    if (switched) { if (first) first.stop(); throw new Error("andere zender"); }
    setStreamSrc(currentAudio);
    beginSync(true, first);
    try {
      await resumed;
      await currentAudio.play();
    } catch (err) {
      if (switched) throw err;
      console.warn("Afspelen met CORS mislukt, probeer zonder", err);
      await startPlain();
    }
  }

  // <audio> zonder Web Audio. Zonder CORS levert Web Audio stilte op, dus dan eromheen.
  async function startPlain() {
    const bound = graphKind === "gewoon";      // dit element zit vast aan de oude audio-keten
    closeGraph();
    if (bound) {
      const fresh = currentAudio.cloneNode();
      currentAudio.replaceWith(fresh);
      rebindAudio(fresh);
    }
    // Hetzelfde element houden als het kan: een iPhone laat alleen dat element spelen zonder nieuwe tik.
    currentAudio.srcObject = null;
    currentAudio.removeAttribute("crossorigin");
    currentAudio.muted = false;
    setStreamSrc(currentAudio);
    await currentAudio.play();
  }

  // Eigen speler. viaElement: het geluid gaat via een MediaStream naar <audio>, zodat een iPhone doorspeelt
  // met het scherm uit en de knoppen op het vergrendelscherm toont. Alles vóór de eerste await moet
  // direct na de tik gebeuren, anders weigert een iPhone geluid.
  async function startOwn(viaElement = true) {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
    // Zelfde aantal samples per seconde als de stream, anders kan er op elke naad tussen twee stukjes een tikje zitten.
    if (graphKind !== "eigen" || ctx.state === "closed" || ctx.sampleRate !== cfg.sampleRate) {
      const bound = graphKind === "gewoon";
      closeGraph();
      const context = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: cfg.sampleRate });
      const out = viaElement ? context.createMediaStreamDestination() : context.destination;
      buildGraph("eigen", context, context.createGain(), out);
      ownStream = viaElement ? out.stream : null;
      if (bound && viaElement) {
        const fresh = currentAudio.cloneNode();
        fresh.removeAttribute("src");
        currentAudio.replaceWith(fresh);
        rebindAudio(fresh);
      }
    }
    if (player) player.stop();
    const own = player = new window.RadioSpeler.StreamPlayer({
      ctx, out: source, url: cfg.streamUrl,
      onStart: (connectedAt) => {
        if (player !== own) return;
        srcSetAt = connectedAt;
        startClock();
        if (sync && sync.again) sync.again = false;
        else if (playing) { log("Stream weer verbonden"); beginSync(false); }
      },
      onLost: () => { if (playing && player === own) log("Stream onderbroken: opnieuw verbinden"); },
    });
    playClockStart = 0;
    const resumed = ctx.resume();
    if (ownStream) {
      currentAudio.removeAttribute("src");
      currentAudio.muted = false;
      currentAudio.srcObject = ownStream;
      currentAudio.play().catch((err) => {
        // Via <audio> mag niet: dan rechtstreeks naar de luidspreker.
        if (player !== own || !ctx) return;
        console.warn("MediaStream afspelen lukt niet", err);
        master.disconnect();
        master.connect(outNode = ctx.destination);
      });
    }
    const first = await firstConnection();
    if (own.stopped) { if (first) first.stop(); throw new Error("gestopt"); }
    beginSync(true, first);
    await own.start();
    await Promise.race([resumed, new Promise((ok) => setTimeout(ok, 3000))]);
    if (ctx.state !== "running") throw new Error("geluid geblokkeerd");
  }
  let ownStream = null;

  // Regelt Web Audio het geluid van <audio> wel echt? Speelt de stream al even, maar komt er niets binnen, dan
  // gaat het geluid eromheen (of is het stil): overstappen op de eigen speler.
  const meterBuf = new Float32Array(2048);
  async function checkSignal() {
    if (signalSeen || starting || !playing || player || !webAudioOk || settings.plainPlayer) return;
    if (ctx.state !== "running") { ctx.resume().catch(() => {}); return; }
    meter.getFloatTimeDomainData(meterBuf);
    if (meterBuf.some((v) => v !== 0)) { signalSeen = true; return; }
    if (currentAudio.currentTime < 5 || !window.RadioSpeler) return;
    log("Volume regelen lukt niet met de gewone speler: overstappen");
    needOwn = true;
    starting = true;
    const old = currentAudio;
    try {
      old.pause();
      await startOwn(false);
    } catch (err) {
      if (!playing) return;           // intussen gestopt
      console.warn("Overstappen lukt niet", err);
      log(`Eigen speler lukt niet (${err.message})`);
      await startPlain().catch((e) => console.warn(e));
    } finally {
      starting = false;
    }
    lastTarget = null;
    marks = [];
    detectorSince = liveNow();
    update();
  }

  // Terug in beeld, bijvoorbeeld na een telefoongesprek: geluid weer aan de gang helpen.
  document.addEventListener("visibilitychange", () => {
    if (!playing) return;
    if (!webAudioOk && !volumeWorks) { lastTarget = null; update(); }
    if (document.visibilityState !== "visible" || !player || !ctx) return;
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    if (ownStream && currentAudio.paused) currentAudio.play().catch(() => {});
    player.hurry();
  });

  function rebindAudio(el) {
    currentAudio = el;
    el.addEventListener("error", onAudioError);
    el.addEventListener("playing", onPlaying);
  }
  rebindAudio(currentAudio);

  function stop() {
    clearTimeout(pauseTimer);
    pauseTimer = null;
    playing = false;
    currentAudio.pause();
    if (player) {
      player.stop();
      player = null;
      currentAudio.srcObject = null;
      if (ctx) ctx.suspend().catch(() => {});
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
    }
    currentAudio.removeAttribute("src");
    currentAudio.load();
    playClockStart = 0;
    autoAdUntil = 0;
    endSync();
    stopIcy();
    update();
  }

  let retryTimer = null;
  function onAudioError() {
    if (!playing || player) return;
    // Stream onderbroken (slecht bereik?): opnieuw proberen.
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (!playing || player) return;
      reconnect();
      beginSync(false);
    }, 2000);
  }

  // ---------- nummer bewaren (v24) ----------
  // Het bewaren zelf en de lijst staan in nummers.js. Hier de bediening zonder naar het scherm te hoeven kijken:
  //  - twee keer snel op pauze, in de app, de meldingsbalk of op het vergrendelscherm. Na de eerste keer is het geluid
  //    meteen weg, maar de radio stopt pas na DOUBLE_MS: komt er nog een druk, dan speelt hij gewoon door;
  //  - ⏭ tijdens een nummer. Twee keer drukken op de knop van een koptelefoon komt bij de app namelijk binnen als ⏭: dat
  //    maken Android en de meeste oortjes er zelf van.
  // Je hoort een belletje als het gelukt is.
  const DOUBLE_MS = 600;
  let pauseTimer = null;              // één keer op pauze gedrukt, misschien komt er nog een
  let lastSong = null;                // { artist, title, at }: laatste nummer dat je echt hoorde, en tot wanneer
  let notice = null;                  // { text, until }: korte melding in de kaart en in de meldingsbalk
  function pressPause() {
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
      lastTarget = null;              // geluid weer aan
      if (!saveSong(180e3)) notice = { text: "Er speelt nu geen nummer om te bewaren", until: Date.now() + 5000 };
      update();
      return;
    }
    if (!playing) return;
    pauseTimer = setTimeout(stop, DOUBLE_MS);
    if (webAudioOk) {
      const t = ctx.currentTime, g = master.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + 0.04);
    } else if (volumeWorks) currentAudio.volume = 0;
    else currentAudio.muted = true;
    update();
  }
  // Het nummer dat je hoort. De kaart kent het volgende nummer al ~20 s voordat je het hoort: dan gaat het nog om het vorige.
  // maxAgo: zo lang na het eind telt een nummer nog mee (je bedenkt je vaak net te laat).
  function saveSong(maxAgo) {
    const s = lastSong && Date.now() - lastSong.at < maxAgo ? lastSong : now.kind === "music" && now.title ? now : null;
    if (!s || !window.RadioNummers) return false;
    const done = window.RadioNummers.save(s);
    notice = { text: done === "nieuw" ? `♥ Bewaard: ${s.title}` : done ? `♥ Stond er al in: ${s.title}` : "Bewaren lukt niet op dit toestel", until: Date.now() + 6000 };
    log(notice.text);
    if (done) { window.RadioNummers.pop(); chime(); }
    update();
    return true;
  }
  // Belletje: twee korte tonen, met de radio er even iets zachter onder.
  function chime() {
    if (!webAudioOk || !outNode || ctx.state !== "running") return;
    const t = ctx.currentTime + 0.02, g = master.gain, level = levelOf(decide());
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level * 0.3, t + 0.08);
    g.setValueAtTime(level * 0.3, t + 0.45);
    g.linearRampToValueAtTime(level, t + 0.8);
    lastTarget = level;
    [[880, 0], [1318.5, 0.12]].forEach(([hz, after]) => {
      const tone = ctx.createOscillator(), v = ctx.createGain();
      tone.frequency.value = hz;
      v.gain.setValueAtTime(0, t + after);
      v.gain.linearRampToValueAtTime(0.2, t + after + 0.01);
      v.gain.exponentialRampToValueAtTime(0.001, t + after + 0.5);
      tone.connect(v).connect(outNode);
      tone.onended = () => v.disconnect();
      tone.start(t + after);
      tone.stop(t + after + 0.55);
    });
  }

  $("play").addEventListener("click", () => (playing ? pressPause() : start()));

  // ---------- wat speelt er nu ----------
  // NPO geeft een lijst nummers met begin- en eindtijd (Nederlandse tijd).
  let tracks = [];

  function parseNpoTime(s) {
    // "2026-12-18T09:53:49" of "2026-12-18 09:53:49" in Nederlandse tijd -> ms sinds epoch.
    const [d, t] = s.split(/[T ]/);
    const [Y, M, D] = d.split("-").map(Number);
    const [h, m, sec] = t.split(":").map(Number);
    const asUtc = Date.UTC(Y, M - 1, D, h, m, sec || 0);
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

  // De tracklijst loopt achter: de CDN van NPO bewaart hem 15 s (s-maxage), en de bron zelf
  // meldt een nieuw nummer ~10-12 s na het begin. Daar kwam het polltempo (5 s) nog bij. Zo kon
  // een nummer pas ~40 s na het begin in de lijst staan, terwijl je het na ~29 s al hoort. Bij
  // twee nummers vlak na elkaar was de marge van het vorige nummer dan op en ging het tweede
  // nummer ~10 s zacht (als de titels uit de stream het niet opvingen). Daarom: een unieke ?t= in
  // de URL (de CDN geeft dan meteen de verse lijst), elke 3 s vragen, en bij een fout de oude
  // lijst houden (de tijden erin blijven kloppen).
  const trackMap = new Map();         // begintijd -> nummer
  let played = [];                    // alles wat NPO de laatste uren meldde, nieuwste eerst: alleen voor "Vorige nummers" (nummers.js)
  let newest = null;                  // nieuwste nummer dat NPO ooit meldde (blijft staan, ook na een uur; zie npoMissing)
  let tracksOkAt = 0;                 // laatste keer dat de tracklijst binnenkwam (klok van de telefoon)
  let tracksBusy = false;
  let tracksFailing = false;
  function npoSongs(json) {
    return (json.data || []).filter((t) => t.startdatetime && t.enddatetime).map((t) => {
      // Tijdens de Top 2000 zet NPO de positie voor de titel: "#1847: Dancing In The Street". In de
      // stream staat die er niet bij, dus eraf halen (anders lijkt hetzelfde nummer een nieuw nummer).
      const [, nr, name] = /^(?:#(\d{1,4}):\s*)?([^]*)$/.exec(t.title || "");
      return { start: parseNpoTime(t.startdatetime), end: parseNpoTime(t.enddatetime), artist: t.artist || "", title: name, nr: Number(nr) || 0 };
    });
  }
  // Arrow geeft van elk nummer alleen de begintijd (in seconden), plus wat er nu is: een nummer (state "music") of een
  // onderbreking ("Commercial break - ARROW NIEUWS"). Het verwachte eind van het nummer van nu volgt uit nextPollAt (dan
  // kijkt de site zelf weer): cfg.endHintSec na het eind. Dat eind telt pas als Arrow het bevestigt met een onderbreking
  // of een volgend nummer; tot die tijd speelt het nummer door. Je hoort alles ~75 s later, dus dat is ruim op tijd.
  const heardAt = () => Date.now() - stallMs() - (lagKnown ? cfg.compare.songTailSec : cfg.heardAfterSec) * 1000;   // wat je nu hoort, in de tijd van de lijst
  let breaks = [];                    // onderbrekingen: { kind, start, end } in de tijd van de lijst
  function arrowSongs(json) {
    // Alleen "live_no_track" betekent dat er geen nummer loopt; een onbekende toestand telt als muziek.
    const t = Date.now(), music = json.state !== "live_no_track";
    const list = (json.recentTracks || []).filter((x) => x.timestamp && x.title)
      .map((x) => ({ start: x.timestamp * 1000, artist: x.artist || "", title: x.title, nr: 0 })).sort((a, b) => a.start - b.start);
    list.forEach((s, i) => {
      const old = trackMap.get(s.start) || {}, next = list[i + 1];
      const hint = json.nextPollAt - cfg.endHintSec * 1000;
      // Na het eind schuift nextPollAt steeds een stukje op en zegt het niets meer over het nummer.
      s.hint = old.hint || (!next && music && hint > t ? hint : 0);
      s.seenEnd = old.seenEnd || (!next && !music ? t : 0);
      // (Arrow noemt het vorige nummer soms nog even "nu" vlak voor het volgende: voorbij blijft voorbij, als we het eind kennen.)
      if (next) s.end = Math.min(s.hint || Infinity, s.seenEnd || Infinity, next.start);
      s.unsureEnd = !s.hint && !!s.seenEnd;      // de app ging open toen het nummer al voorbij was (zie trackEnd)
      if (!next) s.end = s.hint ? (s.seenEnd ? s.hint : Infinity) : music ? Infinity : s.seenEnd;
    });
    const last = list[list.length - 1], open = breaks.find((b) => b.end === Infinity);
    // Artiest en titel zonder begintijd ("TOM ROBINSON - 2-4-6-8 MOTORWAY", vlak voor het begin): dan kan er een nummer
    // lopen dat Arrow niet in de lijst zet. "unsure" = geluid aan.
    const kind = music ? "" : /^commercial break$/i.test(json.artist || "") ? (/nieuws/i.test(json.title || "") ? "news" : "ads")
      : json.artist && json.title && !/\barrow\b/i.test(json.artist + " " + json.title) ? "unsure" : "";
    if (open && open.kind !== kind) open.end = last && last.start > open.start ? last.start : t;
    if (kind && !(open && open.kind === kind)) breaks.push({ kind, start: open ? t : last ? Math.min(t, last.end) : t, end: Infinity });
    breaks = breaks.filter((b) => b.end > t - 3600e3);
    return list;
  }
  // Welke onderbreking hoor je nu? Hoogstens cfg.maxGapSec lang: daarna staat de lijst waarschijnlijk stil.
  // slot = het hele uur waar het nieuws bij hoort.
  function breakNow() {
    const t = heardAt();
    const b = breaks.find((x) => t >= x.start && t < Math.min(x.end, x.start + cfg.maxGapSec * 1000));
    return !b ? null : b.kind === "unsure" ? { kind: "dj", unsure: true } : { kind: b.kind, slot: Math.round(b.start / 3600e3) * 3600e3 };
  }
  let polledAt = 0;
  async function pollNowPlaying() {
    if (!cfg.nowPlayingUrl || tracksBusy) return;
    tracksBusy = true;
    polledAt = Date.now();
    const mine = cfg;                  // intussen een andere zender gekozen? Dan telt dit antwoord niet meer
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const sep = cfg.nowPlayingUrl.includes("?") ? "&" : "?";
      const res = await fetch(cfg.nowPlayingUrl + sep + "t=" + Date.now(), { cache: "no-store", signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (mine !== cfg) return;
      // Samenvoegen met wat we al hadden: soms geeft een server van NPO heel even een oudere lijst
      // (zonder het nieuwste nummer). Een nummer dat we gezien hebben blijft dus bekend; na een
      // uur vergeten we het.
      const all = new Map(played.map((s) => [s.start, s]));
      for (const song of cfg.format === "arrow" ? arrowSongs(json) : npoSongs(json)) {
        trackMap.set(song.start, song);
        all.set(song.start, song);
        if (!newest || song.start >= newest.start) newest = song;
      }
      for (const [k, t] of trackMap) if (t.end < Date.now() - 3600e3) trackMap.delete(k);
      tracks = [...trackMap.values()].sort((a, b) => b.start - a.start);
      played = [...all.values()].sort((a, b) => b.start - a.start).slice(0, 60);
      tracksOkAt = Date.now();
      if (tracksFailing) { tracksFailing = false; log("Tracklijst weer bereikbaar"); }
    } catch (err) {
      // Oude lijst houden: nummers die erin staan kloppen nog. Na 10 s zonder lijst (en zonder
      // titels uit de stream) weet de app niets meer, en dan blijft het geluid aan (zie infoFresh).
      if (mine === cfg && !tracksFailing) { tracksFailing = true; log("Tracklijst niet bereikbaar"); }
    } finally {
      clearTimeout(timer);
      tracksBusy = false;
    }
    update();
  }

  // Programma en presentator, voor bovenin en tussen de nummers.
  let programme = null;
  async function pollProgramme() {
    if (!cfg.programmeUrl) return;
    const mine = cfg;
    let found = null;
    try {
      const res = await fetch(cfg.programmeUrl, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      const b = json && json.data && json.data.radioBroadcasts && json.data.radioBroadcasts.data && json.data.radioBroadcasts.data[0];
      found = b ? { name: b.name || "", presenters: (b.radioPresenters || []).map((p) => p.name).filter(Boolean).join(" & ") } : null;
    } catch { /* dan zonder programma */ }
    if (mine !== cfg) return;
    programme = found;
    $("programme").textContent = programme ? programme.name : "";
    update();
  }

  // ---------- titels meelezen uit de stream (ICY) ----------
  // De tracklijst meldt een nieuw nummer pas 10-15 s na het begin (vóór v9 soms ~40 s): dan zou
  // het begin van een nummer zacht kunnen blijven. De stream zegt het meteen: zolang er een nummer loopt,
  // staat in de ICY-titel "Artiest - Titel", anders "NPO Radio 2 - Programma - Omroep".
  // De browser kan die titel niet uit <audio> halen, dus lezen we hem mee uit een tweede,
  // zuinige stream (AAC, 32 kbps). Tijd van elke titelwissel = tijd aan de live-kant.
  // Per verbinding: C = live-tijd van byte 0, changes = titelwissels op bytepositie p.
  // Valt de verbinding weg, dan blijven de nummers die we al zagen bewaard (in live-tijd, in
  // icy.past), en wordt na 3 s opnieuw verbonden (lukt dat niet: 6, 12, 24, max 30 s).
  // Icecast stuurt bij het verbinden ~1 min geschiedenis mee.
  const icy = { conn: null, past: [], ctrl: null, retry: null, ok: null, fails: 0 };

  async function startIcy() {
    if (!cfg.icy || icy.ctrl || !playing) return;
    clearTimeout(icy.retry);
    const ctrl = new AbortController();
    icy.ctrl = ctrl;
    let conn = null, stalled = false;
    const begun = Date.now();
    // Waakhond: komt er 15 s niets binnen (verbinding hangt), dan opnieuw verbinden.
    const dog = setInterval(() => {
      if (Date.now() - (conn ? conn.lastData : begun) > 15000) { stalled = true; ctrl.abort(); }
    }, 5000);
    try {
      const res = await fetch(cfg.icy.url + "?t=" + Date.now(), { headers: { "Icy-MetaData": "1" }, cache: "no-store", signal: ctrl.signal });
      const metaint = Number(res.headers.get("icy-metaint"));
      if (!res.ok || !metaint || !res.body) throw new Error("geen ICY-titels");
      conn = {
        C: null, metaint, changes: [], obs: [], bytes: 0, lastData: Date.now(),
        rate: (Number(res.headers.get("icy-br")) || 32) * 1000 / 8,   // bytes per seconde
      };
      icy.conn = conn;
      icy.fails = 0;
      if (icy.ok !== true) { icy.ok = true; log("Titels uit de stream: verbonden"); }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let audioLeft = metaint, metaLen = -1, metaBuf = null, metaGot = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (let i = 0; i < value.length;) {
          if (audioLeft > 0) {
            const n = Math.min(audioLeft, value.length - i);
            audioLeft -= n; conn.bytes += n; i += n;
          } else if (metaLen < 0) {
            metaLen = value[i++] * 16; metaGot = 0;
            if (metaLen === 0) { metaLen = -1; audioLeft = metaint; } else metaBuf = new Uint8Array(metaLen);
          } else {
            const n = Math.min(metaLen - metaGot, value.length - i);
            metaBuf.set(value.subarray(i, i + n), metaGot); metaGot += n; i += n;
            if (metaGot === metaLen) {
              const m = /StreamTitle='(.*?)';/.exec(dec.decode(metaBuf));
              if (m) onIcyTitle(conn, m[1]);
              metaLen = -1; audioLeft = metaint;
            }
          }
        }
        // Tijdkoppeling: byte p is live gemaakt op C + p/rate. Geen byte komt binnen vóór hij
        // gemaakt is, dus C = kleinste (aankomst - p/rate) van de laatste 5 minuten.
        const t = Date.now(), o = t - (conn.bytes / conn.rate) * 1000;
        conn.obs.push([t, o]);
        while (conn.obs.length && conn.obs[0][0] < t - 5 * 60e3) conn.obs.shift();
        conn.C = Math.min(...conn.obs.map((x) => x[1]));
        conn.lastData = t;
      }
    } catch (err) {
      if (!ctrl.signal.aborted) console.warn("ICY-titels lezen mislukt", err);
    } finally {
      clearInterval(dog);
      if (icy.ctrl === ctrl) icy.ctrl = null;
      if (conn && icy.conn === conn) {
        // Wat we zagen bewaren; een nummer dat nog liep telt tot de laatst ontvangen byte.
        icy.past = icy.past.concat(songsOf(conn, false)).filter((x) => x.end > Date.now() - 15 * 60e3);
        icy.conn = null;
      }
    }
    const lost = !ctrl.signal.aborted || stalled;
    if (lost && playing) {
      if (icy.ok !== false) { icy.ok = false; log("Titels uit de stream: geen verbinding"); }
      icy.fails++;
      icy.retry = setTimeout(startIcy, Math.min(30, 3 * 2 ** (icy.fails - 1)) * 1000);
    }
  }
  function stopIcy() {
    clearTimeout(icy.retry);
    const ctrl = icy.ctrl;
    icy.ctrl = null; icy.conn = null; icy.past = []; icy.ok = null; icy.fails = 0;
    if (ctrl) ctrl.abort();
  }
  function onIcyTitle(conn, title) {
    const last = conn.changes[conn.changes.length - 1];
    if (last && last.title === title) return;
    conn.changes.push({ title, p: conn.bytes });
    if (conn.changes.length > 12) conn.changes.shift();
  }
  // Komen de titels nu binnen?
  const icyLive = () => !!(icy.conn && icy.conn.C != null && Date.now() - icy.conn.lastData < 10000);
  // "Artiest - Titel" is een nummer; alles met de zendernaam erin niet (programma, jingles).
  const isSongTitle = (s) => !!s && s.includes(" - ") && !new RegExp(cfg.icy.idlePattern, "i").test(s);
  // Nummers volgens de ICY-titels, met begin en eind aan de live-kant (ms). Een titel staat
  // alleen om de `metaint` bytes in de stream (4 s bij 32 kbps), dus de wissel was ergens in
  // het stuk daarvoor: begin zo vroeg mogelijk, eind zo laat mogelijk. Het laatste nummer
  // loopt nog (open = true), behalve als er niets meer binnenkomt: dan tot de laatste byte.
  function songsOf(conn, open) {
    if (!conn || conn.C == null) return [];
    const at = (p) => conn.C + (p / conn.rate) * 1000;
    const out = [];
    conn.changes.forEach((c, i) => {
      if (!isSongTitle(c.title)) return;
      const next = conn.changes[i + 1];
      const [artist, ...rest] = c.title.split(" - ");
      out.push({ start: at(c.p - conn.metaint), end: next ? at(next.p) : open ? Infinity : at(conn.bytes), sure: !!next, artist, title: rest.join(" - ") });
    });
    return out;
  }
  function icySongs() {
    return icy.past.concat(songsOf(icy.conn, icyLive()));
  }

  // Zelfde nummer uit tracklijst en stream herkennen ("Last Dance" = "Last dance",
  // "American Pie (edit)" = "American pie").
  const songKey = (artist, title) => `${artist}|${title}`.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9|]/g, "");

  // Wat hoor je op dit moment? De vertraging van de stream is niet precies bekend
  // (zie config.js), dus een nummer telt van het vroegst tot het laatst mogelijke moment.
  // Het eind: zag de stream de titel echt verdwijnen (sure), dan is dat precies bekend en is de ruime
  // marge niet nodig. Die marge liet na elk nummer ~20 s hard doorlopen, ook als daar direct reclame
  // begon (gemeten 25-12). Zonder die zekerheid blijft de ruime marge staan: liever te lang hard.
  // Het begin: een nummer is bekend zo'n 20 s voordat je het hoort, en dan gaat het geluid alvast hard.
  // Loopt er op dat moment herkende reclame, dan pas cfg.icy.leadSec voordat je het nummer hoort
  // (anders is de laatste reclame van het blok toch nog hard).
  function computeNow() {
    const heard = Date.now() - stallMs();
    const m = cfg.songMarginSec * 1000;
    const songs = cfg.icy ? icySongs() : [];
    const { tailSec = 1, leadSec = 8, lagMaxSec = 30 } = cfg.icy || {};
    const tail = (cfg.bufferLagSec + tailSec) * 1000 + startupMs;
    const trackEnd = (t) => {
      // Startjingle van een reclameblok gehoord na de eindtijd: het nummer is echt voorbij.
      // (Eind niet bekend, omdat de app tijdens de reclame openging: dan telt elke startjingle na het eerste stuk.)
      if (marks.some((x) => x.role === "start" && (t.unsureEnd ? x.at > t.start + 90000 : x.at >= t.end && x.at < t.end + cfg.startWithinSec * 1000))) return 0;
      // (is precies gemeten hoe ver je achterloopt, dan kan de marge kleiner: minder reclame na een nummer)
      const wide = t.end + (lagKnown ? cfg.compare.songTailSec * 1000 : cfg.streamDelayMaxSec * 1000 + m);
      const s = icyLive() && songs.find((s) => s.sure && s.start < t.end && Math.abs(s.end - t.end) < 20000);
      return s ? Math.min(wide, Math.max(t.end, s.end) + tail) : wide;
    };
    const inAds = Date.now() < autoAdUntil;
    const soon = (cfg.bufferLagSec - leadSec) * 1000;
    const trackStart = (t) => t.start + (inAds ? cfg.trackLiveLagSec * 1000 + soon : cfg.streamDelayMinSec * 1000 - m);
    const t = tracks.find((t) => heard >= trackStart(t) && heard <= trackEnd(t));
    // Over hoeveel ms hoor je het begin echt? Voor "nummer bewaren", niet voor het volume.
    const inMs = (x) => Math.max(0, x.start + cfg.bufferLagSec * 1000 + startupMs - heard);
    if (t) {
      const key = songKey(t.artist, t.title), s = songs.find((s) => songKey(s.artist, s.title) === key);
      return { kind: "music", title: t.title, artist: t.artist, nr: t.nr, key, src: "tracklijst",
        inMs: s ? inMs(s) : Math.max(0, t.start + cfg.heardAfterSec * 1000 - heard) };
    }
    // Volgens de stream zelf: vanaf het moment dat de titel wisselt (dat hoor je pas ~22 s
    // later) tot het eind plus de buffer.
    const s = songs.find((s) =>
      heard >= s.start + (inAds ? soon : -m) && heard <= s.end + (s.sure && icyLive() ? tail : lagMaxSec * 1000 + m));
    if (s) return { kind: "music", title: s.title, artist: s.artist, key: songKey(s.artist, s.title), src: "stream", inMs: inMs(s) };
    return { kind: "dj", title: "", artist: "" };
  }

  // Vangnet (v19): meldt NPO nog wel nummers? Op 26-12 bleven vanaf 17:37 de tracklijst en de titels in de stream leeg,
  // terwijl er gewoon muziek draaide: de app dacht dat de DJ praatte en zette muziek zacht. Tijdens de Top 2000 weten we
  // uit het uitzendschema (window.RadioSchema, uit top2000/top2000.js) wanneer het volgende nummer had moeten beginnen.
  // Staat de Top 2000 uit, dan is er geen schema en doet dit niets.
  // Is dat ruim voorbij en is er niets gemeld, dan is dit het nummer dat er waarschijnlijk speelt, anders null.
  // Dit kan het geluid alleen aanzetten, nooit zachter.
  function npoMissing() {
    const plan = cfg.planGraceSec && window.RadioSchema;       // het schema is van NPO Radio 2
    if (!plan || !plan.length || !newest) return null;
    const g = cfg.planGraceSec, live = Date.now(), hour = (t) => Math.floor(t / 3600e3);
    const tt = heardAt();
    // Binnen hetzelfde uur loopt de uitzending evenveel voor of achter als bij het laatst gemelde nummer; na het
    // nieuws begint het weer op tijd.
    const ref = newest.nr && plan.find((p) => p.nr === newest.nr);
    const drift = ref && Math.abs(newest.start - ref.time) < 10 * 60e3 ? newest.start - ref.time : 0;
    const same = (p) => !!ref && hour(p.time) === hour(ref.time);
    // (titels uit de stream lopen ~8 s achter op de tracklijst)
    const seen = (cfg.icy ? icySongs() : []).map((s) => Math.min(s.end, live) - 8000);
    const lastEnd = Math.max(newest.end, ...seen);
    let late = false, guess = null;
    for (const p of plan) {
      const at = p.time + (same(p) ? drift : 0);
      if (at > tt) break;
      if (at < lastEnd - 60e3) continue;                        // dat nummer is al geweest
      guess = p;
      if (at + (same(p) ? g.sameHour : g.afterNews) * 1000 <= tt) late = true;
    }
    return late ? guess : null;
  }

  // Vaste onderdelen rond het uur (cfg.schedule, gemeten aan de live-kant van de stream).
  const liveNow = () => Date.now() - stallMs() - cfg.bufferLagSec * 1000;
  function scheduled() {
    const tLive = liveNow();
    const d = new Date(tLive);
    const hourStart = tLive - ((d.getMinutes() * 60 + d.getSeconds()) * 1000 + d.getMilliseconds());
    // Ook het volgende uur bekijken: het nieuws kan vóór het hele uur beginnen.
    for (const base of [hourStart, hourStart + 3600e3]) {
      for (const seg of cfg.schedule) {
        if (tLive >= base + seg.from * 1000 && tLive < base + seg.to * 1000) {
          // Bulletin = het hele (of halve) uur waar het bij hoort, op de minuut afgerond.
          const slot = Math.round((base + (seg.slot || 0) * 1000) / 60e3) * 60e3;
          if (seg.kind === "news" && !newsNow(tLive, base)) return null;
          return { kind: seg.kind, slot };
        }
      }
    }
    return null;
  }

  // Is het binnen het nieuwsvenster ook echt nieuws, of (nog) reclame of gepraat? In dat venster zit
  // vaak een STER-blok vóór het nieuws en nog een erna (gemeten 25-12, zie CLAUDE.md). Daarom:
  //  - het nieuws begint na de eindjingle van het blok ervoor en duurt hoogstens cfg.news.maxSec;
  //  - na een startjingle is het reclame, en daarna komt er geen nieuws meer;
  //  - nog geen jingle gehoord? Dan vóór cfg.news.fallbackSec nog geen nieuws, daarna wel (er zijn uren
  //    zonder reclame vóór het nieuws).
  //  - pas gestart na cfg.news.listenBySec? Dan kan het blok na het nieuws al bezig zijn, en de startjingle
  //    is dan gemist: geen nieuws (tot v15 heette dat stuk reclame "Nieuws" en stond het hard);
  //  - luistert de herkenning helemaal niet mee, dan alleen het stuk dat zeker nieuws is (cfg.news.blindToSec).
  function newsNow(tLive, base) {
    const n = cfg.news;
    const from = base - n.blockBeforeSec * 1000;
    const seen = marks.filter((m) => m.at >= from);
    // Een eindjingle hoort bij het blok vóór het nieuws, tenzij dat blok pas na het hele uur begon.
    const late = seen.find((m) => m.role === "start" && m.at > base + n.fallbackSec * 1000);
    const end = seen.find((m) => m.role === "end" && m.at < base + n.endBeforeSec * 1000 && !(late && late.at < m.at));
    if (end) return tLive < end.at + n.maxSec * 1000 && !seen.some((m) => m.role === "start" && m.at > end.at);
    if (seen.some((m) => m.role === "start")) return false;
    if (tLive < base + n.fallbackSec * 1000) return false;
    const listening = webAudioOk && (detectorState === "actief" || detectorState === "laden");
    // Vroeg genoeg begonnen met luisteren: dan was de startjingle van het blok na het nieuws gehoord.
    if (listening) return detectorSince <= base + n.listenBySec * 1000;
    return tLive < base + n.blindToSec * 1000;
  }

  // Nieuws hoogstens één keer per settings.newsEveryH uur.
  // Per bulletin wordt één keer beslist; een gehoord bulletin wordt onthouden, ook na herladen.
  const NEWS_KEY = "radiofix.lastNews";
  let newsLast = Number(localStorage.getItem(NEWS_KEY)) || 0;
  let newsDecision = null;            // { slot, allowed }
  function newsAllowed(seg) {
    const same = (a, b) => Math.abs(a - b) < 10 * 60e3;
    if (newsDecision && same(newsDecision.slot, seg.slot)) return newsDecision.allowed;
    const every = settings.newsEveryH;
    let allowed;
    if (same(seg.slot, newsLast)) allowed = true;              // zelfde bulletin (pagina herladen)
    else allowed = !newsLast || seg.slot - newsLast >= every * 3600e3 - 15 * 60e3;
    newsDecision = { slot: seg.slot, allowed };
    if (allowed && !same(seg.slot, newsLast)) {
      newsLast = seg.slot;
      localStorage.setItem(NEWS_KEY, String(newsLast));
    }
    log(`Nieuws van ${clock(seg.slot)}: ${allowed ? "hoorbaar" : "zachter (al gehoord om " + clock(newsLast) + ")"}`);
    return allowed;
  }
  function nextNewsText() {
    const every = settings.newsEveryH;
    if (!settings.hear.news) return "Rond het hele uur, met het weer erbij";
    if (every === 1) return "Elk uur, met het weer erbij";
    if (!newsLast) return "Je hoort het eerstvolgende nieuws";
    const next = newsLast + every * 3600e3;
    if (next <= Date.now()) return `Laatst gehoord om ${clock(newsLast)} · volgende bulletin hoor je`;
    return `Gehoord om ${clock(newsLast)} · volgende om ${clock(next)}`;
  }

  // ---------- knoppen ----------
  let adMuteUntil = 0;     // "Stil tot volgende nummer" (maximaal 6 minuten)
  let timedMuteUntil = 0;  // "Stil voor X min"

  function muteForMinutes() {
    timedMuteUntil = Date.now() + settings.muteMin * 60 * 1000;
    overrideUntil = 0;
    update();
  }
  function cancelMutes() {
    timedMuteUntil = 0;
    adMuteUntil = 0;
    overrideUntil = Date.now() + 5 * 60 * 1000;
    log("Toch harder (5 min)");
    update();
  }
  $("muteBtn").addEventListener("click", muteForMinutes);
  $("override").addEventListener("click", cancelMutes);
  $("adBtn").addEventListener("click", () => {
    adMuteUntil = Date.now() + 6 * 60 * 1000;
    overrideUntil = 0;
    update();
  });

  // ---------- beslissen: zachter of niet ----------
  // Wat hoor je nu? Muziek gaat voor alles. Daarna herkende reclame, dan de vaste
  // onderdelen rond het uur (nieuws, weer, verkeer). De rest is DJ en tussendoor.
  function classify() {
    now = computeNow();
    if (playing && sync && sync.state === "spot") return { kind: "ads", spot: true };      // klinkt nog vóór de uitzending
    if (now.kind === "music") {
      adMuteUntil = 0;   // nummer begint: "stil tot volgende nummer" vervalt
      // Herkende reclame vervalt zodra er een (nieuw) nummer begint.
      if (autoAdUntil && now.key !== autoAdTrack) {
        log("Nummer begint: reclame voorbij");
        autoAdUntil = 0;
      }
      return { kind: "music" };
    }
    if (autoAdUntil && Date.now() >= autoAdUntil) {
      log("Geen reclame meer gehoord");
      autoAdUntil = 0;
    }
    // (Arrow: alleen zolang de lijst binnenkomt, want die zegt wanneer het volgende nummer begint.)
    if (playing && Date.now() < autoAdUntil && (cfg.icy || infoFresh())) return { kind: "ads" };
    // NPO meldt geen nummers terwijl er volgens het schema wel een speelt: geluid aan.
    const guess = npoMissing();
    if (guess) return { kind: "dj", unsure: true, guess };
    // Geen verse info (tracklijst al even niet binnen en geen titels uit de stream)? Dan weet de
    // app niet of er een nummer loopt: geluid aan.
    if (playing && !infoFresh()) return { kind: "dj", unsure: true };
    const seg = breakNow() || scheduled();
    if (seg) return seg;
    // Zo lang geen nummer gemeld (alleen als de zender een maxGapSec heeft)? Dan klopt de lijst waarschijnlijk niet meer.
    if (playing && cfg.maxGapSec && newest && heardAt() - newest.end > cfg.maxGapSec * 1000) return { kind: "dj", unsure: true };
    return { kind: "dj" };
  }

  // Weet de app nog wat er speelt? Ja als de tracklijst de laatste 10 s binnenkwam (die vraagt de
  // app elke 3 s), of als de titels uit de stream binnenkomen. Net na het starten krijgt de app
  // 10 s om de eerste info op te halen.
  let playStartedAt = 0;
  function infoFresh() {
    const t = Date.now();
    return t - tracksOkAt < Math.max(10000, cfg.pollMs * 3) || t - playStartedAt < 10000 || icyLive();
  }

  const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  // Hoofdregel: bij twijfel blijft het geluid aan.
  function decide() {
    const c = classify();
    const k = c.kind, label = KINDS[k].label;
    const t = Date.now();
    if (timedMuteUntil > t) return { ...c, duck: true, level: 0, reason: `Stil nog ${mmss(timedMuteUntil - t)}` };
    if (overrideUntil > t) return { ...c, duck: false, reason: `Toch harder, nog ${mmss(overrideUntil - t)}` };
    if (playing && sync && sync.state === "zoeken" && sync.soft) return { ...c, duck: true, reason: "Even luisteren of er eerst reclame komt" };
    if (k === "music") {
      return settings.hear.music ? { ...c, duck: false, reason: "Muziek" } : { ...c, duck: true, reason: "Muziek staat uit" };
    }
    if (adMuteUntil > t) return { ...c, duck: true, reason: "Stil tot het volgende nummer" };
    if (c.unsure) return { ...c, duck: false, reason: c.guess ? "NPO geeft nu geen titels door: geluid blijft aan" : "Geen info over nummers: geluid aan" };
    if (!settings.hear[k]) return { ...c, duck: true, reason: `${label} staat uit` };
    if (k === "news" && playing && !newsAllowed(c)) {
      return { ...c, duck: true, reason: `Nieuws al gehoord om ${clock(newsLast)}` };
    }
    return { ...c, duck: false, reason: label };
  }

  const levelOf = (d) => (d.duck ? d.level ?? settings.duckLevel : 1);
  let lastLogged = "";
  function update() {
    const d = decide();
    const level = levelOf(d);
    if (playing && !pauseTimer) setVolume(level);
    if (playing && d.kind === "music" && now.title && !(now.inMs > 0)) lastSong = { artist: now.artist, title: now.title, at: Date.now() };
    if (notice && Date.now() > notice.until) notice = null;
    if (playing) {
      const key = `${d.kind}|${d.duck}|${!!d.unsure}`;
      if (key !== lastLogged) {
        lastLogged = key;
        const why = d.kind === "music" && now.src ? ` (${now.src})` : d.guess ? " (NPO meldt geen nummers)" : d.unsure ? " (geen info)" : "";
        log(`Nu: ${KINDS[d.kind].label}${why} · ${d.duck ? (level === 0 ? "stil" : "zacht") : "normaal volume"}`);
      }
    } else lastLogged = "";

    // "Nu"-kaart
    const hero = $("hero");
    const guess = d.guess;             // geschat nummer uit het schema (npoMissing)
    hero.dataset.kind = !playing ? "idle" : guess ? "music" : d.kind;
    hero.classList.toggle("playing", playing);
    hero.classList.toggle("ducked", playing && d.duck);
    // Nog niet aan het luisteren: laten zien welk nummer er nu op de radio is (dat hoor je als je op afspelen tikt).
    const idleSong = !playing && d.kind === "music";
    $("kindIcon").setAttribute("href", "#" + (guess ? "i-music" : playing || idleSong ? KINDS[d.kind].icon : "i-radio"));
    $("kindText").textContent = guess ? "Waarschijnlijk nu" : playing ? KINDS[d.kind].label : idleSong ? cfg.nowLabel : "Radio";
    $("volBadge").hidden = !playing;
    $("volIcon").setAttribute("href", !d.duck ? "#i-vol" : level === 0 ? "#i-vol-off" : "#i-vol-low");
    $("volText").textContent = !d.duck ? "Normaal" : level === 0 ? "Stil" : "Zachter";
    $("playIcon").setAttribute("href", playing && !pauseTimer ? "#i-pause" : "#i-play");
    $("play").setAttribute("aria-label", playing ? "Pauze" : "Afspelen");

    let title, artist;
    if (guess) { title = guess.title; artist = guess.artist; }
    else if (d.kind === "music") { title = now.title || "Muziek"; artist = now.artist; }
    else if (!playing) {
      title = cfg.name;
      artist = programme ? programme.name + (programme.presenters ? ` met ${programme.presenters}` : "")
        : tracksOkAt || tracksFailing ? "Live radio" : "Kijken wat er speelt…";
    }
    else if (d.kind === "dj") { title = programme ? programme.name : cfg.name; artist = programme && programme.presenters ? `met ${programme.presenters}` : d.unsure ? "Live radio" : "Tussen de nummers"; }
    else if (d.kind === "news") { title = "Nieuws"; artist = cfg.newsBy; }
    else if (d.kind === "weather") { title = "Het weer"; artist = "Weerbericht"; }
    else if (d.kind === "traffic") { title = "Verkeer"; artist = "Files en flitsers"; }
    else { title = "Reclame"; artist = d.spot ? "Vooraf, hierna begint de radio" : cfg.adsBy; }
    $("title").textContent = title;
    $("artist").textContent = artist || "";
    let status = d.reason;
    if (!playing) status = starting ? "Verbinden…" : "Tik op afspelen om te luisteren";
    else if (!d.duck && d.reason === KINDS[d.kind].label) {
      // Staat aan: iets nuttigers laten zien dan nog een keer de naam.
      if (d.kind === "music") status = programme ? programme.name + (programme.presenters ? ` · ${programme.presenters}` : "") : cfg.name;
      else if (d.kind === "news" && settings.newsEveryH > 1 && newsLast) status = `Hierna weer nieuws om ${clock(newsLast + settings.newsEveryH * 3600e3)}`;
      else status = `${KINDS[d.kind].label} staat aan`;
    }
    $("statusText").textContent = notice && playing ? notice.text : status;

    // Knoppen
    $("override").hidden = !(playing && d.duck);
    $("adBtn").hidden = !playing || d.duck || d.kind === "music";
    $("muteBtn").hidden = !playing || timedMuteUntil > Date.now();
    $("muteBtn").textContent = `Stil voor ${settings.muteMin} min`;

    // Onderdelen: aan/uit en wat er nu speelt
    for (const el of document.querySelectorAll(".cat[data-cat]")) {
      const k = el.dataset.cat;
      el.classList.toggle("is-on", !!settings.hear[k]);
      el.classList.toggle("on-air", playing && d.kind === k);
    }
    renderSummary();
    $("newsExtra").classList.toggle("off", !settings.hear.news);
    $("newsInfo").textContent = nextNewsText();
    $("offWord").textContent = settings.duckLevel === 0 ? "stil" : settings.duckLevel <= 0.1 ? "heel zacht" : "zachter";

    $("detectorInfo").textContent = !cfg.learnAds ? "Volgens de lijst van Arrow"
      : detectorState === "actief" && playing ? `Herkenning actief · ${learned.length} reclames geleerd`
      : detectorState === "laden" ? "Herkenning start…"
      : detectorState === "niet beschikbaar" || (playing && !webAudioOk) ? "Automatisch herkennen lukt niet op dit toestel"
      : `Herkend aan het STER-geluid${learned.length ? ` · ${learned.length} geleerd` : ""}`;

    $("scores").textContent = detectorState === "actief" && playing ? peaksText() : "";

    // Meldingsbalk: alleen bijwerken als er iets verandert (geen geflikker elke seconde).
    if ("mediaSession" in navigator) {
      const meta = {
        title: d.kind === "music" ? (now.title || cfg.name) : title,
        artist: guess ? guess.artist : d.kind === "music" ? (now.artist || "") : (d.duck ? d.reason.replace(/,? nog \d+:\d+$/, "") : (programme ? programme.name : cfg.name)),
      };
      if (notice && playing) meta.artist = notice.text;
      const key = JSON.stringify(meta);
      if (key !== lastMeta) {
        lastMeta = key;
        navigator.mediaSession.metadata = new MediaMetadata({
          ...meta, album: "Radio Fix",
          artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }],
        });
      }
    }

    // Voor nummers.js (en top2000.js, als die aanstaat): alleen laten weten wat er speelt. Er komt niets terug.
    // (heardAt: bij Arrow loop je ~45 s verder achter dan bij Radio 2; een nummer dat je nog niet hoorde is geen vorig nummer)
    const past = { station: settings.station, played, heardAt: Date.now() - stallMs() - (cfg.heardAfterSec - base.heardAfterSec) * 1000 };
    window.dispatchEvent(new CustomEvent("radiofix:now", { detail: guess
      ? { ...past, playing, kind: "music", title: guess.title, artist: guess.artist, nr: guess.nr, inMs: 0, guess: true }
      : { ...past, playing, kind: d.kind, title: now.title || "", artist: now.artist || "", nr: now.nr || 0, inMs: playing ? now.inMs || 0 : 0, guess: false } }));
  }
  let lastMeta = "";

  // "Wat je hoort", in gewone woorden: "Muziek, nieuws (1× per 2 uur), weer en verkeer".
  const SUM_WORDS = { music: "muziek", news: "nieuws", weather: "weer", traffic: "verkeer", dj: "DJ", ads: "reclame" };
  function listNl(words) {
    const t = words.length > 1 ? words.slice(0, -1).join(", ") + " en " + words[words.length - 1] : words.join("");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function renderSummary() {
    const on = [], off = [];
    for (const k of cfg.kinds) {
      let w = SUM_WORDS[k];
      if (k === "news" && settings.hear.news && settings.newsEveryH > 1) w += ` (1× per ${settings.newsEveryH} uur)`;
      (settings.hear[k] ? on : off).push(w);
    }
    $("sumOn").textContent = on.length ? listNl(on) : "Niets";
    $("sumOffRow").hidden = !off.length;
    $("sumOff").textContent = listNl(off);
    $("sumOffWord").textContent = settings.duckLevel === 0 ? "Stil" : settings.duckLevel <= 0.1 ? "Heel zacht" : "Zachter";
  }

  // Live scores in het logboek: handig om te zien of de herkenning meeluistert.
  function peaksText() {
    const pct = (v) => `${Math.max(0, Math.round((v || 0) * 100))}%`;
    const parts = builtin().map((j) => `${j.short || j.label} ${pct(lastPeaks[j.id])}`);
    if (learned.length) parts.push(`geleerd ${pct(lastPeaks.learned)}`);
    return "Nu gemeten: " + parts.join(" · ");
  }

  // ---------- zender kiezen ----------
  // Speelt de radio, dan gaat de nieuwe zender meteen aan. Alles wat we van de vorige zender wisten wordt vergeten.
  function setStation(id) {
    if (id === settings.station) return;
    const wasPlaying = playing;
    if (playing) stop();
    if (starting) {                    // nog aan het verbinden: afbreken, start() begint daarna met de nieuwe zender
      switched = true;
      if (player) player.stop();
      else { currentAudio.removeAttribute("src"); currentAudio.load(); }
    }
    settings.station = id;
    saveSettings();
    cfg = { ...base, ...base.stations[id] };
    trackMap.clear();
    tracks = []; played = []; breaks = []; newest = null; programme = null; marks = [];
    tracksOkAt = autoAdUntil = adMuteUntil = timedMuteUntil = overrideUntil = 0;
    tracksFailing = tracksBusy = false;
    newsDecision = lastSong = notice = null;
    dropDetector();
    applyLeveler();
    showStation();
    log(`Zender: ${cfg.name}`);
    if (wasPlaying) start(); else pollNowPlaying();
    pollProgramme();
    update();
  }
  function showStation() {
    document.body.dataset.station = settings.station;
    $("stationName").textContent = cfg.name;
    $("programme").textContent = "";
    for (const r of document.querySelectorAll('input[name="station"]')) r.checked = r.value === settings.station;
  }
  for (const r of document.querySelectorAll('input[name="station"]')) {
    r.addEventListener("change", () => { if (r.checked) setStation(r.value); });
  }
  showStation();

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", () => (pauseTimer ? pressPause() : start()));
    navigator.mediaSession.setActionHandler("pause", () => pressPause());
    navigator.mediaSession.setActionHandler("stop", () => stop());
    // Sneltoetsen in de meldingsbalk, op het vergrendelscherm en op je koptelefoon:
    // 'volgende' = nummer bewaren (ook tot 20 s na het eind), anders stil voor X minuten; 'vorige' = weer harder.
    try {
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        if (!playing || !saveSong(now.kind === "music" ? 180e3 : 20e3)) muteForMinutes();
      });
    } catch {}
    try { navigator.mediaSession.setActionHandler("previoustrack", () => cancelMutes()); } catch {}
  }

  setInterval(() => { watchConnection(); syncTick(); update(); checkSignal(); }, 1000);
  // De decoder alvast ophalen, zodat afspelen na de tik meteen begint.
  if (wantOwn()) window.RadioSpeler.loadDecoder().catch((err) => console.warn(err));
  // Tracklijst alleen vaak ophalen als de radio speelt. Nog niet aan het luisteren: rustiger, en alleen als de
  // pagina in beeld is, zodat er steeds staat wat er nu op de radio is.
  const idleInView = () => !playing && document.visibilityState === "visible";
  setInterval(() => {
    const every = playing ? cfg.pollMs : idleInView() ? cfg.idlePollMs : Infinity;
    if (Date.now() - polledAt >= every - 500) pollNowPlaying();
  }, 1000);
  document.addEventListener("visibilitychange", () => { if (idleInView()) { pollNowPlaying(); pollProgramme(); } });
  setInterval(pollProgramme, 60 * 1000);
  pollNowPlaying();
  pollProgramme();
  update();

  // Top 2000: eigen map, alleen als hij in config.js aanstaat (top2000/LEESMIJ.md).
  if (base.top2000) {
    const s = document.createElement("script");
    s.src = `top2000/start.js?v=${base.assetVersion}`;
    document.head.append(s);
  } else {
    for (const k of ["radiofix.top2000", "radiofix.top2000.jaren", "radiofix.mijntop"]) localStorage.removeItem(k);   // wat de telefoon van de vorige keer bewaarde
  }

  if ("serviceWorker" in navigator) {
    // Nieuwe versie (v19): een app op het startscherm blijft vaak dagen openstaan en liet dan nog de oude versie zien.
    // Daarom bij terugkomst kijken of er een nieuwe is, en die laden zodra de radio niet speelt.
    const renew = async () => {
      if (playing || starting || document.visibilityState !== "visible" || !navigator.serviceWorker.controller) return;
      const names = await caches.keys();
      const newer = names.some((n) => Number((/^radiofix-v(\d+)$/.exec(n) || [])[1]) > cfg.assetVersion);
      if (newer && !playing && !starting) location.reload();
    };
    navigator.serviceWorker.register("sw.js").then((reg) => {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") { reg.update().catch(() => {}); renew().catch(() => {}); }
      });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => renew().catch(() => {}));
    // De oude versie in stabiel/ bestaat niet meer (v10): haar service worker afmelden.
    const oldScope = new URL("stabiel/", location.href).href;
    navigator.serviceWorker.getRegistrations()
      .then((regs) => regs.forEach((r) => { if (r.scope === oldScope) r.unregister(); }))
      .catch(() => {});
  }
})();
