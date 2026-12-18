import ssl, urllib.request, time, json, threading, sys, os
CA = "/root/.ccr/ca-bundle.crt"
ctx = ssl.create_default_context(cafile=CA)
OUT = sys.argv[1]; DUR = float(sys.argv[2])
t_end = time.time() + DUR
def tracks():
    seen = {}
    with open(OUT + "/tracks.jsonl", "a") as f:
        while time.time() < t_end:
            try:
                r = urllib.request.urlopen("https://www.nporadio2.nl/api/tracks", context=ctx, timeout=15)
                d = json.load(r)
                f.write(json.dumps({"t": time.time(), "data": d.get("data", [])[:3]}) + "\n"); f.flush()
            except Exception as e:
                f.write(json.dumps({"t": time.time(), "err": str(e)}) + "\n"); f.flush()
            time.sleep(10)
def info():
    with open(OUT + "/info.jsonl", "a") as f:
        while time.time() < t_end:
            try:
                r = urllib.request.urlopen("https://www.nporadio2.nl/api/miniplayer/info?channel=npo-radio-2", context=ctx, timeout=15)
                f.write(json.dumps({"t": time.time(), "d": json.load(r)}) + "\n"); f.flush()
            except Exception as e:
                f.write(json.dumps({"t": time.time(), "err": str(e)}) + "\n"); f.flush()
            time.sleep(60)
threading.Thread(target=tracks, daemon=True).start()
threading.Thread(target=info, daemon=True).start()
req = urllib.request.Request("https://icecast.omroep.nl/radio2-bb-mp3", headers={"Icy-MetaData": "1", "User-Agent": "Mozilla/5.0"})
r = urllib.request.urlopen(req, context=ctx, timeout=30)
mi = int(r.headers["icy-metaint"])
audio = open(OUT + "/stream.mp3", "wb"); meta = open(OUT + "/meta.jsonl", "a"); tmap = open(OUT + "/timemap.jsonl", "a")
pos = 0; n = 0
while time.time() < t_end:
    buf = b""
    while len(buf) < mi:
        c = r.read(mi - len(buf))
        if not c: raise SystemExit("eof")
        buf += c
    audio.write(buf); pos += len(buf)
    tmap.write(json.dumps({"t": time.time(), "pos": pos}) + "\n")
    L = r.read(1)[0] * 16
    if L:
        m = b""
        while len(m) < L: m += r.read(L - len(m))
        meta.write(json.dumps({"t": time.time(), "pos": pos, "m": m.rstrip(b"\0").decode("utf-8", "replace")}) + "\n"); meta.flush()
    n += 1
    if n % 10 == 0: audio.flush(); tmap.flush()
audio.close()
