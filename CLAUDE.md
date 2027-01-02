# Radio Fix: overdracht voor volgende sessies

## Doel
Webapp (PWA) om **NPO Radio 2** en (v22) **Arrow Classic Rock** live te luisteren op een **Android-telefoon**, in eerste
instantie voor de **Top 2000** (vanaf 25 december). De gebruiker wil:
- **per onderdeel kiezen** wat hoorbaar is (v7): muziek, nieuws, weer, verkeer, DJ en
  tussendoor, reclame. Standaard (v10) **muziek, nieuws, weer en verkeer** aan (DJ en reclame
  zachter), en nieuws **hoogstens 1x per 2 uur** (instelbaar). Uit = zachter (stil / heel zacht / zacht);
- een **eenvoudige pagina** (v10) die te volgen is voor iemand die de app niet kent: extra
  schakelaars, logboek en geavanceerde instellingen zitten achter uitklapblokken;
- **hoofdregel: nooit muziek missen.** Bij twijfel blijft het geluid aan. Een reclame die
  er doorheen glipt is beter dan een gemist nummer.
- (v6 en eerder: muziek en DJ hard, reclame en nieuws zacht.)

Communiceer in het **Nederlands**. De gebruiker test op de telefoon, niet op een computer:
geef stappen voor mobiel (Chrome op Android, GitHub in de mobiele browser).

## Live
- App: https://gerrritvt.github.io/radio-fix/ (GitHub Pages, branch `main`, root).
- Pushen naar `main` = deployen (duurt ongeveer 1 minuut). Deploy-status:
  `gh api repos/Gerrritvt/radio-fix/actions/runs --jq '.workflow_runs[0]'`
- **Na elke wijziging aan app.js, config.js, style.css, jingles.js, verhalen.js, top2000.js, feest.js, speler.js, vergelijk.js of detector-*.js:** verhoog
  het versienummer `?v=N` in `index.html` (10 plekken), `assetVersion` in `config.js`
  (voor de worklet-bestanden) **en** in `sw.js` (de `FILES`-lijst plus de `CACHE`-naam).
  GitHub Pages cachet 10 minuten. Zonder dit nummer laadde de telefoon de nieuwe HTML met
  een oud script, en dan werkte niets meer. Huidige versie: **v23**.
- **Zelf vernieuwen (v19)**: komt de app terug in beeld, dan zoekt hij naar een nieuwe versie en herlaadt zodra de radio niet speelt
  (`renew()` onderin `app.js`, vergelijkt `assetVersion` met de cachenaam `radiofix-vN`). Tot v18 bleef een app op het startscherm
  de oude versie tonen tot hij echt opnieuw werd geopend. Herkennen: v17 en later zegt vóór het afspelen "Tik op afspelen om te
  luisteren", ouder zegt "Gestopt".
- **Pushen vanuit Claude Code cloud**: alleen naar de eigen `claude/...`-werkbranch. Een push naar
  `main` of een andere branch wordt door de omgeving geweigerd (403). Live zetten gaat dus via
  een pull request die de gebruiker op de telefoon merget (GitHub in de mobiele browser).
- **Niet in zoekmachines**: `<meta name="robots" content="noindex, nofollow">` in `index.html` (v8). De gebruiker twijfelt of een openbare NPO-speler die reclame zachter
  zet mag; de site is alleen voor eigen gebruik bedoeld.
- **Site offline/online zetten** (gebruiker, op de telefoon): `github.com/Gerrritvt/radio-fix/settings/pages`,
  Branch `main` → **None** → Save = offline (404, ook de app op het startscherm).
  Weer online: Source "Deploy from a branch", Branch `main`, map `/ (root)`, Save. De API-route
  `repos/.../pages` is vanuit Claude Code cloud geblokkeerd (403), dus dit kan alleen de gebruiker.
- **Oude versie** (`stabiel/`, v5) is in v10 op verzoek van de gebruiker **verwijderd**. De hoofd-SW
  ruimt nog caches met prefix `radiofix-stabiel-` op, en `app.js` meldt de service worker met
  scope `stabiel/` af.

## Bestanden
- `index.html` (v10): "Nu"-kaart (kleur per onderdeel, afspeelknop), knoppen (alleen als ze nodig
  zijn), kaart **Wat je hoort** (samenvatting in gewone woorden, `renderSummary()` in `app.js`;
  `<details id="adjust">` "Aanpassen" met de schakelaars per onderdeel, "Hoe vaak" voor nieuws en
  "Volume als iets uit staat"), dichtgeklapt **Hoe werkt het?** (uitleg voor nieuwkomers) en
  **Geavanceerd** ("Stil voor"-minuten, volume gelijk trekken, sneltoetsen, logboek, geleerde
  reclames vergeten). Iconen als inline SVG-`<symbol>`s bovenin. Tests die op schakelaars klikken
  moeten eerst `#adjust` openklappen.
- `style.css`: donker thema, `.hero[data-kind=...]` kleurt de "Nu"-kaart, `.ducked` maakt hem donkerder.
- `config.js`: stream-URL's, API-URL's, vertragingen, `schedule` (nieuws/weer/verkeer op tijd),
  `icy` (titels meelezen), reclame-instellingen (`ads`).
- `app.js`: alle logica (zie hieronder).
- `detector-core.js`: kenmerken (FFT, 32 log-banden 200-6000 Hz, 50 frames/s) en `Matcher`
  (correlatie met vingerafdrukken, ongevoelig voor volume). Draait in de worklet én in Node.
- `detector-worklet.js`: AudioWorklet `jingle-detector`. Meldt treffers, leert reclames.
- `speler.js` (v16): eigen speler voor de iPhone (zie "iPhone" hieronder). `lib/mpg123-decoder.min.js`: MP3-decoder in
  WebAssembly, ongewijzigd uit npm (zie `lib/LEESMIJ.md`); niet in een map `vendor/` zetten (Jekyll sluit delen daarvan uit).
- `jingles.js`: vingerafdrukken van het STER-tussengeluid, de STER-eindjingle en (v13) de STER-startjingle
  (`window.RADIO_JINGLES`).
- `tools/`: `simulate.js` (worklet naspelen op een opname), `e2e.js` (Playwright-test met een
  opname als stream), `e2e-onderdelen.js` (scenariotest met nepklok: schakelaars, nieuws 1x per
  N uur, weer/verkeer, ICY, v10: uitklapblokken, samenvatting, eenmalig omzetten van
  v9-instellingen; moet "Alles goed" geven), `e2e-achterelkaar.js` (v9, nepklok: twee
  nummers vlak na elkaar zonder ICY, late tracklijst, oudere lijst tussendoor, tracklijst weg; moet
  "Alles goed" geven, v8 faalt erop), `e2e-nieuwsblok.js` (v13, nepklok: reclame vóór en na het nieuws,
  gemiste jingles, later ingeschakeld; moet "Alles goed" geven), `e2e-iphone.js` (v16, echte klok, ~20 s: eigen
  speler met nagebootste iPhone-beperkingen, gemeten geluid, verbinding weg, geen decoder, overstappen; moet "Alles goed"
  geven), `nep-icecast.js` (stuurt een MP3 zoals Icecast: 22 s ineens, dan echt tempo), `e2e-icy-waakhond.js` (v9, echte klok, ~50 s: nep-ICY-server
  die blijft hangen; app moet opnieuw verbinden en het nummer hard houden), `naspelen.js` (stuk van een opname in de
  app afspelen alsof het live is, met de tracklijst zoals die toen was; `TOESTEL=iphone` bootst een iPhone na, kolom dB =
  het geluid dat er echt uitkomt), `features.js`, en
  `analyse/` (opnemen, uitschrijven met Whisper, herhalingen zoeken, vingerafdrukken maken; zie
  `tools/analyse/LEESMIJ.md`).
- `top2000.js` (v11): info over het nummer dat speelt (hoes, positie, stijger/daler, verhaal, verloop
  sinds 1999) en "Onze Top 2000" (aftellen, lijst, statistieken per persoon). **Los van het geluid**: luistert alleen
  naar het event `radiofix:now` dat `update()` in `app.js` verstuurt, en stuurt alleen het uitzendschema terug (vangnet, v19). De
  gebruiker wil dat de hoofdfunctie (hard/zacht) hierdoor niet verandert. Zie "Top 2000" hieronder.
- `vergelijk.js` (v23): haalt de Arrow-stream een tweede keer op om te horen of er een reclame vooraf speelt en hoe ver je achterloopt,
  zie "Reclame vooraf". `tools/e2e-vooraf.js` (echte klok, ~1 min, 10 situaties; heeft een opname nodig van >= 110 s) moet "Alles goed" geven.
- `tools/e2e-zender.js` (v22, echte klok, ~40 s: zender kiezen, ook tijdens het spelen en snel achter elkaar) en
  `tools/e2e-arrow.js` (v22, nepklok: speelt echte antwoorden van arrow.nl na uit `tools/arrow-lijst.json`); moeten "Alles goed" geven.
- `tools/e2e-vorige.js` (v20, nepklok): "Vorige nummers", zie "Top 2000" hieronder; moet "Alles goed" geven.
- `verhalen.js` (v11): korte, zelfgeschreven verhalen `[artiest, titel, jaar, verhaal]`. Geen teksten van NPO
  overnemen.
- `tools/e2e-top2000.js` (v11, nepklok; v17: ook het nummer vóór het afspelen): moet "Alles goed" geven.
- `feest.js` (v18): feestje bij een favoriet, zie "Feestje" hieronder. `tools/e2e-feest.js` (nepklok, moet "Alles goed" geven) en
  `tools/feest-filmpje.js` (filmpje beeld voor beeld).
- `sw.js`: service worker. Network-first met `cache: "no-cache"`; de stream en de NPO-API
  worden nooit gecachet.
- `manifest.webmanifest` en `icons/`: maken de app installeerbaar ("Toevoegen aan startscherm").

## Zenders (v22, gemeten 2-1-2027)
Bovenin kies je NPO Radio 2 of Arrow Classic Rock (`settings.station`, standaard Radio 2). `cfg` in `app.js` = `RADIO_CONFIG` met daaroverheen
`stations.<zender>`; `setStation()` wist wat er van de vorige zender bekend was en speelt meteen door. Iets in `index.html` dat maar bij één
zender hoort krijgt `data-only="radio2"` of `data-only="arrow"`. De instellingen (ook "nieuws 1x per 2 uur") gelden voor beide zenders samen.

**Arrow Classic Rock**
- **Stream** `https://stream.player.arrow.nl/arrow` (MP3, 192 kbps, **44,1 kHz**, CORS OK; `/arrowcr` = 96 kbps). Soms een reclame vooraf
  (zie hieronder). Buffer bij het verbinden **35-37 s** (NPO: 22 s). De titels staan er als ICY in, maar een browser mag ze **niet** opvragen
  (`Icy-MetaData` staat niet in `Access-Control-Allow-Headers`), dus `icy: null`. Er zijn geen STER-geluiden, wel een eigen startgeluid (zie hieronder).
- **Lijst** `https://www.arrow.nl/api/nowplaying` (CORS `*`, van hun eigen site): `recentTracks` (10 nummers, `timestamp` = begin in seconden),
  `state` `music` of `live_no_track`, en bij een onderbreking `artist: "Commercial break"` met `title: "ARROW NIEUWS"` of
  `"ARROW C R - COMMERCIALS"`. Zo weet de app bij Arrow wat nieuws en reclame is, zonder klok of geluidjes. App: 1x per 10 s tijdens het luisteren, anders 1x per 30 s.
- **Eind van een nummer** staat er niet in, maar `nextPollAt` is steeds het eind + 30 s (`endHintSec`; klopte 5 van de 5 keer op 0-2 s). Het telt
  pas als Arrow het bevestigt (onderbreking of volgend nummer); tot dan speelt het nummer door. Zie `arrowSongs()`.
- **Vertraging**: een nieuw nummer staat 32-46 s na `timestamp` in de lijst; je hoort het ~75 s na `timestamp` (live 33-42 s, plus de buffer). Ruim op tijd.
- **Live getest** in Chromium (reclame live 09:12:47-09:15:02, in de app 35,3 s later): zacht 16 s na het begin van de reclame, weer hard 4 s
  voor het eind. Daarna bijgesteld naar 76 s na het eind van het nummer (was 84), dus nu ~8 s. Nieuws 08:59:56-09:01:56, uitgeschreven met Whisper.
- **Bij twijfel aan**: onbekende `state`, lijst 30 s niet bereikbaar, artiest en titel zonder begintijd (`unsure`), of een onderbreking of
  gat langer dan `maxGapSec` (240 s; nieuwsblok van 09:00: 151 s, reclame van 09:12: 134 s).
- **Blijft**: open je de app tijdens het nieuws of midden in de reclame, dan is het eind van het vorige nummer onbekend en blijft het eerst ~75 s
  hard. Idee: de lengte van het nummer opzoeken (bijv. iTunes Search API), dan is te berekenen of het al voorbij moet zijn.

**Startgeluid van de reclame (v23)**: elk blok heeft vooraan hetzelfde geluidje (`arrow-start` in `jingles.js`, rol `start`, `station: "arrow"`).
Gemaakt van 2-1 09:12:48 en 10:13:10 (score 0,97); daarna herkend om 10:44:49 (0,92; live in de app 0,89-0,92). Aan het eind van een blok 0,78-0,81,
al het andere in ~95 min hooguit 0,43. Drempel 0,87. Meestal is het de start van het blok (zacht na ~2 s in plaats van ~6 s), maar om 10:44 kwam er eerst een
spotje van de Belastingdienst van 34 s. Trek dus **geen** conclusie uit het ontbreken ervan; de lijst (`songTailSec`) zet het geluid ook dan
zacht. Er wordt bij Arrow niet geleerd (`learnAds: false`).

## Reclame vooraf en achterstand (v23, klacht 2-1-2027, alleen Arrow)
**De klacht**: "als ik een tijdje niet heb geluisterd, begint hij met een Kruidvat-advertentie. Daarna hoor ik sowieso nog reclames." (v22)
- **Vermoeden**: de server van Arrow (AIS) plakt per luisteraar een spot vóór de uitzending. Die staat niet in de lijst, en alles erna hoor je
  zoveel later: de app zet het geluid dan te vroeg zacht en weer hard terwijl de gewone reclame nog loopt. **Vanuit de cloud-omgeving niet na
  te bootsen**: ~20 nieuwe verbindingen (zonder cookie, als Android, iPhone en vanaf arrow.nl) kregen nooit een spot. Getest met nagemaakte spots.
- **Oplossing** (`compare` in `config.js`, `beginSync()` in `app.js`, `vergelijk.js`):
  1. een korte verbinding vooraf (`primer`), in de hoop dat die de spot krijgt; afspelen wacht daar hoogstens 1,5 s op;
  2. een tweede verbinding (`reference`) tegelijk met het afspelen. Twee verbindingen met de uitzending zijn tot op de byte gelijk, dus een AudioWorklet
     kan vergelijken of je de uitzending hoort (gelijk: score >= 0,93, al het andere <= 0,80, drempel 0,87). Kost ~1-2 MB per keer afspelen;
  3. de eerste ~2 s zijn zacht (hoogstens 4 s); na 3 s geen gelijkenis = spot: zacht, één keer opnieuw verbinden, en hard zodra de uitzending er is;
  4. de echte achterstand wordt gemeten (`extraMs`; Arrow 34,9-35,4 s) en in alle vensters verwerkt, dus ook de lengte van de spot.
  Lukt het vergelijken niet, dan blijft het geluid aan en gelden de vaste vertragingen.
- **Verbinding weg (v23, beide zenders, gewone speler)**: Chrome verbindt `<audio>` zelf opnieuw zonder dat de pagina het merkt, en plakt de nieuwe buffer achter
  de oude: 22 s (Arrow 35 s) dubbel geluid, en daarna loop je zoveel verder achter. `watchConnection()` merkt het via een `PerformanceObserver` (de
  eerste verbinding is klaar) en verbindt opnieuw op het punt waar het oude geluid op is: naadloos. Staat het geluid 8 s stil, dan ook.
  Nepklok-tests met een eindig bestand als stream zetten `PerformanceObserver` uit.
- **Live getest** 2-1 in Chromium, gewone en eigen speler, 9 en 23 min: uitzending herkend na ~1 s; reclame van 10:13 zacht na ~6 s (toen nog zonder
  startgeluid) en weer hard 2 s voor het eind; reclame van 10:44 zacht na ~2 s en weer hard bij het nummer; geen vals alarm. **Nog niet op een telefoon met een echte spot**: vraag bij een klacht om het logboek. Daarin staat dan "Reclame vooraf".

## Hoe app.js beslist (`classify()` en `decide()`)
`classify()` bepaalt wat je **nu hoort** (alles in "app-tijd": wat uit de luidspreker komt):
1. **Muziek** (`music`): volgens de tracklijst (begin + 0 s tot eind + 36 s) **of** volgens de
   ICY-titel uit de stream (zie Databronnen). Muziek gaat voor alles.
2. **Reclame** (`ads`): automatisch herkend (zie hieronder).
3. **Vast onderdeel op tijd** (`cfg.schedule`, live-kant + `bufferLagSec` 22 s + gemeten haperingen):
   nieuws hh:-1:15 tot hh:+4:50 (v13: alleen het echte nieuws daarbinnen, zie hieronder), verkeer hh:04:50-hh:06:40, weer hh:30:45-hh:31:35,
   verkeer hh:31:35-hh:33:20. Er is **geen geluidje** gevonden waaraan nieuws, weer of verkeer
   te herkennen zijn: dit is een schatting op basis van metingen (zie Databronnen).
4. **Geen info** (v9, `infoFresh()`): komt de tracklijst al 10 s niet binnen én zijn er geen
   titels uit de stream, dan weet de app niet of er een nummer loopt: `dj` met `unsure`, en
   `decide()` zet het geluid **aan** ("Geen info over nummers: geluid aan"). Herkende reclame en
   "Stil tot volgende nummer" gaan voor. Net na het starten krijgt de app 10 s.
   **NPO meldt niets terwijl er muziek is** (v19, `npoMissing()`): ook `unsure`, zie "Storing bij NPO" hieronder.
5. Anders **DJ en tussendoor** (`dj`).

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
Instellingen in `localStorage` `radiofix.settings` (`hear`, `hearV`, `newsEveryH`, `duckLevel`, `muteMin`,
`leveler`). De v6-sleutels `duckNews` en `autoAd` worden genegeerd. `hearV: 2` (v10): bewaarde
instellingen zonder `hearV` krijgen eenmalig weer en verkeer aan (tot v9 standaard uit, en dat
werd mee bewaard); daarna blijft een eigen keuze staan.

**Nog niet op afspelen getikt (v17, wens van de gebruiker)**: de "Nu"-kaart toont meteen bij het laden het nummer dat nu op de
radio is ("Nu op Radio 2"), met positie, hoes, "Over ..." en de favorieten. `computeNow()` rekent met dezelfde vertraging als bij
het luisteren, dus het is het nummer dat je hoort als je nu tikt. De tracklijst wordt dan elke 10 s opgehaald (`idlePollMs`), alleen
met de pagina in beeld, en meteen als je terugkomt op de pagina. De streams (geluid, ICY) starten pas bij afspelen. Tussen de nummers
(o.a. ~11 min rond het hele uur) staat er het programma. De kaart blijft grijs (`data-kind="idle"`) tot er geluid is.
Gemeten 26-12 met de echte bronnen: nummer in beeld 1,2 s na het openen (zonder iets bewaard te hebben).

## Storing bij NPO: geen nummers gemeld (v19, gemeten 26-12-2026)
Vanaf 17:37:35 meldden `/api/tracks`, de miniplayer en de titels in de stream (AAC en MP3) geen nummers meer, terwijl er gewoon muziek
draaide (gecontroleerd met opnames en Whisper; om 17:54 nog steeds). v18 dacht dat de DJ praatte en zette muziek **zacht**.
- **Vangnet** `npoMissing()` in `app.js`: het uitzendschema van de Top 2000 (`window.RadioSchema`, gezet door `top2000.js`) zegt wanneer
  het volgende nummer had moeten beginnen. Meldt NPO 90 s later nog niets (eerste nummer na het nieuws: 150 s, `planGraceSec`), dan
  gaat het geluid **aan** en toont de kaart "Waarschijnlijk nu" met het nummer uit het schema, ook vóór het afspelen. Het kan het
  geluid alleen aanzetten, nooit zachter. Herkende reclame en de stil-knoppen gaan voor. Geen feestje bij een geschat nummer.
- **Gemeten** (74 nummers, 11:26-17:37): binnen een uur begon een nummer hooguit 75 s later dan verwacht (schema plus de afwijking
  van het laatst gemelde nummer), het eerste na het nieuws hooguit 103 s. Nagespeeld: 0 keer vals alarm, bij de storing na ~100 s hard.
- Buiten de Top 2000 is er geen schema en dus geen vangnet. Idee: langer dan ~13 min geen nummer = geluid aan (langste gewone gat: 12 min).
- `tools/e2e-storing.js` (nepklok) moet "Alles goed" geven.

## Reclame rond het nieuws (v13, gemeten 25-12-2026, Top 2000)
**De klacht** ("ik hoor weer reclame op normaal volume", 25-12 om 21:59): het vaste nieuwsvenster
(hh:-1:15 tot hh:+4:50) bevat twee STER-blokken. Die werden alleen reclame als het **tussengeluid** herkend
werd, en dat zat op 25-12 op Radio 2 **in geen van de 4 blokken** (max 46%; op 3FM om 23:00 nog wel). Alles heette
  dus "Nieuws" en stond hard.
- **Nieuw: een startjingle** (~3 s) opent elk blok, ook dat vóór het nieuws. Hij lijkt op de eindjingle
  (~0,7), dus in v12 gold hij zelfs als "reclame voorbij". De juiste jingle scoort 0,92-1,00, al het andere
  hooguit 0,24. In 3 uur opname (Radio 2, Radio 1, 3FM) geen vals alarm, en de twee blokken van 3FM om 23:00
  (niet gebruikt bij het maken) ook allemaal gevonden (start daar 0,79 en 0,90). De worklet wacht 0,5 s na de eerste
  treffer en kiest de hoogste score (`PICK_FRAMES`). Drempel van beide: 0,55.
- **Verloop** (live): reclame ..-22:00:07, nieuws+weer, reclame 22:02:05-22:04:37, nummer. En 22:57:48-23:00:14,
  nieuws, 23:02:31-23:04:22, nummer. Eén blok duurde 1:50 tot 2:30.
- `newsNow()` in `app.js`: nieuws begint na de eindjingle van het eerste blok (max `news.maxSec` 200 s) en stopt bij
  de volgende startjingle. Geen enkele jingle gehoord: nieuws vanaf hh:+0:20 (`fallbackSec`).
- **App pas geopend na hh:+1:15** (`listenBySec`, v16): dan kan het tweede blok al bezig zijn en is de startjingle gemist, dus
  geen "Nieuws". Tot v15 telde dan het hele venster: wie om 11:02:30 opende hoorde 2 minuten reclame op normaal volume
  (nagespeeld met de opname van 26-12). Herkenning niet beschikbaar: nieuws alleen van +0:20 tot +1:30 (`blindToSec`).
- Na een startjingle blijft het reclame tot de eindjingle, een nieuw nummer of `ads.blockSec` (270 s).
- **Einde van een nummer**: ziet de titelstream de titel verdwijnen, dan stopt "muziek" ~1 s na de
  wissel in plaats van ~15-20 s later (`sure` in `songsOf()`, `icy.tailSec`). Zonder titelstream: ruime marge zoals eerst.
- **Begin van een nummer**: het geluid gaat ~20 s te vroeg hard, behalve als er herkende reclame loopt: dan pas
  ~8 s vooraf (`icy.leadSec`). Een nummer begint 2-16 s na `startdatetime` (live-kant).
- **Live getest** om 23:00 in Chromium, v12 en v13 naast elkaar: v12 hard van 22:59:07 tot het nummer; v13 zacht
  om 22:58:12, nieuws hard 23:00:36, zacht 23:02:55, hard 23:04:44 (app-tijd = live + 22 s).
- **Blijft hoorbaar**: de sponsormelding ("mede mogelijk gemaakt door...", ~9 s) door het eind van het nummer heen,
  en de startjingle zelf. **Leren** van reclames werkt alleen als er tussengeluiden zijn.

## iPhone (v16, klacht 26-12: "op mijn telefoon speelt ie de reclame gewoon af")
De app was alleen voor Android gemaakt; de klacht kwam van iemand anders uit de groep (toestel toen onbekend).
- **Probleem**: op iOS (alle browsers draaien op WebKit) is `audio.volume` alleen-lezen, en `createMediaElementSource()` krijgt
  van een live Icecast-stream geen geluid (WebKit-bug 180696). Volume en herkenning doen dan niets, en de app merkte dat niet.
- **Oplossing**: `speler.js` haalt de MP3 zelf op (`fetch`), pakt hem uit met mpg123 (WebAssembly) en plant het geluid in Web Audio.
  Daarna dezelfde keten als op Android (`buildGraph()`), dus zelfde regels en vertragingen. Uitgang op iOS: `MediaStreamDestination`
  -> `<audio>.srcObject` (voor scherm uit en vergrendelscherm), met `navigator.audioSession.type = "playback"`.
- **Keuze** (`wantOwn()`): iOS, of `audio.volume` niet te zetten, of `?speler=eigen` in de link (testen). Ander toestel: gewone
  speler, maar komt er na 5 s spelen niets in Web Audio binnen (`checkSignal()`), dan stapt de app over.
- **Terugval**: lukt de eigen speler niet, dan `<audio>` zonder Web Audio (`startPlain()`), met dempen in plaats van zachter (alleen met
  het scherm aan, anders kan iOS de pagina stilzetten). Geavanceerd > Speler > Eenvoudig zet dit met de hand aan.
- **Getest**: nagebootste iPhone in Chromium (reclame -33 dB, muziek -14 dB; v15 bleef vol) en in echte WebKitGTK 2.52 (`apt-get install
  webkit2gtk-driver`, met WebKitWebDriver). **Nog niet op een echte iPhone**: let op scherm uit, vergrendelscherm, telefoongesprek.
- Het logboek begint met "Speler: eigen/gewoon/eenvoudig · toestel": vraag bij een klacht om een screenshot daarvan.

## Automatische reclameherkenning (v6, bijgesteld in v7)
**Let op**: het tussengeluid kwam op 25-12 op Radio 2 niet voor en blokken hebben nu wél een startjingle; zie hierboven.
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
  Nederlandse lokale tijd zonder tijdzone; `parseNpoTime()` rekent ze om. CORS werkt.
  **v9: de app vraagt hem elke 3 s op met een unieke `?t=`** (tijdens afspelen; v17: daarbuiten elke 10 s), voegt elke
  lijst samen met wat hij al had (`trackMap`, op `startdatetime`, na een uur vergeten) en houdt bij
  een fout de oude lijst. Daarvoor (v8): elke 5 s via de CDN, en bij een fout `tracks = []`.
  - **CDN**: `cache-control: public, s-maxage=15, max-age=5`, header `x-cache-status` HIT/MISS/STALE.
    Met een unieke query (`?t=...`) altijd MISS, dus vers van de bron (CORS blijft werken).
  - **Gemeten 19-12** (elke 3 s, beide manieren): nieuw nummer zichtbaar via CDN na 13, 24, 18 s;
    met `?t=` na 10, 12, 10 s. De bron zelf loopt dus ~10-12 s achter op `startdatetime`.
  - **Servers lopen soms even uiteen**: in de live-test om 10:14 (19-12) gaf een verse lijst het
    nieuwe nummer, de volgende 3 s later weer niet, daarna wel. Zonder samenvoegen geeft dat een
    knipperend "nummer weg". Daarom `trackMap`.
  - **De klacht van 19-12** ("tweede nummer vlak na het eerste, met een jingle ertussen, ging op
    zacht", 2x op een ochtend): met alleen de tracklijst (ICY werkte toen kennelijk niet) dekt de
    marge van nummer A tot `A.eind + 36 s`. Nummer B hoor je ~29 s na `B.start`, maar via de CDN
    plus 5 s pollen stond B er soms pas na ~40 s in: B begon hard (marge van A), ging dan ~10 s
    zacht en daarna weer hard. Nagespeeld in `tools/e2e-achterelkaar.js` (v8: 14 s zacht).
    Mogelijke reden dat ICY niet hielp: een **hangende verbinding** (geen fout, geen data, bijv. bij
    wisselen wifi/4G) werd in v8 nooit opgemerkt; ICY viel dan stil weg. v9: waakhond (15 s geen
    data = opnieuw verbinden), opnieuw verbinden na 3 s (was 10 s; lukt het niet: 6, 12, 24, max 30 s), en wat al gezien was blijft
    bewaard (`icy.past`, in live-tijd) in plaats van gewist. Het logboek meldt nu
    "Titels uit de stream: verbonden / geen verbinding", "Tracklijst niet bereikbaar" en bij elke
    wissel de bron: "Nu: Muziek (tracklijst)" of "(stream)". Vraag de gebruiker bij een klacht om
    het logboek (uitklappen, screenshot).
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

## Top 2000 (v11, gemeten op 25-12-2026)
- **Voor iedereen hetzelfde scherm** (v15, uitdrukkelijke wens van de gebruiker): "Onze Top 2000" met de favorieten
  van Gerrit, Golan, Jur en Ronald, gelijkwaardig naast elkaar. **Geen** keuze "wie ben jij", geen inlog, geen lijst per
  telefoon: ook wie geen lijst heeft gedeeld (bijv. een oom) ziet precies hetzelfde. Geef niemand een voorkeursplek in
  tekst of code ("jouw", "je vrienden"). Oude sleutel `radiofix.mijntop` en links met `#mijntop=` worden genegeerd.
- **Feestje (v18, wens van de gebruiker)**: begint er een favoriet van iemand met een `photo` (Jur, Golan, Ronald), dan komt die foto
  groot in beeld met confetti (`feest.js`, ~4,6 s, tikken = meteen klein), vliegt naar de "Nu"-kaart en blijft daar klein staan tot
  het nummer voorbij is. Kozen er twee hetzelfde nummer, dan komen ze samen. `renderParty()` in `top2000.js` bepaalt wanneer:
  één keer per nummer, alleen met de pagina in beeld, en tijdens het luisteren pas als je het nummer echt hoort beginnen (`inMs` in
  `radiofix:now`; de kaart weet het nummer ~20 s eerder). Nog niet op afspelen getikt: meteen. Geen invloed op het geluid.
  **Uitproberen** zonder te wachten: `?feest=jur` of `?feest=golan,ronald` achter de link. Werkt één keer per link (v21): daarna haalt de app
  het uit de link, en de kaart zegt "Voorbeeld van het feestje". Tot v20 stond er dan "★ Favoriet van Jur" en een verkeerde positie bij het
  nummer dat echt speelde, bij elke keer vernieuwen opnieuw, ook als de app zichzelf bijwerkte (klacht 26-12).
  - **Foto's** (`fotos/<naam>.webp`, 560x700, doorzichtig): persoon losgeknipt (rembg, model `birefnet-portrait`, één foto per proces
    vanwege geheugen) op een cirkel in de kleuren uit `config.js` (midden 280,440, straal 250, witte rand 14), hoofd steekt erbovenuit.
    Anderen op de foto zijn weggehaald. Ze staan bewust niet in `FILES` van `sw.js`: ontbreekt er één, dan mislukt anders de hele
    installatie. Foto niet te laden: eerste letter op een gekleurde cirkel. De repo is openbaar: alleen foto's toevoegen met akkoord.
- **Vorige nummers (v20, wens van de gebruiker)**: uitklapkaart onder "Over ...", met de laatste 5 nummers (knop "Meer nummers": +10).
  Elke rij klapt open met hetzelfde als bij het nummer van nu (verhaal, grafiek, link). `renderPast()` in `top2000.js`; `app.js` stuurt
  alleen `played` (wat NPO meldde, max 60) en `heardAt` mee in `radiofix:now`, los van `tracks` (dat het geluid stuurt).
  - `/api/tracks` geeft de laatste **50** nummers (~5 uur), dus de lijst klopt meteen, ook als je de app net opent.
  - Fouten van NPO (26-12): soms hetzelfde nummer twee keer (om 16:14 stond er nog eens "#1488: Get Lucky", terwijl het schema daar
    1487, Level 42, heeft) en niets van 17:38 tot 19:29. Dubbel = één rij; ontbrekende posities komen uit het schema, met "rond" voor de tijd.
  - Nummers buiten de Top 2000 staan er wel in, maar zonder grafiek. Een opengeklapte rij blijft staan als er een nummer bij komt.
- **Lijsten**: `top2000.people` in `config.js` (`{name, pos, missed}`), alleen voornamen (de repo is openbaar: geen
  achternaam, mailadres, mail of link naar de stemlijst erbij zetten). Iemand erbij = een regel toevoegen; de rij "Per
  persoon", de uitklapper met statistieken en de badge komen vanzelf.
- **Een stemlijst lezen**: `npo.nl/luister/stem/.../inzending/<id>` (host `npo.nl` staat toe in de omgeving `radio-fix`);
  naam en 35 nummers staan in de `self.__next_f`-data (`userName`, `tracks`). Koppelen aan de lijst op artiest en titel, en
  de rest met de hand nalopen (schrijfwijze verschilt: "BelgiÎ", "It's All Coming Back To Me").
- **Titel met positie**: `/api/tracks` geeft nu `"#1847: Dancing In The Street"`; de ICY-titel niet. `app.js`
  haalt de positie eraf (`nr`), anders gold hetzelfde nummer als "nieuw" en ging reclame te vroeg hard.
- **Lijst**: `https://www.nporadio2.nl/api/charts/npo-radio-2-top-2000-van-2026-12-25` (1,6 MB, CORS OK): positie,
  vorig jaar (0 = stond er niet in), `broadcastUnixTime`, hoes, `detailUrl` (ontbreekt bij 166), `historyUrl`.
  47 `id`'s zijn `null`: niet als sleutel gebruiken. Compact bewaard in `radiofix.top2000`, elke 6 uur opnieuw.
  Geplande tijd week op 25-12 (46 nummers) hooguit ~2,5 min af van de echte.
- **Posities per jaar**: `/api/statistics/search/track/<titel>` of `search/tracks/<artiest>` -> `id`, dan
  `/api/statistics/positions/track/<id>` (ook `release_year`). Namen verschillen soms, dus soepel zoeken en
  controleren dat de positie van dit jaar klopt (52 van 52 willekeurige nummers gevonden).
- **Grafiek**: as altijd 1 tot 2000 (wens van de gebruiker); inzoomen naar een gebied kan, nooit buiten 1-2000.
- De verhalen van NPO staan alleen in de HTML van de `detailUrl`, zonder CORS: de app linkt ernaar.
- **Volgend jaar**: `top2000` in `config.js` aanpassen (`edition`, `chartUrl`, `from`, `to`, `people`).

## Ontwikkelomgeving (Claude Code cloud)
- De cloud-omgeving **`radio-fix`** staat `icecast.omroep.nl`, `www.nporadio2.nl`, `nporadio2.nl`, `npo.nl` en (v22)
  `stream.player.arrow.nl`, `www.arrow.nl`, `arrow.nl` en `stream.gal.io` toe. `gerrritvt.github.io` staat er **niet** in: test lokaal.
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
  ICY-stream met scherm uit, hapert het geluid niet, werken ⏭/⏮ in de meldingsbalk? Sinds v9
  laat het logboek zien of de titels uit de stream binnenkomen en waar muziek aan herkend werd.
- **Stil (duckLevel 0) en Chrome**: is een tabblad 30 s stil en 5 min op de achtergrond, dan kan
  Chrome timers tot 1x per minuut beperken ("intensive throttling"; geldt niet voor hoorbare
  tabbladen). Met "Stil" zou `update()` dan te laat kunnen komen. Niet gemeten; "Heel zacht"
  (standaard) is hoorbaar en heeft dit niet.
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
- **Manifest-shortcuts** (lang drukken op het app-icoon). Risico: een shortcut herlaadt de
  pagina en stopt de audio. Onderzoek `launch_handler: {client_mode: "focus-existing"}` en
  `launchQueue` op Android.
- Robuustheid: herstart bij een netwerkwissel (wifi ↔ 5G) en bij `stalled`-events; een
  foutmelding in de UI als afspelen niet start.
