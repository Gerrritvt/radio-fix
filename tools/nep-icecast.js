// Nep-Icecast: stuurt een MP3 zoals icecast.omroep.nl dat doet: eerst in één keer 528 kB (22 s bij 192 kbps),
// daarna in echt tempo. Met kill() valt de verbinding weg; een nieuwe verbinding begint weer 22 s terug.
// server.spot = (nr) => Buffer of null: reclame die vóór de uitzending komt bij verbinding nr (1, 2, ...), zoals bij Arrow.
// Geeft hij false, dan wordt die verbinding geweigerd.
const http = require("http");
const RATE = 24000, BURST = 528000;
module.exports = function nepIcecast(mp3) {
  const socks = new Set();
  let t0 = 0;                       // moment waarop byte BURST "live" is: de eerste verbinding
  const live = () => Math.min(mp3.length, BURST + (Date.now() - t0) / 1000 * RATE);
  const server = http.createServer((req, res) => {
    if (!t0) t0 = Date.now();
    const spot = server.spot ? server.spot(++server.connections) : (server.connections++, null);
    if (spot === false) { res.writeHead(503, { "access-control-allow-origin": "*" }); return res.end(); }
    res.writeHead(200, { "content-type": "audio/mpeg", "cache-control": "no-cache", "access-control-allow-origin": "*" });
    let pos = Math.max(0, Math.floor(live() - BURST));
    if (spot) res.write(spot);
    const tick = () => { const n = Math.floor(live()); if (n > pos) { res.write(mp3.subarray(pos, n)); pos = n; } };
    const timer = setInterval(tick, 60); tick();
    socks.add(res);
    res.on("close", () => { clearInterval(timer); socks.delete(res); });
  });
  server.connections = 0;
  server.kill = () => { for (const r of socks) r.destroy(); };
  return new Promise((ok) => server.listen(0, () => ok(server)));
};
