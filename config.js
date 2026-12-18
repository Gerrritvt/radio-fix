// Instellingen die nog geverifieerd moeten worden tegen de echte NPO-bronnen.
window.RADIO_CONFIG = {
  // Live stream van NPO Radio 2 (MP3).
  streamUrl: "https://icecast.omroep.nl/radio2-bb-mp3",

  // Bron voor "wat speelt er nu". Wordt ingevuld zodra getest is welke
  // NPO-bron werkt vanuit de browser. null = geen metadata (dan wordt nooit
  // automatisch zachter gezet, behalve het nieuws als dat aan staat).
  nowPlayingUrl: null,

  // Hoe vaak de "nu"-info opgehaald wordt (ms).
  pollMs: 15000,

  // Nieuws: begint rond het hele uur. Venster in seconden t.o.v. hh:00:00,
  // inclusief de vertraging van de stream. Wordt bijgesteld na testen.
  news: { startOffsetSec: 0, durationSec: 180 },
};
