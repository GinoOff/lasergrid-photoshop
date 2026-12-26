/* Loads the plugin's browser-style scripts into Node, in the order index.html uses. */
const fs = require("fs"), path = require("path");
const plugin = path.join(__dirname, "..", "plugin");
const html = fs.readFileSync(path.join(plugin, "index.html"), "utf8");
exports.scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), (m) => m[1]);
exports.load = (...names) => {
  /* Texts are needed everywhere. */
  for (const s of exports.scripts) if (names.concat("i18n").some((n) => s.endsWith("/" + n + ".js"))) require(path.join(plugin, s));
  return globalThis.LG;
};
