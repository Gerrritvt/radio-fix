// Kern van de jingle-herkenning. Draait in de AudioWorklet (detector-worklet.js)
// en ook in Node voor analyse en tests (zie tools/).
//
// Werking in het kort:
// 1. Het geluid wordt in stukjes van 20 ms (frames) opgedeeld.
// 2. Per frame: energie in 32 frequentiebanden (200-6000 Hz, logaritmisch), in log-schaal.
// 3. Elke jingle is opgeslagen als een reeks van zulke frames (een "vingerafdruk").
// 4. Elke 20 ms vergelijken we de laatste paar seconden met elke vingerafdruk
//    (correlatie, ongevoelig voor volume en toonregeling). Score 1 = identiek, 0 = niets.
(function (root) {
  "use strict";

  const FPS = 50;          // frames per seconde (hop 20 ms)
  const BANDS = 32;
  const FMIN = 200, FMAX = 6000;
  // Ondergrens per band (log10-energie). Zonder ondergrens domineren stiltes (tot -8) de
  // vergelijking: dan lijkt alles met een korte stilte op elkaar. Mediaan van de stream: ~1,8.
  const FLOOR = typeof globalThis !== "undefined" && globalThis.DETECTOR_FLOOR !== undefined ? globalThis.DETECTOR_FLOOR : 0;

  function fftSizeFor(sr) { return sr >= 32000 ? 4096 : 2048; }

  class FeatureExtractor {
    constructor(sr) {
      this.sr = sr;
      this.N = fftSizeFor(sr);
      this.hop = Math.round(sr / FPS);
      this.buf = new Float32Array(this.N);
      this.pos = 0;          // schrijfpositie in ringbuffer
      this.sinceHop = 0;
      this.filled = 0;
      this.win = new Float32Array(this.N);
      for (let i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.N);
      this.re = new Float32Array(this.N);
      this.im = new Float32Array(this.N);
      // bit-reversal en twiddles
      const N = this.N;
      this.rev = new Uint32Array(N);
      const bits = Math.log2(N);
      for (let i = 0; i < N; i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
        this.rev[i] = r;
      }
      this.cos = new Float32Array(N / 2);
      this.sin = new Float32Array(N / 2);
      for (let i = 0; i < N / 2; i++) {
        this.cos[i] = Math.cos((2 * Math.PI * i) / N);
        this.sin[i] = -Math.sin((2 * Math.PI * i) / N);
      }
      // banden: welke FFT-bins horen bij welke band
      const edges = [];
      for (let b = 0; b <= BANDS; b++) edges.push(FMIN * Math.pow(FMAX / FMIN, b / BANDS));
      this.bandLo = new Uint32Array(BANDS);
      this.bandHi = new Uint32Array(BANDS);
      const binHz = sr / N;
      for (let b = 0; b < BANDS; b++) {
        let lo = Math.round(edges[b] / binHz), hi = Math.round(edges[b + 1] / binHz);
        if (hi <= lo) hi = lo + 1;
        this.bandLo[b] = lo; this.bandHi[b] = hi;
      }
      this.frame = new Float32Array(BANDS);
    }

    // samples: Float32Array (mono). onFrame(frame: Float32Array(BANDS)) per 20 ms.
    push(samples, onFrame) {
      const N = this.N;
      for (let i = 0; i < samples.length; i++) {
        this.buf[this.pos] = samples[i];
        this.pos = (this.pos + 1) % N;
        if (this.filled < N) this.filled++;
        if (++this.sinceHop >= this.hop) {
          this.sinceHop = 0;
          if (this.filled >= N) onFrame(this.compute());
        }
      }
    }

    compute() {
      const N = this.N, re = this.re, im = this.im, rev = this.rev;
      // oudste sample staat op this.pos
      for (let i = 0; i < N; i++) {
        const v = this.buf[(this.pos + i) % N] * this.win[i];
        const j = rev[i];
        re[j] = v; im[j] = 0;
      }
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1, step = N / size;
        for (let s = 0; s < N; s += size) {
          for (let k = 0; k < half; k++) {
            const c = this.cos[k * step], d = this.sin[k * step];
            const a = s + k, b = a + half;
            const tr = re[b] * c - im[b] * d;
            const ti = re[b] * d + im[b] * c;
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
      const f = this.frame;
      for (let b = 0; b < BANDS; b++) {
        let e = 0;
        for (let k = this.bandLo[b]; k < this.bandHi[b]; k++) e += re[k] * re[k] + im[k] * im[k];
        f[b] = Math.max(FLOOR, Math.log10(e / (this.bandHi[b] - this.bandLo[b]) + 1e-8));
      }
      return f;
    }
  }

  // Zet een vingerafdruk (L frames x BANDS) klaar voor vergelijken:
  // per band het gemiddelde eraf (volume/toonregeling maakt dan niet uit) en lengte 1.
  function prepareTemplate(frames) {
    const L = frames.length / BANDS;
    const t = Float32Array.from(frames);
    for (let b = 0; b < BANDS; b++) {
      let m = 0;
      for (let i = 0; i < L; i++) m += t[i * BANDS + b];
      m /= L;
      for (let i = 0; i < L; i++) t[i * BANDS + b] -= m;
    }
    let n = 0;
    for (let i = 0; i < t.length; i++) n += t[i] * t[i];
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < t.length; i++) t[i] /= n;
    return { L, data: t };
  }

  // Vergelijkt de binnenkomende frames met alle vingerafdrukken.
  // Slim gerekend: omdat elke vingerafdruk per band gemiddelde 0 heeft, is
  // sum((x - gemiddelde) * t) gelijk aan sum(x * t); de spreiding van het venster
  // houden we per vensterlengte bij met lopende sommen. Zo kost elke extra
  // vingerafdruk alleen L x BANDS vermenigvuldigingen per frame.
  const HIST = 512;   // max. lengte van een vingerafdruk: ~10 s

  class Matcher {
    // templates: [{ id, frames: number[] (L*BANDS), threshold, every? }]
    constructor(templates) {
      this.hist = new Float32Array(HIST * BANDS);
      this.count = 0;
      this.groups = new Map();       // L -> { L, s1, s2, list: [] }
      this.added = 0;
      for (const t of templates || []) this.add(t);
    }

    add(t) {
      // every > 1: maar 1 op de 'every' frames testen, verspreid over de frames (phase).
      const p = Object.assign({ every: 1 }, t, prepareTemplate(t.frames));
      p.phase = this.added++ % p.every;
      if (p.L < 2 || p.L > HIST) return null;
      let g = this.groups.get(p.L);
      if (!g) {
        g = { L: p.L, s1: new Float64Array(BANDS), s2: new Float64Array(BANDS), list: [] };
        this.recompute(g);
        this.groups.set(p.L, g);
      }
      g.list.push(p);
      return p;
    }

    remove(id) {
      for (const [L, g] of this.groups) {
        g.list = g.list.filter((t) => t.id !== id);
        if (!g.list.length) this.groups.delete(L);
      }
    }

    has(id) {
      for (const g of this.groups.values()) if (g.list.some((t) => t.id === id)) return true;
      return false;
    }

    recompute(g) {
      g.s1.fill(0); g.s2.fill(0);
      const n = Math.min(g.L, this.count);
      for (let i = 0; i < n; i++) {
        const o = ((this.count - 1 - i) % HIST) * BANDS;
        for (let b = 0; b < BANDS; b++) { const v = this.hist[o + b]; g.s1[b] += v; g.s2[b] += v * v; }
      }
    }

    // Voeg een frame toe; geeft de scores (correlatie, -1..1) van de geteste vingerafdrukken.
    push(frame) {
      const B = BANDS, H = HIST, hist = this.hist;
      const slot = this.count % H;
      const exact = (this.count + 1) % 1000 === 0;   // af en toe opnieuw optellen tegen afrondfouten
      // eerst het frame dat uit elk venster valt (index count - L) eraf halen
      if (!exact) {
        for (const g of this.groups.values()) {
          if (this.count < g.L) continue;
          const o = ((this.count - g.L) % H) * B;
          for (let b = 0; b < B; b++) { const v = hist[o + b]; g.s1[b] -= v; g.s2[b] -= v * v; }
        }
      }
      hist.set(frame, slot * B);
      this.count++;
      for (const g of this.groups.values()) {
        if (exact) this.recompute(g);
        else for (let b = 0; b < B; b++) { const v = frame[b]; g.s1[b] += v; g.s2[b] += v * v; }
      }
      const scores = {};
      for (const g of this.groups.values()) {
        const L = g.L;
        if (this.count < L) continue;
        let varSum = 0;
        for (let b = 0; b < B; b++) varSum += g.s2[b] - (g.s1[b] * g.s1[b]) / L;
        if (!(varSum > 1e-9)) continue;
        const inv = 1 / Math.sqrt(varSum);
        const first = this.count - L;
        for (const t of g.list) {
          if (t.every > 1 && (this.count + t.phase) % t.every) continue;
          const d = t.data;
          let dot = 0;
          for (let i = 0; i < L; i++) {
            const o = ((first + i) % H) * B, to = i * B;
            for (let b = 0; b < B; b++) dot += hist[o + b] * d[to + b];
          }
          scores[t.id] = dot * inv;
        }
      }
      return scores;
    }

    // Laatste n frames (oudste eerst), bijv. om een reclame te leren.
    recent(n, skip = 0) {
      const out = new Float32Array(n * BANDS);
      const first = this.count - skip - n;
      if (first < 0 || n + skip > HIST) return null;
      for (let i = 0; i < n; i++) out.set(this.hist.subarray(((first + i) % HIST) * BANDS, ((first + i) % HIST + 1) * BANDS), i * BANDS);
      return out;
    }
  }

  // Correlatie tussen twee vingerafdrukken van gelijke lengte (zelfde maat als Matcher).
  function similarity(a, b) {
    const pa = prepareTemplate(a).data, pb = prepareTemplate(b).data;
    let d = 0;
    for (let i = 0; i < pa.length; i++) d += pa[i] * pb[i];
    return d;
  }

  const api = { FPS, BANDS, FMIN, FMAX, FLOOR, HIST, FeatureExtractor, Matcher, prepareTemplate, similarity };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DetectorCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
