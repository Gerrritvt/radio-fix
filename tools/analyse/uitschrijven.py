# Transcribeert alle stukken buiten nummers (met marge) tussen t0 en t1 (audio-seconden).
import sys, json, subprocess, numpy as np, sherpa_onnx, datetime as dt
from zoneinfo import ZoneInfo
R, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
DELAY, MARG = 8, 12
import os
M = os.environ.get("WHISPER_DIR", "models/sherpa-onnx-whisper-small") + "/small-"
rec = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=M+"encoder.int8.onnx", decoder=M+"decoder.int8.onnx",
        tokens=M+"tokens.txt", language="nl", task="transcribe", num_threads=4)
J = json.load(open(R + "/songs.json")); C = J["C"]
songs = [(s + DELAY + MARG, e + DELAY - MARG) for s, e, n in J["songs"]]
def in_song(a, b): return any(a >= s and b <= e for s, e in songs)
pcm = subprocess.run(["ffmpeg", "-v", "quiet", "-ss", str(t0), "-t", str(t1 - t0), "-i", R + "/stream.mp3",
        "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True).stdout
x = np.frombuffer(pcm, np.float32)
W = 8
for i in range(0, len(x) // 16000 - W + 1, W):
    ts = t0 + i
    if in_song(ts, ts + W): continue
    seg = x[i*16000:(i+W)*16000]
    s = rec.create_stream(); s.accept_waveform(16000, seg); rec.decode_stream(s)
    db = 20*np.log10(np.sqrt(np.mean(seg**2))+1e-9)
    print(f"{dt.datetime.fromtimestamp(C+ts, ZoneInfo('Europe/Amsterdam')).strftime('%H:%M:%S')} ({ts:6.0f}) {db:5.1f}dB  {s.result.text.strip()}", flush=True)
