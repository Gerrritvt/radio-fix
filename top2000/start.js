// Zet de Top 2000 in de app. app.js laadt dit bestand alleen als er `top2000: true` in ../config.js staat.
// Hier los van de rest: gaat er iets mis, dan speelt de radio gewoon door.
(() => {
  "use strict";
  const v = window.RADIO_CONFIG.assetVersion;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = `top2000/top2000.css?v=${v}`;
  document.head.append(css);
  for (const name of ["config.js", "verhalen.js", "feest.js", "top2000.js"]) {
    const s = document.createElement("script");
    s.src = `top2000/${name}?v=${v}`;
    s.async = false;                   // in deze volgorde
    document.head.append(s);
  }
})();
