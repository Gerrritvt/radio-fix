(() => {
  "use strict";

  const cfg = window.RADIO_CONFIG;
  const $ = (id) => document.getElementById(id);
  let currentAudio = $("audio");

  // ---------- instellingen ----------
  const SETTINGS_KEY = "radiofix.settings";
  const settings = Object.assign(
    { duckNews: true, duckAds: true, duckLevel: 0.1, leveler: true },
    JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
  );
  const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

  $("duckNews").checked = settings.duckNews;
  $("duckAds").checked = settings.duckAds;
  $("duckLevel").value = String(settings.duckLevel);
  $("leveler").checked = settings.leveler;

  for (const id of ["duckNews", "duckAds", "leveler"]) {
    $(id).addEventListener("change", (e) => {
      settings[id] = e.target.checked;
      saveSettings();
      if (id === "leveler") applyLeveler();
      update();
    });
  }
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
    overrideUntil = Date.now() + 5 * 60 * 1000;
    update();
  });

  // ---------- wat speelt er nu ----------
  async function pollNowPlaying() {
    if (!cfg.nowPlayingUrl) return;
    try {
      const res = await fetch(cfg.nowPlayingUrl, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      now = window.parseNowPlaying ? window.parseNowPlaying(await res.json()) : now;
    } catch (err) {
      // Geen info = onbekend = geluid blijft aan.
      now = { kind: "unknown", title: "", artist: "" };
    }
    update();
  }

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
    if (Date.now() < overrideUntil) return { duck: false, reason: "Handmatig harder" };
    if (now.kind === "music") return { duck: false, reason: "Muziek" };
    if (now.kind === "dj") return { duck: false, reason: "DJ" };
    if (settings.duckAds && now.kind === "ad") return { duck: true, reason: "Reclame" };
    if (settings.duckNews && now.kind === "news") return { duck: true, reason: "Nieuws" };
    if (settings.duckNews && now.kind === "unknown" && inNewsWindow()) {
      return { duck: true, reason: "Nieuws (rond het hele uur)" };
    }
    return { duck: false, reason: "Live" };
  }

  function update() {
    const { duck, reason } = decide();
    if (playing) setVolume(duck ? settings.duckLevel : 1);

    $("play").textContent = playing ? "■" : "▶";
    $("play").setAttribute("aria-label", playing ? "Stoppen" : "Afspelen");
    $("statusDot").className = "dot" + (playing ? (duck ? " duck" : " ok") : "");
    $("statusText").textContent = playing
      ? (duck ? `Zachter: ${reason}` : reason)
      : "Gestopt";
    $("override").hidden = !(playing && duck);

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
  }

  setInterval(update, 1000);
  setInterval(pollNowPlaying, cfg.pollMs);
  pollNowPlaying();
  update();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
