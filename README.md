# Radio Fix

NPO Radio 2 luisteren op je telefoon, en zelf kiezen wat je hoort: muziek wel, reclame niet, nieuws
af en toe. Een nummer mis je nooit.

**Open de app:** https://gerrritvt.github.io/radio-fix/ (in Chrome: ⋮ → *Toevoegen aan startscherm*)

## Zo ziet het eruit
Bovenaan de speler: wat er nu speelt, of het hard of zacht staat, en de afspeelknop. Daaronder
**Wat je hoort**, in één oogopslag. Met **Aanpassen** kies je per onderdeel. **Hoe werkt het?** en
**Geavanceerd** (sneltoetsen, volume gelijk trekken, logboek) zijn dichtgeklapt.

## Wat wil je horen?
Per onderdeel een schakelaar. Aan = normaal volume, uit = zachter (stil, heel zacht of zacht).

| Onderdeel | Standaard | Hoe de app het herkent |
|---|---|---|
| Muziek | aan | NPO-tracklijst en de titel in de stream zelf (wisselt precies bij het begin van een nummer) |
| Nieuws | aan, **hoogstens 1× per 2 uur** (instelbaar: elk uur, per 2, 3 of 4 uur) | rond het hele uur (op tijd geschat), met het weer erbij |
| Weer | aan | weerpraatje rond half (op tijd geschat) |
| Verkeer | aan | na het nieuws en rond half (op tijd geschat) |
| DJ en tussendoor | uit | alles tussen de nummers dat niets anders is |
| Reclame | uit | STER-geluidjes tussen en na de reclames, plus reclames die de app geleerd heeft |

Muziek gaat altijd voor: zodra een nummer begint, geldt de schakelaar van Muziek. Bij twijfel blijft
het geluid aan.

## Verder
- **Volume gelijk trekken**: luide reclames en jingles springen er niet meer bovenuit.
- **Stil tot volgende nummer** en **Stil voor X minuten** (standaard 3).
- **Toch harder**: 5 minuten alles op normaal volume.
- **Sneltoetsen** in de meldingsbalk, op het vergrendelscherm en op de koptelefoon: ⏭ = stil, ⏮ = weer harder.
- De app leest de titel mee uit een tweede, zuinige stream (32 kbps, ~15 MB per uur extra), zodat
  het begin van een nummer nooit zacht blijft. Daarnaast vraagt hij elke 3 s de tracklijst op.
- Weet de app even niet wat er speelt (geen tracklijst én geen titels uit de stream), dan blijft
  het geluid aan. Het **logboek** laat zien waaraan een nummer herkend werd.

Technische details en overdracht: zie [CLAUDE.md](CLAUDE.md).
