// Instellingen die nog geverifieerd moeten worden tegen de echte NPO-bronnen.
window.RADIO_CONFIG = {
  // Live stream van NPO Radio 2 (MP3).
  streamUrl: "https://icecast.omroep.nl/radio2-bb-mp3",

  // Bron voor "wat speelt er nu": lijst gedraaide nummers van NPO Radio 2.
  nowPlayingUrl: "https://www.nporadio2.nl/api/tracks",

  // Hoe vaak de "nu"-info opgehaald wordt (ms).
  pollMs: 5000,

  // Hoeveel seconden je de stream later hoort dan de tijden in de NPO-tracklijst.
  // Gemeten 18-12: de live-kant van de stream loopt ~8 s achter, en Icecast stuurt bij
  // het verbinden ~22 s extra audio mee waar de browser vooraan in begint. Dus meestal
  // ~30 s, maar het hangt af van wanneer je verbond. Een nummer telt daarom als "muziek"
  // van (begin + min) tot (eind + max): liever te lang hard dan iets missen.
  streamDelayMinSec: 4,
  streamDelayMaxSec: 32,
  // Extra marge rond begin/eind van een nummer.
  songMarginSec: 4,

  // Nieuws: begint rond het hele uur. Venster in seconden t.o.v. hh:00:00,
  // inclusief de vertraging van de stream. Wordt bijgesteld na testen.
  // Gemeten 18-12 10:00: nieuws liep ca. hh:00:35 - hh:03:10 (streamtijd).
  news: { startOffsetSec: 30, durationSec: 170 },

  // Automatisch herkende reclame (zie jingles.js en detector-worklet.js).
  // Gemeten 18-12: tussen twee STER-tussengeluiden zit maximaal ~31 s (reclame van 30 s).
  // quietAfterSec: zo lang stil na het laatste reclamesignaal als de eindjingle gemist wordt.
  // maxSec: nooit langer stil dan dit per blok (blokken duurden 2,5 en 3,2 min).
  // learnThreshold: drempel voor geleerde reclames (0-1). Gemeten buiten reclameblokken en
  // buiten nummers: max 0.60; een herhaalde reclame scoort 0.96-0.99.
  // Een nieuw nummer zet het geluid altijd meteen weer aan.
  ads: { quietAfterSec: 50, maxSec: 360, learnThreshold: 0.75 },

  // Zelfde nummer als ?v= in index.html: voor de bestanden van de AudioWorklet.
  assetVersion: 6,
};
