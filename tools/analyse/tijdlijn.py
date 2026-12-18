# Bouwt een tijdlijn van de opname: nummers (NPO-tracklijst), ICY-titels, luidheid.
import json, sys, subprocess, numpy as np, datetime as dt
from zoneinfo import ZoneInfo
R = sys.argv[1]
AMS = ZoneInfo("Europe/Amsterdam")
tm = [json.loads(l) for l in open(R + "/timemap.jsonl")]
# t_recv - pos/24000 stabiliseert na de burst: dat is de klok van audio-seconde 0
C = np.median([x["t"] - x["pos"] / 24000 for x in tm[len(tm)//4:]])
print("audio sec 0 = ", dt.datetime.fromtimestamp(C, AMS).strftime("%H:%M:%S"))
def a2w(s): return dt.datetime.fromtimestamp(C + s, AMS).strftime("%H:%M:%S")
tracks = {}
for l in open(R + "/tracks.jsonl"):
    d = json.loads(l)
    for t in d.get("data", []):
        tracks[t["startdatetime"]] = t
def npo(s): return dt.datetime.fromisoformat(s).replace(tzinfo=AMS).timestamp()
songs = sorted((npo(t["startdatetime"]) - C, npo(t["enddatetime"]) - C, t["artist"] + " - " + t["title"]) for t in tracks.values())
json.dump({"C": C, "songs": songs}, open(R + "/songs.json", "w"))
for s, e, n in songs: print(f"SONG {a2w(s)}-{a2w(e)} ({s:7.0f}-{e:7.0f})  {n}")
for l in open(R + "/meta.jsonl"):
    d = json.loads(l); print(f"ICY  {a2w(d['pos']/24000)} ({d['pos']/24000:7.0f})  {d['m']}")
