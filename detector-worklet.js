// AudioWorklet: luistert mee met de stream (vóór de volumeknop) en meldt herkende jingles.
// Laadt na detector-core.js (dezelfde AudioWorkletGlobalScope, via globalThis.DetectorCore).
//
// Rollen van vingerafdrukken:
//   "sep"     STER-tussengeluid (tussen twee reclames)       -> reclame
//   "start"   STER-startjingle (begin van het blok na het nieuws) -> reclame
//   "end"     STER-eindjingle (einde van het blok)            -> geen reclame meer
//   "learned" begin van een reclame die we eerder hoorden     -> reclame
//
// Start- en eindjingle lijken op elkaar (gemeten 25-12: de juiste scoort 0,96 of hoger, de andere
// ~0,7). Daarom beslist de hoogste score: na de eerste treffer nog PICK_FRAMES wachten.
//
// Leren: na een tussengeluid begint een reclame. Komt binnen 5-75 s weer een
// tussengeluid, dan was het zeker een reclame, en onthouden we de eerste seconden ervan. Begint een blok later met die reclame, dan herkennen we
// hem meteen (er is geen jingle aan het begin van een blok).
/* global DetectorCore, sampleRate, currentTime */
const FPS = DetectorCore.FPS;
const LEARN_FRAMES = 2 * FPS;          // 2 s per geleerde reclame
const LEARN_SKIP = 10;                 // 0,2 s na de melding van het tussengeluid beginnen
const LEARN_MIN = 5 * FPS, LEARN_MAX = 75 * FPS;
const COOLDOWN_SEC = 5;
const PICK_FRAMES = 25;                // 0,5 s: start of eind? De hoogste score wint

class JingleDetector extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.fx = new DetectorCore.FeatureExtractor(sampleRate);
    this.matcher = new DetectorCore.Matcher([]);
    this.meta = {};                    // id -> { role, threshold }
    this.learnThreshold = o.learnThreshold || 0.75;
    this.learnEnabled = o.learn !== false;
    for (const t of o.templates || []) this.addTemplate(t);
    this.mono = new Float32Array(128);
    this.frameNo = 0;
    this.lastHit = {};
    this.peak = {};
    this.lastStats = 0;
    this.pick = null;                  // { until: frameNo, id, score }: start- of eindjingle in beeld
    this.pending = null;               // { start: frameNo, frames: Float32Array | null }
    this.onFrame = this.onFrame.bind(this);
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  addTemplate(t) {
    const added = this.matcher.add({
      id: t.id, threshold: t.threshold, frames: t.frames,
      every: t.role === "learned" ? 3 : 1,      // geleerde reclames om beurten: scheelt rekenwerk
    });
    if (added) this.meta[t.id] = { role: t.role, threshold: t.threshold };
  }

  onMessage(m) {
    if (m.type === "add") this.addTemplate(m.template);
    else if (m.type === "forget") {
      for (const id of Object.keys(this.meta)) {
        if (this.meta[id].role === "learned") { this.matcher.remove(id); delete this.meta[id]; }
      }
    } else if (m.type === "remove") { this.matcher.remove(m.id); delete this.meta[m.id]; }
    else if (m.type === "learn") this.learnEnabled = !!m.enabled;
  }

  process(inputs) {
    const inp = inputs[0];
    if (inp && inp.length) {
      const l = inp[0], r = inp[1] || inp[0];
      if (this.mono.length !== l.length) this.mono = new Float32Array(l.length);
      for (let i = 0; i < l.length; i++) this.mono[i] = (l[i] + r[i]) * 0.5;
      this.fx.push(this.mono, this.onFrame);
    }
    return true;   // uitgang blijft stil
  }

  onFrame(frame) {
    const scores = this.matcher.push(frame);
    this.frameNo++;
    let learnedPeak = -1;
    for (const id in scores) {
      const s = scores[id], m = this.meta[id];
      if (!m) continue;
      if (m.role === "learned") { if (s > learnedPeak) learnedPeak = s; }
      else if (!(this.peak[id] >= s)) this.peak[id] = s;
      if (s < m.threshold) continue;
      if (m.role === "start" || m.role === "end") {
        if (this.pick) { if (s > this.pick.score) { this.pick.id = id; this.pick.score = s; } }
        else if (currentTime - (this.lastHit.block ?? -1e9) >= COOLDOWN_SEC) this.pick = { until: this.frameNo + PICK_FRAMES, id, score: s };
        continue;
      }
      if (currentTime - (this.lastHit[id] ?? -1e9) < COOLDOWN_SEC) continue;
      this.lastHit[id] = currentTime;
      this.port.postMessage({ type: "hit", id, role: m.role, score: s, time: currentTime });
      if (m.role === "sep") this.marker(m.role);
    }
    if (this.pick && this.frameNo >= this.pick.until) {
      const { id, score } = this.pick, role = this.meta[id].role;
      this.pick = null;
      this.lastHit.block = currentTime;
      this.port.postMessage({ type: "hit", id, role, score, time: currentTime });
      this.marker(role);
    }
    if (learnedPeak > -1 && !(this.peak.learned >= learnedPeak)) this.peak.learned = learnedPeak;

    // Begin van de reclame na een tussengeluid vastleggen.
    const p = this.pending;
    if (p && !p.frames && this.frameNo >= p.start + LEARN_FRAMES) {
      p.frames = this.matcher.recent(LEARN_FRAMES, this.frameNo - (p.start + LEARN_FRAMES));
    }
    if (p && this.frameNo - p.start > LEARN_MAX) this.pending = null;

    if (currentTime - this.lastStats >= 1) {
      this.lastStats = currentTime;
      this.port.postMessage({ type: "stats", peak: this.peak, time: currentTime });
      this.peak = {};
    }
  }

  // Een STER-markering gehoord: bevestig de vorige kandidaat en begin eventueel een nieuwe.
  // Alleen een volgend tussengeluid bevestigt: na het laatste tussengeluid van een blok komt soms
  // geen reclame meer maar de DJ, die door de eindjingle heen praat (gemeten 18-12 om 17:02).
  marker(role) {
    const p = this.pending;
    if (role === "sep" && p && p.frames) {
      const len = this.frameNo - p.start;
      if (len >= LEARN_MIN && len <= LEARN_MAX) this.learn(p.frames);
    }
    this.pending = role === "sep" && this.learnEnabled ? { start: this.frameNo + LEARN_SKIP, frames: null } : null;
  }

  learn(frames) {
    // Bijna geen variatie (stilte)? Niet leren.
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < frames.length; i++) { if (frames[i] < mn) mn = frames[i]; if (frames[i] > mx) mx = frames[i]; }
    if (mx - mn < 1) return;
    // Al bekend? Dan niet nog een keer.
    for (const g of this.matcher.groups.values()) {
      if (g.L !== LEARN_FRAMES) continue;
      for (const t of g.list) {
        if (this.meta[t.id] && this.meta[t.id].role === "learned" && DetectorCore.similarity(t.frames, frames) >= 0.7) return;
      }
    }
    const id = "ad-" + Math.round(currentTime * 1000).toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36);
    const tpl = { id, role: "learned", threshold: this.learnThreshold, frames: Array.from(frames) };
    this.addTemplate(tpl);
    this.port.postMessage({ type: "learned", template: tpl, time: currentTime });
  }
}
registerProcessor("jingle-detector", JingleDetector);
