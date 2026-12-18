# Analyse: STER-geluiden vinden en vingerafdrukken maken

Zo zijn de vingerafdrukken in `jingles.js` gemaakt (18-12-2026). Opnieuw doen als STER
ooit een ander tussengeluid of een andere eindjingle gaat gebruiken (in het logboek van de
app zie je dan geen "STER-tussengeluid" meer langskomen).

Benodigd: `python3 -m venv venv && venv/bin/pip install numpy scipy sherpa-onnx`,
plus `ffmpeg` en `node`. Spraakherkenning (alleen voor het zoeken, niet in de app):
`https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.tar.bz2`
uitpakken en `WHISPER_DIR` naar die map laten wijzen.

1. **Opnemen** rond het hele uur (daar zitten de reclameblokken), bijvoorbeeld 50 minuten:
   `python3 opnemen.py rec 3000`. Dat geeft `stream.mp3`, ICY-titels, tijdkoppeling en de tracklijst.
2. **Tijdlijn**: `python3 tijdlijn.py rec` (nummers en titels, in audio-seconden; dit schrijft ook `songs.json`).
3. **Uitschrijven** van alles buiten nummers: `python3 uitschrijven.py rec 0 3000`.
   Reclames zijn goed te herkennen ("korting", "punt nl", merknamen).
4. **Kenmerken** berekenen met precies de code van de app (let op de ondergrens `FLOOR` in
   `detector-core.js`; met de omgevingsvariabele `FLOOR=...` kun je andere waarden proberen):
   `ffmpeg -i rec/stream.mp3 -ac 1 -ar 48000 -f f32le - | node ../features.js 48000 rec.f32`
5. **Herhalingen zoeken** in de reclameblokken (wat komt elders terug?):
   `python3 herhalingen.py rec.f32 0.8 0.8 '[[1590,1760],[1930,2140]]'`.
   Het tussengeluid komt tussen elke twee reclames terug; de eindjingle aan het eind van elk blok.
6. **Testen** van een kandidaat (treffers binnen/buiten blokken, hoogste score erbuiten):
   `python3 test_template.py rec.f32 '[["sep",1655.70,1656.60]]' '[[1595,1753],[1935,2136]]'`
7. **jingles.js maken** (gemiddelde over alle voorkomens): pas `jingles-defs.json` aan en
   `python3 maak_jingles.py rec.f32 jingles-defs.json ../../jingles.js`
8. **Naspelen** met de echte worklet-code:
   `ffmpeg -i rec/stream.mp3 -ac 2 -ar 48000 -f f32le - | node ../simulate.js 48000`
9. **In de browser**: `python3 -m http.server 8123` in de repo, daarna
   `node tools/e2e.js stukje.mp3 150` (Chromium speelt het stukje af in plaats van de stream).
10. **Naspelen in de app** alsof het live is (nepklok, tracklijst zoals die toen was, zonder ICY):
    `node tools/naspelen.js tools/analyse/rec 16:59:30 560` (map van `opnemen.py`, live-tijd van het
    begin, seconden). Laat per moment zien wat de app hoort, en of het hard of zacht staat.
11. **Uitschrijven rond nieuws, weer en verkeer**: zelfde als stap 3, maar dan rond het hele en
    halve uur. Daarmee zijn de vensters in `config.js` (`schedule`) bepaald.
