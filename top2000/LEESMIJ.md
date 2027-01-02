# Top 2000: staat uit, klaar voor volgend jaar

Alles van de Top 2000 (info per nummer, verloop door de jaren, favorieten van de groep, feestje met foto en confetti) staat sinds
v24 (2-1-2027) in deze map, op verzoek van de gebruiker. De app laadt hier niets van zolang er in `../config.js` `top2000: false` staat.

## Weer aanzetten
Het makkelijkst: vraag Claude Code in deze repo **"Zet de Top 2000 weer aan voor dit jaar"**, en stuur de links naar de stemlijsten mee.

Zelf, op de telefoon (github.com, bestand openen, potloodje):
1. `config.js` in de hoofdmap: maak van `top2000: false` `top2000: true`. Na een minuut staat alles er weer, nog wel met de lijst en
   de favorieten van 2026.
2. `top2000/config.js`: pas aan voor het nieuwe jaar:
   - `edition` en `chartUrl`: de datum in het adres (`...top-2000-van-2026-12-25`). NPO zet de lijst pas in december online;
   - `from` en `to`: begin en eind van de uitzending;
   - `people`: per persoon de posities in de nieuwe lijst (`pos`) en wat de lijst niet haalde (`missed`).
3. Verhoog het versienummer (zie `../CLAUDE.md`), dan pakken telefoons het meteen op.

Weer uit: `top2000: false`.

## Controleren
Na elke grotere wijziging aan de app, ook als de Top 2000 uitstaat (de tests zetten hem zelf aan, via `tools/aan.js`). Start
`python3 -m http.server 8123` in de hoofdmap, en dan `node top2000/tools/<naam>.js stukje.mp3`. Alle vier moeten "Alles goed" geven:
`e2e-top2000.js`, `e2e-vorige.js`, `e2e-feest.js`, `e2e-storing.js`. Het filmpje: `feest-filmpje.js`.

## Bestanden
- `start.js`: laadt de rest. Wordt alleen door `app.js` aangeroepen als de schakelaar aanstaat.
- `config.js`: `window.TOP2000_CONFIG`, de lijst en de groep.
- `top2000.js` (v11): zet zijn eigen stukjes in de pagina (hoes, positie, "Over dit nummer", "Onze Top 2000") en luistert naar
  `radiofix:now` uit `app.js`. Neemt "Vorige nummers" over van `../nummers.js` (`pastElsewhere`), met de hartjes erbij. **Los van het
  geluid**: stuurt alleen het uitzendschema terug (`window.RadioSchema`, het vangnet hieronder).
- `verhalen.js` (v11): korte, zelfgeschreven verhalen `[artiest, titel, jaar, verhaal]`. Geen teksten van NPO overnemen.
- `feest.js` (v18): het feestje. `fotos/`: de foto's. `top2000.css`: de opmaak.
- In `app.js` zelf bleef staan: de positie van de titel halen ("#1847: ...") en `npoMissing()`. Zonder schema doet dat laatste niets.

## Hoe het werkt (gemeten op 25-12-2026)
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
  - **Foto's** (`top2000/fotos/<naam>.webp`, 560x700, doorzichtig): persoon losgeknipt (rembg, model `birefnet-portrait`, één foto per proces
    vanwege geheugen) op een cirkel in de kleuren uit `top2000/config.js` (midden 280,440, straal 250, witte rand 14), hoofd steekt erbovenuit.
    Anderen op de foto zijn weggehaald. Ze staan bewust niet in `FILES` van `sw.js`: ontbreekt er één, dan mislukt anders de hele
    installatie. Foto niet te laden: eerste letter op een gekleurde cirkel. De repo is openbaar: alleen foto's toevoegen met akkoord.
- **Vorige nummers (v20, wens van de gebruiker)**: uitklapkaart onder "Over ...", met de laatste 5 nummers (knop "Meer nummers": +10).
  Elke rij klapt open met hetzelfde als bij het nummer van nu (verhaal, grafiek, link). `renderPast()` in `top2000.js`; `app.js` stuurt
  alleen `played` (wat NPO meldde, max 60) en `heardAt` mee in `radiofix:now`, los van `tracks` (dat het geluid stuurt).
  - `/api/tracks` geeft de laatste **50** nummers (~5 uur), dus de lijst klopt meteen, ook als je de app net opent.
  - Fouten van NPO (26-12): soms hetzelfde nummer twee keer (om 16:14 stond er nog eens "#1488: Get Lucky", terwijl het schema daar
    1487, Level 42, heeft) en niets van 17:38 tot 19:29. Dubbel = één rij; ontbrekende posities komen uit het schema, met "rond" voor de tijd.
  - Nummers buiten de Top 2000 staan er wel in, maar zonder grafiek. Een opengeklapte rij blijft staan als er een nummer bij komt.
- **Lijsten**: `people` in `top2000/config.js` (`{name, pos, missed}`), alleen voornamen (de repo is openbaar: geen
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
- `top2000/tools/e2e-storing.js` (nepklok) moet "Alles goed" geven.

