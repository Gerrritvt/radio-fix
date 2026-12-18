# Radio Fix: overdracht voor volgende sessies

## Doel
Webapp (PWA) om **NPO Radio 2** live te luisteren op een **Android-telefoon**, in eerste
instantie voor de **Top 2000** (vanaf 25 december). De gebruiker wil:
- muziek en DJ op normaal volume;
- reclame en nieuws zachter of stil, want die zijn irritant en te luid;
- **hoofdregel: nooit muziek missen.** Bij twijfel blijft het geluid aan. Een reclame die
  er doorheen glipt is beter dan een gemist nummer.

Communiceer in het **Nederlands**. De gebruiker test op de telefoon, niet op een computer:
geef stappen voor mobiel (Chrome op Android, GitHub in de mobiele browser).

## Live
- App: https://gerrritvt.github.io/radio-fix/ (GitHub Pages, branch `main`, root).
- Pushen naar `main` = deployen (duurt ongeveer 1 minuut). Deploy-status:
  `gh api repos/Gerrritvt/radio-fix/actions/runs --jq '.workflow_runs[0]'`
- **Na elke wijziging aan app.js, config.js, style.css, jingles.js of detector-*.js:** verhoog
  het versienummer `?v=N` in `index.html` (4 plekken), `assetVersion` in `config.js`
  (voor de worklet-bestanden) **en** in `sw.js` (de `FILES`-lijst plus de `CACHE`-naam).
  GitHub Pages cachet 10 minuten. Zonder dit nummer laadde de telefoon de nieuwe HTML met
  een oud script, en dan werkte niets meer. Huidige versie: **v6**.
- **Pushen vanuit Claude Code cloud**: alleen naar de eigen `claude/...`-werkbranch. Een push naar
  `main` of een andere branch wordt door de omgeving geweigerd (403). Live zetten gaat dus via
  een pull request die de gebruiker op de telefoon merget (GitHub in de mobiele browser).
- **Oude versie** (v5, zonder automatische reclameherkenning) staat als kopie in `stabiel/`:
  https://gerrritvt.github.io/radio-fix/stabiel/ . Eigen service worker met cache-prefix
  `radiofix-stabiel-`; de hoofd-SW ruimt alleen caches met prefix `radiofix-v` op.

## Bestanden
- `index.html`: UI met afspeelknop, "Nu"-kaart, status, knoppen en instellingen.
- `config.js`: stream-URL, API-URL, stream-vertraging, nieuwsvenster, reclame-instellingen (`ads`).
- `app.js`: alle logica (zie hieronder).
- `detector-core.js`: kenmerken (FFT, 32 log-banden 200-6000 Hz, 50 frames/s) en `Matcher`
  (correlatie met vingerafdrukken, ongevoelig voor volume). Draait in de worklet én in Node.
- `detector-worklet.js`: AudioWorklet `jingle-detector`. Meldt treffers, leert reclames.
- `jingles.js`: vingerafdrukken van het STER-tussengeluid en de STER-eindjingle (`window.RADIO_JINGLES`).
- `stabiel/`: kopie van de vorige versie (v5).
- `tools/`: `simulate.js` (worklet naspelen op een opname), `e2e.js` (Playwright-test met een
  opname als stream), `features.js`, en `analyse/` (opnemen, uitschrijven met Whisper,
  herhalingen zoeken, vingerafdrukken maken; zie `tools/analyse/LEESMIJ.md`).
- `sw.js`: service worker. Network-first met `cache: "no-cache"`; de stream en de NPO-API
  worden nooit gecachet.
- `manifest.webmanifest` en `icons/`: maken de app installeerbaar ("Toevoegen aan startscherm").

## Hoe app.js beslist (`decide()`)
In volgorde van voorrang:
1. **Stil voor X minuten**: knop of mediaknop ⏭. Volume 0 voor de volle duur, ook als er
   een nummer begint. Instelbaar via 1/2/3/5/10 minuten, standaard 3.
2. **Toch harder**: knop of mediaknop ⏮. 5 minuten vol volume en heft alle stil-standen op.
3. **Muziek**: speelt er volgens de NPO-tracklijst een nummer, dan altijd vol volume.
4. **Reclameknop**: stil tot het volgende nummer begint, met een maximum van 6 minuten.
5. **Automatisch herkende reclame** (instelling "Reclame automatisch herkennen", standaard aan):
   stil op `duckLevel`. Zie hieronder.
6. **Nieuwsvenster**: hh:00:30 tot hh:03:20, alleen als er geen nummer speelt.
7. Anders: vol volume (DJ / tussen de nummers).

## Automatische reclameherkenning (v6)
Gemeten op 18-12-2026, vier STER-blokken: 10:58:53-11:01:26, 11:04:37-11:07:48, 11:55:00-11:58:43 en
12:01:23-12:05:38 (tijden aan de live-kant van de stream). Om 10:30-11:55 en 11:08-11:54 geen reclame.
Vingerafdrukken gemaakt van de 11:00-blokken, daarna getest op de 12:00-blokken (nooit eerder gehoord):
alle 50 tussengeluiden en 4 eindjingles gevonden, 0 treffers buiten de blokken (110 min opname).
Ook live getest in Chromium met de echte stream rond 12:00: werkte zoals bedoeld.
- Een STER-blok begint **zonder** eigen jingle (direct na een nummer of na de verkeersinfo).
- **Tussen elke twee reclames** zit een kort, steeds identiek STER-tussengeluid (~0,9 s: stilte,
  tikje, zacht toontje). In de blokken 75-100% score, daarbuiten hooguit 47%. Drempel 0,75.
- **Aan het eind van elk blok** zit een STER-eindjingle (~3 s). In blokken 87-100%, daarbuiten
  hooguit 25%. Drempel 0,8.
- **Ondergrens** (`FLOOR = 0` in `detector-core.js`): log-energie per band wordt niet lager dan 0
  (mediaan ~1,8). Zonder ondergrens domineerden korte stiltes de vergelijking en leerde de app een
  "reclame" die na elk tussengeluid afging. Na een wijziging van de kenmerken: `jingles.js` opnieuw maken.
- Logica in `app.js` (`onDetector`): tussengeluid of bekende reclame = stil; weer aan bij de
  eindjingle, een **nieuw** nummer (ander dan tijdens de eerste treffer), 50 s zonder nieuw signaal
  (`ads.quietAfterSec`; langste reclame gemeten: 30 s) of na 6 min (`ads.maxSec`).
  "Toch harder" heft het op. Een geleerde reclame tijdens een nummer wordt genegeerd.
- **Leren**: na elk tussengeluid legt de worklet de eerste 2 s van de reclame vast. Komt er binnen
  5-75 s weer een tussengeluid of de eindjingle, dan was het zeker een reclame en wordt hij
  bewaard (`localStorage` `radiofix.learnedAds`, max 80, 1 byte per getal). Begint een blok later
  met die reclame, dan gaat het geluid na ~2 s al zacht. Drempel 0,75: herhaalde reclames
  scoren 0,96-0,99, buiten blokken en buiten nummers max 0,60 (tijdens een nummer max 0,66, maar
  geleerde treffers tijdens een nummer worden genegeerd). Getest om de 3 frames (rekenwerk).
  Let op: de eerste reclame van een blok (10-30 s) is meestal nog hoorbaar, tot die reclame eerder
  midden in een blok is langsgekomen.
- De worklet tapt de `MediaElementSource` vóór compressor en volumeknop, dus luistert ook als
  het geluid zacht staat, en draait op de audiothread (geen last van timer-throttling).
  Rekentijd hier ~0,3 ms per frame van 20 ms met 80 geleerde reclames.
- Werkt alleen met CORS (Web Audio). In de fallback zonder CORS: "niet beschikbaar".
- Het logboek in de app (uitklapbaar) toont elke treffer met score, plus live scores.
- **Opnieuw afstellen**: `tools/analyse/LEESMIJ.md`. Testen: `tools/simulate.js` en `tools/e2e.js`.

Overige onderdelen:
- **Volume gelijk trekken**: Web Audio met een `DynamicsCompressor` en makeup-gain.
  Dat werkt omdat de stream CORS toestaat. Er is een fallback zonder CORS, dan zonder compressor.
- **Volume zachter zetten** gaat via de master-`GainNode` (zachtjes omlaag, snel omhoog), of via
  `audio.volume` als Web Audio niet werkt.
- **Media Session**: titel en artiest in de meldingsbalk. play/pause/stop, plus
  nexttrack = stil X min, previoustrack = harder.
- Instellingen staan in `localStorage` onder de sleutel `radiofix.settings`.

## Databronnen (gemeten op 18-12-2026)
- **Stream**: `https://icecast.omroep.nl/radio2-bb-mp3`. MP3, 192 kbps, Icecast, CORS-headers
  OK, `icy-metaint: 64000`.
  - De ICY `StreamTitle` loopt synchroon met het geluid: `Artiest - Titel` tijdens een nummer,
    en tussen de nummers `NPO Radio 2 - <Programma> - <Omroep>`. **DJ, reclame en nieuws zijn
    hierin niet van elkaar te onderscheiden.**
  - Een browser kan ICY-metadata niet lezen via `<audio>`. Daarvoor moet je de stream zelf
    fetchen en parsen (MediaSource), wat niet is gebouwd.
- **Tracklijst**: `https://www.nporadio2.nl/api/tracks` geeft
  `{data:[{artist,title,startdatetime,enddatetime,...}]}`, nieuwste eerst. De tijden zijn
  Nederlandse lokale tijd zonder tijdzone; `parseNpoTime()` rekent ze om. CORS werkt. De app
  pollt elke 5 seconden.
  - De live-kant van de stream loopt ~8 s achter op deze tijden. **Maar** Icecast stuurt bij het
    verbinden ~22 s audio in één keer mee (gemeten 18-12), en de browser speelt vanaf het begin
    daarvan. In de app hoor je alles dus ~30 s na de tracklijst-tijd (in Chromium gemeten: 22 s
    achter op de opname). Daarom telt een nummer als muziek van begin + 4 s tot eind + 32 s
    (`streamDelayMinSec`, `streamDelayMaxSec`, plus `songMarginSec: 4`).
- **Programma-info**: `https://www.nporadio2.nl/api/miniplayer/info?channel=npo-radio-2`.
  Bevat de huidige en komende uitzendingen (`radioBroadcasts`, `upcomingBroadcasts`) en
  `radioTrackPlays`. Wordt nog niet gebruikt. Kijk hier of in verwante endpoints of er tijdens
  de Top 2000 een lijstpositie te vinden is.
- **Meting rond 10:00**: laatste nummer tot 09:57:28, daarna **bijna 12 minuten** zonder
  nummer tot 10:09:13. Het nieuws liep volgens de luidheid ongeveer van 10:00:35 tot
  10:03:10 (vlak rond -17 dB). Op luidheid of stiltes alleen kon reclame niet betrouwbaar
  van DJ-praat onderscheiden worden.

## Ontwikkelomgeving (Claude Code cloud)
- De cloud-omgeving **`radio-fix`** staat `icecast.omroep.nl`, `www.nporadio2.nl` en
  `nporadio2.nl` toe. `gerrritvt.github.io` staat er **niet** in: test lokaal.
- Lokaal testen: `python3 -m http.server 8123` in de repo, daarna Playwright met
  `proxy: {server: process.env.HTTPS_PROXY, bypass: 'localhost'}`, `ignoreHTTPSErrors: true`,
  `timezoneId: 'Europe/Amsterdam'`, `devices['Pixel 7']` en
  `--autoplay-policy=no-user-gesture-required`. Daarmee speelt de echte stream af en komt de
  echte tracklijst binnen.
- Voor gesimuleerde scenario's (nummer, pauze, nieuws): onderschep `**/api/tracks` en
  `**/icecast.omroep.nl/**` met `context.route()` en lever nep-data. Dat ging eerder goed met
  een stukje opgenomen MP3.
- `ffmpeg` is beschikbaar voor analyse van opnames. **Spraakherkenning werkt wel** via
  `pip install sherpa-onnx` plus het Whisper-model van de GitHub-release van k2-fsa/sherpa-onnx
  (`asr-models/sherpa-onnx-whisper-small.tar.bz2`, 640 MB). Goed genoeg om reclame, nieuws en DJ
  in een opname te onderscheiden (~0,4x realtime op 4 cores).

## Open ideeën / volgende stappen
- **Reclameherkenning verbeteren** (v6 is gebouwd, nog niet op een echt toestel getest):
  - Testen op de telefoon: werkt de worklet met scherm uit, hapert het geluid niet?
  - De eerste reclame van een blok is hoorbaar tot er een geleerde reclame of een tussengeluid
    komt. Wordt beter naarmate de app meer reclames geleerd heeft.
- **Nieuws klopt niet goed met het vaste venster** (hh:00:30-hh:03:20 op de klok van de telefoon):
  - Gemeten aan de live-kant: 11:01:41-11:04:33 (na het STER-blok) en 11:58:51-12:00:58 (vóór het
    hele uur!). In de app hoor je dat nog ~22 s later (Icecast-buffer). Live in Chromium om 12:00
    zette het venster daardoor DJ en reclame zacht en liep het nieuws grotendeels hard.
  - Er is ook **halfuurnieuws** (~hh:31:20-hh:33:20, nieuws + weer + verkeer), niet afgedekt.
  - Een vaste nieuwsjingle werd niet gevonden. Idee: het nieuws rond het hele uur volgt 8-15 s na een
    STER-eindjingle (11:01:26 -> 11:01:41, 11:58:43 -> 11:58:51); meer metingen nodig.
- **Time-shift**: stream bufferen en een paar minuten achter live luisteren, zodat reclame echt
  overgeslagen kan worden zonder iets te missen. Vereist zelf fetchen en MediaSource; dan kan
  ICY-metadata meteen synchroon gelezen worden.
- **Top 2000-positie** tonen in de "Nu"-kaart. `miniplayer/info` heeft bij `radioTrackPlays` een veld
  `cmsChartEditionPositions` (nu `null`); waarschijnlijk staat daar tijdens de Top 2000 de positie.
- **Manifest-shortcuts** (lang drukken op het app-icoon). Risico: een shortcut herlaadt de
  pagina en stopt de audio. Onderzoek `launch_handler: {client_mode: "focus-existing"}` en
  `launchQueue` op Android.
- Robuustheid: herstart bij een netwerkwissel (wifi ↔ 5G) en bij `stalled`-events; een
  foutmelding in de UI als afspelen niet start.
- Niet getest op een echt toestel: werken ⏭/⏮ in de meldingsbalk en op de koptelefoon?
  Speelt de app door met het scherm uit?
