// End-to-end test in Chromium (Pixel 7): de app speelt een opgenomen MP3 af in plaats van
// de live stream, en we volgen de status. Start eerst: python3 -m http.server 8123 (in de repo).
// Gebruik: node tools/e2e.js opname.mp3 [seconden] [tracks.json]
//      of: node tools/e2e.js live [seconden]   (echte stream en echte tracklijst)
const fs = require("fs");
const { chromium, devices } = require("playwright");
const [mp3, secs = "150", tracksFile] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({
    ...devices["Pixel 7"], timezoneId: "Europe/Amsterdam", ignoreHTTPSErrors: true,
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost" } : undefined,
  });
  if (mp3 !== "live") {
    const audio = fs.readFileSync(mp3);
    await context.route("**/icecast.omroep.nl/**", (route) => route.fulfill({
      status: 200, body: audio,
      headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" },
    }));
    const tracks = tracksFile ? fs.readFileSync(tracksFile, "utf8") : '{"data":[]}';
    await context.route("**/api/tracks**", (route) => route.fulfill({
      status: 200, body: tracks, headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
    }));
  }
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") console.log("console:", m.text()); });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto((process.env.APP || "http://localhost:8123") + "/?e2e=" + Date.now());
  await page.click("#play");
  let last = "";
  const t0 = Date.now();
  while (Date.now() - t0 < Number(secs) * 1000) {
    const s = await page.evaluate(() => ({
      t: document.querySelector("audio") ? document.querySelector("audio").currentTime : -1,
      status: document.getElementById("statusText").textContent,
      info: document.getElementById("detectorInfo").textContent,
    }));
    const line = `${s.status} | ${s.info}`;
    if (line !== last) {
      const klok = new Date().toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam" });
      console.log(`${klok} ${s.t.toFixed(1).padStart(6)}s  ${line}`); last = line;
    }
    await page.waitForTimeout(250);
  }
  console.log("--- logboek ---\n" + await page.textContent("#log"));
  console.log("--- " + await page.textContent("#scores"));
  await browser.close();
})();
