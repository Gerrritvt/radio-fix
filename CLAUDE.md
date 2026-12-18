# Radio Fix: overdracht voor volgende sessies

## Doel
Webapp (PWA) om **NPO Radio 2** live te luisteren op een **Android-telefoon**, in eerste
instantie voor de **Top 2000** (vanaf 25 december). De gebruiker wil:
- **per onderdeel kiezen** wat hoorbaar is (v7): muziek, nieuws, weer, verkeer, DJ en
  tussendoor, reclame. Standaard alleen **muziek en nieuws** aan, en nieuws **hoogstens 1x per
  2 uur** (instelbaar). Uit = zachter (stil / heel zacht / zacht);
- **hoofdregel: nooit muziek missen.** Bij twijfel blijft het geluid aan. Een reclame die
  er doorheen glipt is beter dan een gemist nummer.
- (v6 en eerder: muziek en DJ hard, reclame en nieuws zacht.)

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
  een oud script, en dan werkte niets meer. Huidige versie: **v8**.
- **Pushen vanuit Claude Code cloud**: alleen naar de eigen `claude/...`-werkbranch. Een push naar
  `main` of een andere branch wordt door de omgeving geweigerd (403). Live zetten gaat dus via
  een pull request die de gebruiker op de telefoon merget (GitHub in de mobiele browser).
- **Niet in zoekmachines**: `<meta name="robots" content="noindex, nofollow">` in `index.html` en
  `stabiel/index.html` (v8). De gebruiker twijfelt of een openbare NPO-speler die reclame zachter
  zet mag; de site is alleen voor eigen gebruik bedoeld.
- **Site offline/online zetten** (gebruiker, op de telefoon): `github.com/Gerrritvt/radio-fix/settings/pages`,
  Branch `main` → **None** → Save = offline (404, ook `stabiel/` en de app op het startscherm).
  Weer online: Source "Deploy from a branch", Branch `main`, map `/ (root)`, Save. De API-route
  `repos/.../pages` is vanuit Claude Code cloud geblokkeerd (403), dus dit kan alleen de gebruiker.
- **Oude versie** (v5, zonder automatische reclameherkenning) staat als kopie in `stabiel/`:
  https://gerrritvt.github.io/radio-fix/stabiel/ . Eigen service worker met cache-prefix
  `radiofix-stabiel-`; de hoofd-SW ruimt alleen caches met prefix `radiofix-v` op.

## Bestanden
- `index.html`: UI: "Nu"-kaart (kleur per onderdeel, afspeelknop), knoppen, kaart "Wat wil je
  horen?" met een schakelaar per onderdeel (+ "Hoe vaak" voor nieuws), Instellingen, Logboek.
  Iconen als inline SVG-`<symbol>`s bovenin.
- `style.css`: donker thema, `.hero[data-kind=...]` kleurt de "Nu"-kaart, `.ducked` maakt hem donkerder.
- `config.js`: stream-URL's, API-URL's, vertragingen, `schedule` (nieuws/weer/verkeer op tijd),
  `icy` (titels meelezen), reclame-instellingen (`ads`).
- `app.js`: alle logica (zie hieronder).
- `detector-core.js`: kenmerken (FFT, 32 log-banden 200-6000 Hz, 50 frames/s) en `Matcher`
  (correlatie met vingerafdrukken, ongevoelig voor volume). Draait in de worklet én in Node.
- `detector-worklet.js`: AudioWorklet `jingle-detector`. Meldt treffers, leert reclames.
- `jingles.js`: vingerafdrukken van het STER-tussengeluid en de STER-eindjingle (`window.RADIO_JINGLES`).
- `stabiel/`: kopie van de vorige versie (v5).
- `tools/`: `simulate.js` (worklet naspelen op een opname), `e2e.js` (Playwright-test met een
  opname als stream), `e2e-onderdelen.js` (scenariotest met nepklok: schakelaars, nieuws 1x per
  N uur, weer/verkeer, ICY; moet "Alles goed" geven), `naspelen.js` (stuk van een opname in de
  app afspelen alsof het live is, met de tracklijst zoals die toen was), `features.js`, en
  `analyse/` (opnemen, uitschrijven met Whisper, herhalingen zoeken, vingerafdrukken maken; zie
  `tools/analyse/LEESMIJ.md`).
- `sw.js`: service worker. Network-first met `cache: "no-cache"`; de stream en de NPO-API
  worden nooit gecachet.
- `manifest.webmanifest` en `icons/`: maken de app installeerbaar ("Toevoegen aan startscherm").

## Hoe app.js beslist (`classify()` en `decide()`)
`classify()` bepaalt wat je **nu hoort** (alles in "app-tijd": wat uit de luidspreker komt):
1. **Muziek** (`music`): volgens de tracklijst (begin + 0 s tot eind + 36 s) **of** volgens de
   ICY-titel uit de stream (zie Databronnen). Muziek gaat voor alles.
2. **Reclame** (`ads`): automatisch herkend (zie hieronder).
3. **Vast onderdeel op tijd** (`cfg.schedule`, live-kant + `bufferLagSec` 22 s + gemeten haperingen):
   nieuws hh:-1:15 tot hh:+4:50, verkeer hh:04:50-hh:06:40, weer hh:30:45-hh:31:35,
   verkeer hh:31:35-hh:33:20. Er is **geen geluidje** gevonden waaraan nieuws, weer of verkeer
   te herkennen zijn: dit is een schatting op basis van metingen (zie Databronnen).
4. Anders **DJ en tussendoor** (`dj`).

`decide()` kiest het volume, in volgorde van voorrang:
1. **Stil voor X minuten** (knop of mediaknop ⏭): volume 0, ook tijdens muziek. 1/2/3/5/10 min, standaard 3.
2. **Toch harder** (knop of mediaknop ⏮): 5 minuten normaal volume, heft stil-standen op.
3. Muziek: schakelaar Muziek.
4. **Stil tot volgende nummer** (knop, max 6 min).
5. Schakelaar van het onderdeel (`settings.hear[kind]`). Uit = `duckLevel` (0 / 0,1 / 0,25).
6. **Nieuws hoogstens 1x per N uur** (`settings.newsEveryH`: 1/2/3/4, standaard 2): per bulletin
   (slot = het hele uur, op de minuut afgerond) wordt één keer beslist. Hoorbaar als er nog geen
   bulletin gehoord is of het vorige >= N uur - 15 min geleden was; dan wordt het slot bewaard in
   `localStorage` `radiofix.lastNews`. Alleen tijdens afspelen. (Een bug met slots die een
   fractie van een ms verschilden liet het volume elke seconde wisselen: daarom afronden.)

Haperingen: `stallMs()` = verstreken kloktijd sinds het geluid begon min `audio.currentTime`.
Daarmee schuiven alle vensters mee als de stream hapert (je loopt dan verder achter).
Instellingen in `localStorage` `radiofix.settings` (`hear`, `newsEveryH`, `duckLevel`, `muteMin`,
`leveler`). De v6-sleutels `duckNews` en `autoAd` worden genegeerd.

## Automatische reclameherkenning (v6, bijgesteld in v7)
Gemeten op 18-12-2026, vier STER-blokken: 10:58:53-11:01:26, 11:04:37-11:07:48, 11:55:00-11:58:43 en
12:01:23-12:05:38 (tijden aan de live-kant van de stream). Om 10:30-11:55 en 11:08-11:54 geen reclame.
Vingerafdrukken gemaakt van de 11:00-blokken, daarna getest op de 12:00-blokken (nooit eerder gehoord):
alle 50 tussengeluiden en 4 eindjingles gevonden, 0 treffers buiten de blokken (110 min opname).
Ook live getest in Chromium met de echte stream rond 12:00: werkte zoals bedoeld.
- Een STER-blok begint **zonder** eigen jingle (direct na een nummer of na de verkeersinfo).
- **Tussen elke twee reclames** zit een kort, steeds identiek STER-tussengeluid (~0,9 s: stilte,
  tikje, zacht toontje). In de blokken 75-100% score, daarbuiten hooguit 47%. Drempel 0,75.
- **Aan het eind van elk blok** zit een STER-eindjingle (~3 s). In blokken 87-100%, daarbuiten
  hooguit 25%. Om 17:02 (18-12) praatte de DJ eroverheen: score 0,58. Daarom drempel **0,55** (v7;
  was 0,8). Een valse eindjingle zet alleen het geluid aan (veilige kant); gemeten buiten blokken:
  0,65 aan het eind van een nummer (onschuldig, dan is er geen reclame).
- **Ondergrens** (`FLOOR = 0` in `detector-core.js`): log-energie per band wordt niet lager dan 0
  (mediaan ~1,8). Zonder ondergrens domineerden korte stiltes de vergelijking en leerde de app een
  "reclame" die na elk tussengeluid afging. Na een wijziging van de kenmerken: `jingles.js` opnieuw maken.
- Logica in `app.js` (`onDetector`): tussengeluid of bekende reclame = stil; weer aan bij de
  eindjingle, een **nieuw** nummer (ander dan tijdens de eerste treffer; tracklijst en ICY-titel
  worden vergeleken via `songKey()`, anders gold hetzelfde nummer als "nieuw"), **32 s** zonder nieuw
  signaal (`ads.quietAfterSec`; langste reclame gemeten: 30 s; was 50 s, maar om 17:02 begon het
  nieuws 28 s na het laatste tussengeluid) of na 6 min (`ads.maxSec`).
  "Toch harder" heft het op. Een geleerde reclame tijdens een nummer wordt genegeerd.
- **Leren**: na elk tussengeluid legt de worklet de eerste 2 s van de reclame vast. Komt er binnen
  5-75 s weer een tussengeluid (v7: **niet** meer de eindjingle; om 17:02 volgde na het laatste
  tussengeluid geen reclame maar de DJ, en dat stuk werd als "reclame" geleerd), dan was het zeker een reclame en wordt hij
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
  OK, `icy-metaint: 64000`. Icecast stuurt bij het verbinden een buffer van **528 kB** mee
  (= 22 s bij 192 kbps).
  - De ICY `StreamTitle` loopt synchroon met het geluid: `Artiest - Titel` tijdens een nummer,
    en tussen de nummers `NPO Radio 2 - <Programma> - <Omroep>`. **DJ, reclame en nieuws zijn
    hierin niet van elkaar te onderscheiden.** De titel staat om de `metaint` bytes in de stream,
    dus een wissel zit ergens in het stuk ervoor.
  - Een browser kan ICY-metadata niet lezen via `<audio>`. **v7 leest de titels mee uit een
    tweede, zuinige stream**: `radio2-sb-aac` (AAC, 32 kbps, `icy-metaint: 16000` = 4 s, ~15 MB/uur).
    Icecast staat de header `Icy-MetaData` toe in CORS en geeft `Icy-MetaInt`/`Icy-Br` vrij, dus
    `fetch(url, {headers: {"Icy-MetaData": "1"}})` werkt. Tijdkoppeling: byte p is live gemaakt op
    C + p/rate, met C = kleinste (aankomst - p/rate) van de laatste 5 min (`startIcy()`).
    Gemeten: AAC-stream ~2 s achter op de MP3; byte-rate klopt tot 0,03%.
  - Andere streams: `radio2-sb-mp3` (96 kbps), `radio2-bb-aac` (64 kbps).
- **Tracklijst**: `https://www.nporadio2.nl/api/tracks` geeft
  `{data:[{artist,title,startdatetime,enddatetime,...}]}`, nieuwste eerst. De tijden zijn
  Nederlandse lokale tijd zonder tijdzone; `parseNpoTime()` rekent ze om. CORS werkt. De app
  pollt elke 5 seconden.
  - **Vertraging van de API** (18-12, 7 nummers, elke 3 s opgevraagd): een nieuw nummer verscheen
    14-36 s na `startdatetime` (CDN cachet 15 s). In de app hoor je het nummer ~29-36 s na
    `startdatetime`. Bij 2 van de 7 nummers was de tracklijst dus pas zo laat (of net te laat)
    dat het begin van het nummer zacht had kunnen blijven. Met de ICY-titel weet de app het ~18 s
    voordat je het hoort. Daarom is ICY toegevoegd (belangrijk nu DJ standaard uit staat).
  - De live-kant van de stream loopt ~8 s achter op deze tijden. **Maar** Icecast stuurt bij het
    verbinden ~22 s audio in één keer mee (gemeten 18-12), en de browser speelt vanaf het begin
    daarvan. In de app hoor je alles dus ~30 s na de tracklijst-tijd (in Chromium gemeten: 22 s
    achter op de opname). Daarom telt een nummer als muziek van begin + 4 s tot eind + 32 s
    (`streamDelayMinSec`, `streamDelayMaxSec`, plus `songMarginSec: 4`).
- **Programma-info**: `https://www.nporadio2.nl/api/miniplayer/info?channel=npo-radio-2`.
  Bevat de huidige en komende uitzendingen (`radioBroadcasts`, `upcomingBroadcasts`) en
  `radioTrackPlays`. CORS werkt. v7 toont programma en presentator (bovenin en tussen de
  nummers), elke minuut opgehaald. Kijk hier of in verwante endpoints of er tijdens de Top 2000
  een lijstpositie te vinden is.
- **Meting rond 10:00**: laatste nummer tot 09:57:28, daarna **bijna 12 minuten** zonder
  nummer tot 10:09:13. Het nieuws liep volgens de luidheid ongeveer van 10:00:35 tot
  10:03:10 (vlak rond -17 dB). Op luidheid of stiltes alleen kon reclame niet betrouwbaar
  van DJ-praat onderscheiden worden.
- **Meting 16:23-17:16 (18-12, Keur In De Middag)**, uitgeschreven met Whisper (live-kant):
  - 16:31:03-16:31:19 de **DJ leest het weer** voor (over het eind van het nummer heen), daarna
    gepraat, 16:31:40-16:32:23 **verkeer** (verslaggever). Geen nieuws om half. Geen STER om half.
  - 16:59:54-17:02:30 **STER** (direct na het nummer; 11 tussengeluiden, eindjingle half overpraat).
    17:02:26 DJ: "we zijn iets te laat, 2 minuten over 5". 17:02:50-17:04:34 **nieuws** (gesprek in
    de studio met de nieuwslezer), 17:04:34-17:04:46 **weer** (nieuwslezer), tot 17:05:46 gepraat
    met de verkeersman, 17:05:46-17:06:18 **verkeer**, daarna DJ.
  - Nieuws begint dus tussen hh:-1:09 en hh:+2:50 en duurt 2-3 min (4 metingen). Het venster
    hh:-1:15 tot hh:+4:50 dekt ze alle vier; reclame en muziek gaan voor.
  - **Geen herhalend geluidje** gevonden aan het begin van nieuws, weer of verkeer
    (`herhalingen.py` rond 16:31:30, 17:02:50, 17:04:34 en 17:05:46).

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
- **Testen op de telefoon** (v6 en v7 nog niet op een echt toestel): werkt de worklet en de
  ICY-stream met scherm uit, hapert het geluid niet, werken ⏭/⏮ in de meldingsbalk?
- **Nieuws, weer en verkeer preciezer**: nu een vast venster. Ideeën: het nieuws volgt vaak op het
  STER-blok rond het hele uur (eindjingle 11:01:26 -> nieuws 11:01:41, 11:58:43 -> 11:58:51, 17:02:30 ->
  17:02:50); een venster dat start bij het einde van dat blok is preciezer. Meer metingen nodig,
  ook 's ochtends en in het weekend (andere programma's, misschien wel halfuurnieuws) en tijdens
  de Top 2000 (andere opzet). Spraakherkenning in de browser is te zwaar.
- De eerste reclame van een blok is hoorbaar tot er een tussengeluid of geleerde reclame komt
  (met DJ standaard uit valt dat nu weg: alles tussen de nummers staat al zacht).
- **Time-shift**: stream bufferen en een paar minuten achter live luisteren, zodat reclame echt
  overgeslagen kan worden zonder iets te missen. Vereist zelf fetchen en MediaSource; dan kan
  de ICY-titel uit dezelfde stream komen (scheelt de tweede stream).
- **Top 2000-positie** tonen in de "Nu"-kaart. `miniplayer/info` heeft bij `radioTrackPlays` een veld
  `cmsChartEditionPositions` (nu `null`); waarschijnlijk staat daar tijdens de Top 2000 de positie.
- **Manifest-shortcuts** (lang drukken op het app-icoon). Risico: een shortcut herlaadt de
  pagina en stopt de audio. Onderzoek `launch_handler: {client_mode: "focus-existing"}` en
  `launchQueue` op Android.
- Robuustheid: herstart bij een netwerkwissel (wifi ↔ 5G) en bij `stalled`-events; een
  foutmelding in de UI als afspelen niet start.
