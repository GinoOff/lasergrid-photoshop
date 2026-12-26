const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const LG = require("./load.js").load("trace", "i18n", "units", "geometry", "bento", "grids", "formats", "ui");
const src = path.join(__dirname, "..", "plugin", "src"), { t, plural, number, use, ITALIAN } = LG.i18n;
const unescape = (s) => JSON.parse(`"${s}"`);

/* Every text the source hands to t() or plural(), and the names kept as data. */
function used() {
  const out = new Set();
  for (const f of fs.readdirSync(src).filter((n) => n !== "i18n.js")) {
    const code = fs.readFileSync(path.join(src, f), "utf8");
    for (const m of code.matchAll(/\bt\((?:[\w.]+ \? )?"((?:[^"\\]|\\.)*)"(?: : "((?:[^"\\]|\\.)*)")?/g)) [m[1], m[2]].filter(Boolean).forEach((s) => out.add(unescape(s)));
    for (const m of code.matchAll(/plural\([^"]*"([^"]+)", "([^"]+)"\)/g)) { out.add(m[1]); out.add(m[2]); }
    for (const m of code.matchAll(/const (?:MENU|GUIDES) = (\[\[.*\]\]);/g)) JSON.parse(m[1]).forEach((e) => out.add(e[1]));
  }
  for (const g of LG.grids.GRIDS) {
    out.add(g.name);
    for (const f of g.fields) [f.label, f.a, f.b].concat((f.options || []).map((o) => o[1])).filter(Boolean).forEach((s) => out.add(s));
  }
  LG.formats.CATEGORIES.concat([["", "All formats"]]).forEach((c) => out.add(c[1]));
  LG.formats.FORMATS.forEach((f) => out.add(f.name));
  return out;
}

/* The same in both languages. */
const SAME = /^(Bento|Fibonacci|Social|A\d|B\d|Letter|Legal|Tabloid|Full HD|4K UHD|Desktop|Tablet|Leaderboard|Billboard|\d+:\d+)$/;

test("every text has an Italian version, and none is left over", () => {
  const texts = used();
  assert.ok(texts.size > 200, `${texts.size} texts found`);
  assert.deepEqual(Array.from(texts).filter((s) => !(s in ITALIAN) && !SAME.test(s)), []);
  assert.deepEqual(Object.keys(ITALIAN).filter((s) => !texts.has(s)), []);
});

test("both versions of a text have the same values to fill in", () => {
  const slots = (s) => (s.match(/\{\w+\}/g) || []).sort();
  for (const [en, it] of Object.entries(ITALIAN)) assert.deepEqual(slots(it), slots(en), en);
});

test("English is the default and anything unknown falls back to it", () => {
  assert.equal(LG.i18n.language(), "en");
  assert.equal(t("Copy"), "Copy");
  use("it");
  assert.deepEqual([t("Copy"), t("Not a text"), t("“{name}” deleted.", { name: "$& {name}" }), plural(1, "guide", "guides"), plural(2, "guide", "guides"), number(1.5)],
    ["Copia", "Not a text", "“$& {name}” eliminata.", "1 guida", "2 guide", "1,5"]);
  use("xx");
  assert.deepEqual([LG.i18n.language(), number(1.5), t("constructor")], ["en", "1.5", "constructor"]);
});
