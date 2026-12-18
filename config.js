// Instellingen die nog geverifieerd moeten worden tegen de echte NPO-bronnen.
window.RADIO_CONFIG = {
  // Live stream van NPO Radio 2 (MP3).
  streamUrl: "https://icecast.omroep.nl/radio2-bb-mp3",

  // Bron voor "wat speelt er nu": lijst gedraaide nummers van NPO Radio 2.
  nowPlayingUrl: "https://www.nporadio2.nl/api/tracks",

  // Hoe vaak de "nu"-info opgehaald wordt (ms).
  pollMs: 5000,

  // Hoeveel seconden de stream achterloopt op de klok (gemeten: ~4-8 s).
  streamDelaySec: 6,
  // Marge rond begin/eind van een nummer: liever te vroeg harder dan iets missen.
  songMarginSec: 4,

  // Nieuws: begint rond het hele uur. Venster in seconden t.o.v. hh:00:00,
  // inclusief de vertraging van de stream. Wordt bijgesteld na testen.
  // Gemeten 18-12 10:00: nieuws liep ca. hh:00:35 - hh:03:10 (streamtijd).
  news: { startOffsetSec: 30, durationSec: 170 },

  // Automatisch herkende reclame (zie jingles.js en detector-worklet.js).
  // Gemeten 18-12: tussen twee STER-tussengeluiden zit maximaal ~31 s (reclame van 30 s).
  // quietAfterSec: zo lang stil na het laatste reclamesignaal als de eindjingle gemist wordt.
  // maxSec: nooit langer stil dan dit per blok (blokken duurden 2,5 en 3,2 min).
  // learnThreshold: drempel voor geleerde reclames (0-1). Buiten reclameblokken gemeten: max 0.41.
  // Een nieuw nummer zet het geluid altijd meteen weer aan.
  ads: { quietAfterSec: 50, maxSec: 360, learnThreshold: 0.65 },

  // Zelfde nummer als ?v= in index.html: voor de bestanden van de AudioWorklet.
  assetVersion: 6,
};
