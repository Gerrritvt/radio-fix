// Draait detector-worklet.js precies zoals in de browser, maar dan op een opname.
// Gebruik: ffmpeg -i opname.mp3 -ac 2 -ar 48000 -f f32le - | node tools/simulate.js 48000 [startsec]
// Print elke melding ("hit") met de tijd in de opname.
const path = require("path");
if (process.env.FLOOR !== undefined) globalThis.DETECTOR_FLOOR = Number(process.env.FLOOR);
const sr = Number(process.argv[2]), offset = Number(process.argv[3] || 0);
globalThis.window = globalThis;
require(path.join(__dirname, "../jingles.js"));
globalThis.DetectorCore = require(path.join(__dirname, "../detector-core.js"));
let Proc = null;
globalThis.sampleRate = sr;
globalThis.currentTime = 0;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => onMsg(m) }; } };
globalThis.registerProcessor = (name, cls) => { Proc = cls; };
require(path.join(__dirname, "../detector-worklet.js"));
const templates = window.RADIO_JINGLES.templates.map(({ id, role, threshold, frames }) => ({ id, role, threshold, frames }));
const proc = new Proc({ processorOptions: { templates, learnThreshold: Number(process.env.LEARN_THR || 0.8) } });
const fmt = (s) => { s += offset; const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")} (${s.toFixed(2)}s)`; };
function onMsg(m) {
  if (m.type === "hit") console.log(`${fmt(m.time)}  ${m.role.padEnd(7)} ${m.id}  ${m.score.toFixed(3)}`);
  if (m.type === "learned") console.log(`${fmt(m.time)}  GELEERD ${m.template.id}`);
}
let rest = Buffer.alloc(0), n = 0;
const L = new Float32Array(128), R = new Float32Array(128);
process.stdin.on("data", (chunk) => {
  const b = Buffer.concat([rest, chunk]);
  const frames = Math.floor(b.length / 8 / 128);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < 128; i++) {
      L[i] = b.readFloatLE((f * 128 + i) * 8);
      R[i] = b.readFloatLE((f * 128 + i) * 8 + 4);
    }
    globalThis.currentTime = n / sr;
    proc.process([[L, R]], [[new Float32Array(128)]]);
    n += 128;
  }
  rest = b.subarray(frames * 128 * 8);
});
