(() => {
  "use strict";

  const cfg = window.RADIO_CONFIG;
  const $ = (id) => document.getElementById(id);
  let currentAudio = $("audio");

  // ---------- instellingen ----------
  const SETTINGS_KEY = "radiofix.settings";
  const settings = Object.assign(
    { duckNews: true, duckLevel: 0.1, leveler: true, muteMin: 3 },
    JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
  );
  const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

  $("duckNews").checked = settings.duckNews;
  $("duckLevel").value = String(settings.duckLevel);
  $("leveler").checked = settings.leveler;

  for (const id of ["duckNews", "leveler"]) {
    $(id).addEventListener("change", (e) => {
      settings[id] = e.target.checked;
      saveSettings();
      if (id === "leveler") applyLeveler();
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

  // Wat hoor je op dit moment (rekening houdend met de vertraging van de stream)?
  function computeNow() {
    const heard = Date.now() - cfg.streamDelaySec * 1000;
    const m = cfg.songMarginSec * 1000;
    const t = tracks.find((t) => heard >= t.start - m && heard <= t.end + m);
    if (t) return { kind: "music", title: t.title, artist: t.artist };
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
