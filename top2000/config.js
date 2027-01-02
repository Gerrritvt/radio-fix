// Top 2000: de lijst en de favorieten van de groep. Doet alleen mee als `top2000: true` in ../config.js staat.
// Volgend jaar: edition, chartUrl, from, to en people aanpassen (zie LEESMIJ.md). Heeft geen invloed op het geluid.
// from/to: de uitzending, met wat marge. doneAfterMin: zoveel minuten na de geplande tijd geldt een nummer als geweest.
window.TOP2000_CONFIG = {
  edition: "2026-12-25",
  chartUrl: "https://www.nporadio2.nl/api/charts/npo-radio-2-top-2000-van-2026-12-25",
  from: Date.parse("2026-12-24T23:00:00+01:00"),
  to: Date.parse("2027-01-01T01:00:00+01:00"),
  refreshHours: 6,
  doneAfterMin: 12,
  // De groep: iedereen ziet dezelfde app met alle lijsten naast elkaar. Alleen voornamen (de repo is
  // openbaar). Iemand erbij: een regel toevoegen, de app maakt de rest vanzelf.
  // pos = posities in deze editie, missed = nummers die de lijst niet haalden.
  // photo en colors (v18): wie een foto heeft, krijgt een feestje als zijn of haar favoriet begint (feest.js).
  people: [
    { name: "Gerrit",
      pos: [1898, 1749, 1144, 997, 902, 708, 676, 619, 613, 519, 489, 235, 223, 186, 161, 135, 94, 92, 69, 67, 58, 47, 44, 22, 19, 17, 9, 8, 3],
      missed: [
        { artist: "Tame Impala", title: "Cause I'm A Man" },
        { artist: "Coldplay", title: "Coloratura" },
        { artist: "The Teskey Brothers", title: "Rain" },
        { artist: "Rod Stewart", title: "Forever Young" },
        { artist: "Pink Floyd", title: "Have A Cigar (Albumversie)" },
        { artist: "Monolink, Artbat", title: "Return to Oz - Artbat Remix" },
      ] },
    { name: "Golan", photo: "top2000/fotos/golan.webp", colors: ["#ff9ad5", "#a45bff"],
      pos: [1827, 1738, 1221, 749, 745, 689, 586, 562, 549, 380, 379, 303, 293, 221, 175, 123, 87, 79, 73, 71, 55, 43, 38, 18, 15, 4],
      missed: [
        { artist: "Céline Dion", title: "That's The Way It Is" },
        { artist: "Coldplay", title: "The Hardest Part" },
        { artist: "Robbie Williams", title: "Something Beautiful" },
        { artist: "Sam Cooke", title: "Wonderful World" },
        { artist: "Snelle & Ronnie Flex", title: "in De Schuur" },
        { artist: "Shakira, Burna Boy", title: "Dai Dai" },
        { artist: "Ralf Poelman", title: "Het gras van het Noorderplantsoen" },
        { artist: "Justice ft. Tame Impala, SZA", title: "Flower in a Hurricane" },
        { artist: "John Mayer", title: "You're Gonna Live Forever In Me" },
      ] },
    { name: "Jur", photo: "top2000/fotos/jur.webp", colors: ["#ffe27a", "#ff8a3d"],
      pos: [1863, 1696, 1564, 1221, 1112, 1064, 1061, 928, 873, 757, 732, 660, 650, 420, 397, 261, 254, 175, 133, 87, 77, 57, 54, 33],
      missed: [
        { artist: "Hoobastank", title: "The Reason" },
        { artist: "Take That", title: "Patience" },
        { artist: "OneRepublic", title: "Apologize (Timbaland Version)" },
        { artist: "Enrique Iglesias ft. Wisin", title: "Duele El Corazon" },
        { artist: "Elderbrook", title: "Inner light" },
        { artist: "Justice", title: "Flower in a Hurricane" },
        { artist: "Iñigo quintero", title: "Si no estás" },
        { artist: "Justin bieber", title: "Beauty and a beat" },
        { artist: "Katy Perry", title: "The one that got away" },
        { artist: "Travis scott", title: "Burn" },
        { artist: "Carly Rae Jepsen", title: "Run away with me" },
      ] },
    { name: "Ronald", photo: "top2000/fotos/ronald.webp", colors: ["#7df0d8", "#2b7bff"],
      pos: [1955, 1829, 1690, 1520, 1164, 958, 913, 825, 787, 777, 488, 484, 459, 354, 242, 133, 88, 64, 45, 43, 21, 4],
      missed: [
        { artist: "Coldplay", title: "Politik" },
        { artist: "Laura Pausini", title: "Strani Amori" },
        { artist: "Madonna", title: "Who's That Girl?" },
        { artist: "Enrique Iglesias", title: "Do You Know? (The Ping Pong Song)" },
        { artist: "Justin Bieber", title: "Love Yourself" },
        { artist: "Kelly Clarkson", title: "Since U Been Gone" },
        { artist: "Polarkreis 18", title: "Allein Allein" },
        { artist: "Belinda Carlisle", title: "Heaven Is A Place On Earth" },
        { artist: "Katy Perry", title: "Firework" },
        { artist: "Tatu", title: "All The Things She Said" },
        { artist: "Worakls", title: "Salzburg" },
        { artist: "Andrea Bocelli", title: "Fall on me" },
        { artist: "Rüfüs du Sol", title: "Innerbloom" },
      ] },
  ],
};
