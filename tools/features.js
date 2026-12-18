// Gebruik: ffmpeg -i opname.mp3 -ac 1 -ar 48000 -f f32le - | node tools/features.js 48000 uit.f32
// Schrijft de frames (50 per seconde, 32 banden, float32) naar uit.f32.
const fs = require("fs");
if (process.env.FLOOR !== undefined) globalThis.DETECTOR_FLOOR = Number(process.env.FLOOR);
const { FeatureExtractor, BANDS } = require("../detector-core.js");
const sr = Number(process.argv[2]), out = fs.openSync(process.argv[3], "w");
const fx = new FeatureExtractor(sr);
let rest = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  const b = Buffer.concat([rest, chunk]);
  const n = Math.floor(b.length / 4);
  rest = b.subarray(n * 4);
  const s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + n * 4));
  const frames = [];
  fx.push(s, (f) => frames.push(Float32Array.from(f)));
  if (frames.length) {
    const all = new Float32Array(frames.length * BANDS);
    frames.forEach((f, i) => all.set(f, i * BANDS));
    fs.writeSync(out, Buffer.from(all.buffer));
  }
});
process.stdin.on("end", () => fs.closeSync(out));
