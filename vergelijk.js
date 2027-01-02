// Hoor je de echte uitzending, of een reclame die de server er voor jou vóór plakt? (v23, alleen zenders met `compare` in config.js)
//
// Arrow geeft wie een tijdje niet luisterde eerst een spot (Kruidvat, 2-1-2027). Die staat niet in de lijst van Arrow, en alles
// erna hoor je zoveel later dan verwacht. Alle verbindingen met de echte uitzending krijgen wel tot op de byte hetzelfde geluid. Dus:
//  1. primer: een korte verbinding vóór het afspelen. Wie net verbonden was krijgt geen spot meer, dus die vangt hem hopelijk op.
//  2. reference: een tweede verbinding, tegelijk met het afspelen. Daarvan worden van elke halve seconde vingerafdrukken gemaakt,
//     die een AudioWorklet (detector-worklet.js) vergelijkt met wat je hoort. Geen gelijkenis = nog geen uitzending.
// Uit een treffer volgt ook precies hoe ver je achterloopt op live. De beslissingen staan in app.js (beginSync).
// Gemeten met 15 min Arrow: dezelfde uitzending scoort 0,93 of hoger, al het andere hooguit 0,80.
(() => {
  "use strict";
  const LEN_SEC = 1, STEP_SEC = 0.5;      // lengte van een vingerafdruk, en om de hoeveel seconden
  const LEAD_SEC = 0.3;                   // aanloop: een stukje MP3 heeft het geluid ervoor nodig om goed te klinken
  const PIECES_SEC = [4, 8, 14, 24];      // zoveel geluid binnen: dat stuk verwerken (het begin eerst), daarna om de PIECE_SEC
  const PIECE_SEC = 5;
  const APART_MS = 800;                   // verbindingen binnen 0,4 s van elkaar beginnen soms op dezelfde byte (gemeten)
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  let seq = 0;

  function join(parts, n) {
    if (parts.length === 1) return parts[0];
    const all = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  }

  // Leest tot ctrl stopt of tot maxMs.
  async function read(url, ctrl, maxMs, onData) {
    const timer = setTimeout(() => ctrl.abort(), maxMs);
    try {
      const res = await fetch(url + "?t=" + Date.now(), { cache: "no-store", signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw new Error("stream gestopt");
        onData(value);
      }
    } finally { clearTimeout(timer); ctrl.abort(); }
  }

  // Lukt zodra de eerste bytes binnen zijn, of na maxMs: afspelen wacht hier nooit lang op.
  function primer(url, maxMs = 1500) {
    const ctrl = new AbortController();
    const p = { at: Date.now(), parts: [], n: 0, stop: () => ctrl.abort() };
    const first = new Promise((ok) => {
      read(url, ctrl, 20000, (v) => { p.parts.push(v); p.n += v.length; ok(); }).catch(ok);
    });
    return Promise.race([first, sleep(maxMs)]).then(() => p);
  }

  // Bij hoeveel bytes vanaf het begin zijn beide verbindingen nog gelijk? De uitzending is altijd een stukje verschoven,
  // dus gelijk = allebei dezelfde spot.
  function samePrefix(p, b) {
    if (!p || !p.n) return 0;
    const a = join(p.parts, p.n), n = Math.min(a.length, b.length);
    p.parts = [a];
    let i = 0;
    while (i < n && a[i] === b[i]) i++;
    return i;
  }

  // Eerste MP3-frame (laag III) vanaf het begin van b: een decoder hoeft dan niet te zoeken.
  function firstFrame(b) {
    const head = (i) => b[i] === 0xff && (b[i + 1] & 0xe6) === 0xe2 && (b[i + 2] & 0xf0) !== 0xf0;
    for (let i = 0; i < Math.min(b.length - 2000, 4000); i++) {
      if (!head(i)) continue;
      for (let len = 90; len < 1450; len++) if (head(i + len) && b[i + len + 1] === b[i + 1] && head(i + 2 * len) + head(i + 2 * len + 1) + head(i + 2 * len - 1)) return i;
    }
    return 0;
  }

  // onPrints([{ id, sec, frames }], totSec): vingerafdrukken; sec = plek in deze verbinding waar het stukje eindigt.
  // onClock(C): live-tijd (ms) van byte 0, zodra de buffer binnen is (zoals bij de ICY-titels in app.js), en als hij nog beter wordt.
  // watch: vingerafdruk (jingles.js) die ook in deze verbinding gezocht wordt; onWatch([sec, ...], totSec) na elk stuk: treffers
  // (plek waar hij eindigt), en tot waar er gezocht is.
  // Stopt bij stop(), of na maxMs. rate = bytes per seconde.
  function reference({ url, ctx, rate, first, maxMs, watch, onPrints, onClock, onWatch, onFail }) {
    const ctrl = new AbortController(), id = ++seq, Core = window.DetectorCore;
    let parts = [], n = 0, C = Infinity, low = Infinity, lowAt = 0, from = 0, piece = 0, clockDone = false, stopped = false, busy = Promise.resolve();
    const finder = watch && new Core.Matcher([{ id: "w", threshold: watch.threshold, frames: watch.frames }]);
    let foundTo = 0, lastFound = -10;
    const fail = (err) => { if (!stopped) { stopped = true; ctrl.abort(); onFail(err); } };

    async function prints(all, a, b) {
      const lead = Math.min(a, LEAD_SEC * rate), cut = all.slice(a - lead, b), skip = firstFrame(cut);
      let same = samePrefix(first, all);
      if (same < rate || same > 30 * rate) same = 0;            // zo lang gelijk: toch op dezelfde byte begonnen
      const buf = await ctx.decodeAudioData(cut.slice(skip).buffer);
      if (stopped) return;
      const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l, mono = new Float32Array(l.length);
      for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) * 0.5;
      const fx = new Core.FeatureExtractor(buf.sampleRate), frames = [];
      fx.push(mono, (f) => frames.push(Float32Array.from(f)));
      // Frame i eindigt op base + i / FPS seconden in deze verbinding.
      const base = (a - lead + skip) / rate + Math.ceil(fx.N / fx.hop) * fx.hop / buf.sampleRate;
      const L = LEN_SEC * Core.FPS, out = [];
      for (let k = a ? Math.round((LEAD_SEC - 0.1) * Core.FPS) : 0; k + L <= frames.length; k += STEP_SEC * Core.FPS) {
        const end = base + (k + L - 1) / Core.FPS;
        if ((end - LEN_SEC) * rate < same) continue;            // de spot zelf telt niet als uitzending
        const o = new Float32Array(L * Core.BANDS);
        for (let i = 0; i < L; i++) o.set(frames[k + i], i * Core.BANDS);
        out.push({ id: `live-${id}-${Math.round(end * 100)}`, sec: end, frames: o });
      }
      onPrints(out, b / rate);
      if (!finder) return;
      const found = [];
      frames.forEach((f, i) => {
        const sec = base + i / Core.FPS;
        if (sec <= foundTo + 0.01) return;                      // de aanloop was er al
        foundTo = sec;
        if (finder.push(f).w >= watch.threshold && sec - lastFound > 5) { lastFound = sec; found.push(sec); }
      });
      onWatch(found, b / rate);
    }

    const begin = first ? Math.max(0, first.at + APART_MS - Date.now()) : 0;
    sleep(begin).then(() => stopped || read(url, ctrl, maxMs, (v) => {
      const t = Date.now();
      parts.push(v); n += v.length;
      // Geen byte komt binnen vóór hij gemaakt is, dus C = kleinste (aankomst - p/rate).
      const c = t - (n / rate) * 1000, better = clockDone && c < C - 50;
      if (c < low - 50) { low = c; lowAt = t; }
      C = Math.min(C, c);
      for (;;) {
        const to = (PIECES_SEC[piece] || PIECES_SEC[PIECES_SEC.length - 1] + (piece - PIECES_SEC.length + 1) * PIECE_SEC) * rate;
        if (n < to) break;
        const all = join(parts, n), a = from;
        parts = [all]; from = to; piece++;
        busy = busy.then(() => stopped || prints(all, a, to));
        busy.catch(fail);
      }
      // De buffer is binnen als er 2,5 s lang niets sneller dan in het echte tempo aankomt.
      if (better || (!clockDone && t - lowAt > 2500 && n > 8 * rate)) { clockDone = true; onClock(C); }
    })).catch(fail);
    return { stop: () => { stopped = true; ctrl.abort(); } };
  }

  window.RadioVergelijk = { primer, reference };
})();
