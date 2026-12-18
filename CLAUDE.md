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
- **Na elke wijziging aan app.js, config.js of style.css:** verhoog het versienummer `?v=N`
  in `index.html` (3 plekken) **en** in `sw.js` (de `FILES`-lijst plus de `CACHE`-naam).
  GitHub Pages cachet 10 minuten. Zonder dit nummer laadde de telefoon de nieuwe HTML met
  een oud script, en dan werkte niets meer.

## Bestanden
- `index.html`: UI met afspeelknop, "Nu"-kaart, status, knoppen en instellingen.
- `config.js`: stream-URL, API-URL, stream-vertraging, nieuwsvenster.
- `app.js`: alle logica (zie hieronder).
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
5. **Nieuwsvenster**: hh:00:30 tot hh:03:20, alleen als er geen nummer speelt.
6. Anders: vol volume (DJ / tussen de nummers).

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
  - De stream loopt ongeveer 4 tot 8 seconden achter op deze tijden
    (`streamDelaySec: 6`, `songMarginSec: 4`).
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
- `ffmpeg` is beschikbaar voor analyse van opnames. Spraakherkenning (Whisper/Vosk) kan nu
  niet: de modellen komen van hosts die niet zijn toegestaan.

## Open ideeën / volgende stappen
- **Automatisch reclame herkennen**, de grootste wens. Opties:
  - Vaste STER-bloktijden achterhalen. Vraag de gebruiker tijden te noteren, of meet langer.
  - **Audio-fingerprint van de STER-jingle** en de nieuwsjingle in de browser (Web Audio
    `AnalyserNode` / spectrale matching). Dat geeft betrouwbare begin- en eindmarkeringen.
  - Spraakherkenning op de stream, bijvoorbeeld met een model in de browser of server-side.
- **Time-shift**: stream bufferen en een paar minuten achter live luisteren, zodat reclame echt
  overgeslagen kan worden zonder iets te missen. Vereist zelf fetchen en MediaSource; dan kan
  ICY-metadata meteen synchroon gelezen worden.
- **Top 2000-positie** tonen in de "Nu"-kaart.
- **Manifest-shortcuts** (lang drukken op het app-icoon). Risico: een shortcut herlaadt de
  pagina en stopt de audio. Onderzoek `launch_handler: {client_mode: "focus-existing"}` en
  `launchQueue` op Android.
- Robuustheid: herstart bij een netwerkwissel (wifi ↔ 5G) en bij `stalled`-events; een
  foutmelding in de UI als afspelen niet start.
- Niet getest op een echt toestel: werken ⏭/⏮ in de meldingsbalk en op de koptelefoon?
  Speelt de app door met het scherm uit?
