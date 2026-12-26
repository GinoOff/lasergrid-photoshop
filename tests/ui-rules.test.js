/* Chromium accepts things Photoshop's UXP engine does not, so these rules are checked in the source. */
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const plugin = path.join(__dirname, "..", "plugin"), read = (f) => fs.readFileSync(path.join(plugin, f), "utf8");
const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, ""), panel = read("src/panel.js");

test("the stylesheet avoids what UXP lacks or gets wrong", () => {
  for (const [what, pattern] of [["flex-wrap", /flex-wrap/], ["grid", /display:\s*grid/], ["gap", /[^-]gap\s*:/], ["transitions", /transition|animation/],
    ["text-transform", /text-transform/], ["font shorthand", /[;{\s]font\s*:/], ["fit-content", /fit-content/]]) assert.doesNotMatch(css, pattern, what);
});

test("rows that scroll have a fixed height and scrolling areas are plain blocks", () => {
  const rule = (name) => { const m = new RegExp("(?:^|\\n)\\" + name + " \\{([^}]*)\\}").exec(css); assert.ok(m, name); return m[1]; };
  for (const name of [".card-row", ".field-row", ".actions", ".row", ".slots", ".swatches", ".title-row"]) assert.match(rule(name), /[^-]height: \d+px/, name);
  for (const name of [".list", ".settings"]) { assert.match(rule(name), /overflow-y: auto/); assert.doesNotMatch(rule(name), /display/); }
});

test("the panel changes elements only after their event is over", () => {
  /* Everything clickable goes through button(), which defers its action. */
  assert.equal((panel.match(/onclick/g) || []).length, 1);
  assert.doesNotMatch(panel, /addEventListener\("click"/);
});

test("images are true colour: UXP hides greyscale PNGs and Photoshop crashes on indexed ones", () => {
  for (const dir of ["icons", "thumbs"]) for (const f of fs.readdirSync(path.join(plugin, dir))) {
    const type = fs.readFileSync(path.join(plugin, dir, f))[25];
    assert.ok(type === 6 || type === 2, `${dir}/${f} has colour type ${type}`);
  }
});
