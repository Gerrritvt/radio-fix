// Instellingen, gemeten tegen de echte NPO-bronnen (zie CLAUDE.md).
window.RADIO_CONFIG = {
  // Zenders (v22). NPO Radio 2 gebruikt alles hieronder; een andere zender vervangt wat bij hem anders is.
  // Leeg (""/null/[]) = die bron is er niet. kinds: de onderdelen die de app bij deze zender uit elkaar kan houden.
  // jingles: luistert de app naar geluidjes rond de reclame (jingles.js)? learnAds: leert hij ook de reclames zelf?
  name: "NPO Radio 2",
  nowLabel: "Nu op Radio 2",
  jingles: true,
  learnAds: true,
  sampleRate: 48000,
  newsBy: "NOS",
  adsBy: "STER",
  kinds: ["music", "news", "weather", "traffic", "dj", "ads"],
  stations: {
    radio2: {},
    arrow: {
      name: "Arrow Classic Rock",
      nowLabel: "Nu op Arrow",
      streamUrl: "https://stream.player.arrow.nl/arrow",
      sampleRate: 44100,
      streamKbps: 192,
      // Reclame vooraf (v23, zie beginSync in app.js en vergelijk.js). threshold: dezelfde uitzending scoort 0,93 of hoger, al het
      // andere hooguit 0,80. softSec: hoogstens zo lang zacht beginnen zolang de app het nog niet weet. spotAfterSec: zoveel seconden
      // geluid zonder gelijkenis = reclame. maxSpotSec: daarna hoe dan ook geluid aan.
      // songTailSec: zolang na het opgegeven eind blijft een nummer hard als de vertraging precies gemeten is.
      compare: { threshold: 0.87, softSec: 4, spotAfterSec: 3, maxSpotSec: 75, songTailSec: 72 },
      // Nummer van nu, de tien ervoor, en of er nieuws of reclame is (arrowSongs in app.js). Rustig vragen: dit is hun eigen site.
      nowPlayingUrl: "https://www.arrow.nl/api/nowplaying",
      format: "arrow",
      pollMs: 10000,
      idlePollMs: 30000,
      programmeUrl: "",
      icy: null,                       // titels in de stream zijn er wel, maar een browser mag ze niet opvragen
      endHintSec: 30,                  // nextPollAt is steeds het eind van het nummer + 30 s
      // Gemeten 2-1-2027: je loopt 35-37 s achter op live (in Chromium 35,3), en live loopt 33-42 s achter op de begintijden.
      // Het eind van een nummer hoor je 68-70 s na het opgegeven eind; met songMarginSec erbij blijft het hard tot 76 s.
      bufferLagSec: 35,
      streamDelayMinSec: 70,
      streamDelayMaxSec: 72,
      heardAfterSec: 76,
      maxGapSec: 240,                  // langer geen nummer: lijst staat waarschijnlijk stil, geluid aan (nieuwsblok: 151 s, reclame: 134 s)
      planGraceSec: null,
      schedule: [],
      // Een reclameblok heeft vooraan een vast geluidje (3 van de 3 blokken, score 0,92-0,98; al het andere hooguit 0,81), soms pas
      // na een eerste spotje van de overheid. Het stopt bij het volgende nummer in de lijst (blokken: 134 tot 146 s), anders na blockSec.
      learnAds: false,
      startWithinSec: 60,
      trackLiveLagSec: 39,
      ads: { quietAfterSec: 32, blockSec: 200, maxSec: 200, learnThreshold: 0.75 },
      kinds: ["music", "news", "dj", "ads"],
      newsBy: "Arrow",
      adsBy: "Arrow",
    },
  },

  // Live stream van NPO Radio 2 (MP3).
  streamUrl: "https://icecast.omroep.nl/radio2-bb-mp3",

  // Bron voor "wat speelt er nu": lijst gedraaide nummers van NPO Radio 2.
  nowPlayingUrl: "https://www.nporadio2.nl/api/tracks",
  // Programma en presentator (bovenin en tussen de nummers).
  programmeUrl: "https://www.nporadio2.nl/api/miniplayer/info?channel=npo-radio-2",

  // Hoe vaak de tracklijst opgehaald wordt (ms) tijdens afspelen. Met een unieke ?t= in
  // de URL, zodat de CDN van NPO (15 s cache) niet tussen zit.
  pollMs: 3000,
  // Zolang je nog niet op afspelen hebt getikt (en de pagina in beeld is): rustiger, ~5 kB per keer.
  idlePollMs: 10000,

  // Titels meelezen uit de stream zelf (ICY), via de zuinige AAC-stream van 32 kbps
  // (~15 MB per uur extra). De titel wisselt precies als een nummer begint; de tracklijst
  // meldt het soms pas ~30 s later. lagMaxSec: hoe lang na het eind (live) het nummer in de
  // app nog kan doorklinken (Icecast-buffer van ~22 s plus marge). tailSec: marge als de stream
  // de titel echt zag verdwijnen (de titelstream loopt zelf al 2-6 s achter).
  // leadSec: tijdens herkende reclame gaat het geluid zoveel seconden vóór het nummer weer hard.
  icy: { url: "https://icecast.omroep.nl/radio2-sb-aac", idlePattern: "NPO Radio ?2", lagMaxSec: 30, tailSec: 1, leadSec: 8 },

  // Hoeveel seconden je de stream later hoort dan de tijden in de NPO-tracklijst.
  // Gemeten 18-12: de live-kant van de stream loopt ~8 s achter, en Icecast stuurt bij
  // het verbinden ~22 s extra audio mee waar de browser vooraan in begint. Dus meestal
  // ~30 s, maar het hangt af van wanneer je verbond. Een nummer telt daarom als "muziek"
  // van (begin + min) tot (eind + max): liever te lang hard dan iets missen.
  streamDelayMinSec: 4,
  streamDelayMaxSec: 32,
  // Zo lang na startdatetime hoor je een nummer meestal echt beginnen. Voor "Nummer bewaren" (welk nummer hoor je nu echt?).
  heardAfterSec: 30,
  // Vangnet, alleen als de Top 2000 aanstaat: zoveel seconden nadat een nummer volgens het schema had moeten beginnen en NPO nog niets
  // meldt, gaat het geluid aan (npoMissing in app.js). Gemeten 26-12 (74 nummers): binnen een uur begon een nummer hooguit
  // 75 s later dan verwacht, het eerste na het nieuws hooguit 103 s.
  planGraceSec: { sameHour: 90, afterNews: 150 },
  // Zoveel seconden na startdatetime begint een nummer minstens aan de live-kant (gemeten 25-12: 2 tot
  // 16 s). Voorzichtig op 0. Alleen gebruikt tijdens herkende reclame.
  trackLiveLagSec: 0,
  // Startgeluid van een reclameblok binnen zoveel seconden na het eind van een nummer: het nummer is echt voorbij.
  startWithinSec: 20,
  // Extra marge rond begin/eind van een nummer.
  songMarginSec: 4,

  // Zoveel seconden hoor je de app achter op de live-kant van de stream (Icecast-buffer bij
  // het verbinden; haperingen daarna meet de app zelf).
  bufferLagSec: 22,

  // Vaste onderdelen rond het uur, in seconden na het hele uur, gemeten aan de live-kant van
  // de stream. Er is geen vast geluidje voor nieuws, weer of verkeer gevonden, dus dit is een
  // schatting op tijd. Telt alleen als er geen nummer speelt en geen reclame herkend is.
  // Gemeten 18-12 (live-kant):
  //   nieuws 10:00:35-10:03:10, 11:01:41-11:04:33, 11:58:51-12:00:58, 17:02:50-17:04:46
  //     (om 17:00 eerst STER tot 17:02:30, aankondiging DJ, weer aan het eind 17:04:34-17:04:46)
  //   verkeer 17:05:46-17:06:18 (na het nieuws), 16:31:40-16:32:23 (halfuur)
  //   weer door de DJ 16:31:03-16:31:19 (halfuur)
  //   25-12 (Top 2000): reclame 21:5x-22:00:07, nieuws+weer 22:00:16-22:02:00, reclame 22:02:05-22:04:37;
  //     reclame 22:57:48-23:00:14, nieuws 23:00:14-23:02:30, reclame 23:02:31-23:04:22
  // Het nieuwsvenster is dus ruim en bevat ook reclame; news (hieronder) bepaalt wat echt nieuws is.
  // slot (alleen nieuws): het hele uur waar het bulletin bij hoort.
  schedule: [
    { kind: "news",    from: -75,  to: 290, slot: 0 },
    { kind: "traffic", from: 290,  to: 400 },
    { kind: "weather", from: 1845, to: 1895 },
    { kind: "traffic", from: 1895, to: 2000 },
  ],

  // Automatisch herkende reclame (zie jingles.js en detector-worklet.js).
  // Gemeten 18-12: tussen twee STER-tussengeluiden zit maximaal ~31 s (reclame van 30 s).
  // quietAfterSec: zo lang reclame na het laatste reclamesignaal als de eindjingle gemist wordt.
  // (Om 17:02 praatte de DJ door de eindjingle heen en begon het nieuws 28 s na het laatste
  // tussengeluid; met 50 s viel het begin van het nieuws weg.)
  // maxSec: nooit langer reclame dan dit per blok (blokken duurden 2,5 tot 4,3 min).
  // learnThreshold: drempel voor geleerde reclames (0-1). Gemeten buiten reclameblokken en
  // buiten nummers: max 0.60; een herhaalde reclame scoort 0.96-0.99.
  // Een nieuw nummer zet het geluid altijd meteen weer aan.
  // blockSec: zo lang reclame na een startjingle als de eindjingle gemist wordt.
  ads: { quietAfterSec: 32, blockSec: 270, maxSec: 360, learnThreshold: 0.75 },

  // Wanneer binnen het nieuwsvenster (schedule) is het echt nieuws? Zie newsNow() in app.js.
  // Seconden t.o.v. het hele uur (live-kant), behalve maxSec (vanaf de eindjingle).
  // listenBySec: pas later begonnen met luisteren? Dan weet de app niet of het blok na het nieuws al bezig is
  // (vroegste start daarvan 25/26-12: rond hh:+1:30). blindToSec: zonder herkenning telt nieuws tot hier.
  news: { blockBeforeSec: 300, endBeforeSec: 170, maxSec: 200, fallbackSec: 20, listenBySec: 75, blindToSec: 90 },

  // Top 2000: staat sinds v24 uit en in een eigen map, helemaal los van de app. Weer aanzetten: maak hier `true` van en
  // zet de nieuwe lijst klaar in top2000/config.js (stappen in top2000/LEESMIJ.md).
  top2000: false,

  // Zelfde nummer als ?v= in index.html: voor de bestanden van de AudioWorklet.
  assetVersion: 24,
};
