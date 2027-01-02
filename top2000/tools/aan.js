// Zet in een test de Top 2000 aan, ook als `top2000: false` in config.js staat. people: andere favorieten dan de echte.
const fs = require("fs"), path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
module.exports = async (context, people) => {
  const js = (body) => ({ status: 200, headers: { "content-type": "text/javascript" }, body });
  await context.route(/:\d+\/config\.js/, (r) => r.fulfill(js(read("../../config.js").replace(/^  top2000: \w+,/m, "  top2000: true,"))));
  if (people) await context.route("**/top2000/config.js*", (r) => r.fulfill(js(read("../config.js") + `\nwindow.TOP2000_CONFIG.people = ${JSON.stringify(people)};`)));
};
