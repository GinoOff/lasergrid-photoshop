const test = require("node:test"), assert = require("node:assert");
const createMock = require("./mock-photoshop.js");
const LG = require("./load.js").load("trace", "i18n", "units", "geometry", "bento", "grids", "formats", "store", "host", "selftest");
const { grids: Grids } = LG;

function setup(options, artboard) {
  const mock = createMock(options), host = LG.host.createHost(mock.photoshop);
  const doc = artboard === null ? null : mock.setup(() => mock.newDocument({ width: 1080, height: 1350, artboard: artboard !== false }));
  return { mock, host, doc };
}

/* What the panel sends for a grid: guides and any lines guides cannot show, or strokes only. */
function job(target, id, extra) {
  const { strokes, slot } = Object.assign({ slot: 1 }, extra);
  const params = Grids.defaults(id, target.rect, "px", target.ppi), plan = Grids.plan(id, target.rect, params, "px", target.ppi);
  return {
    slot, title: Grids.byId[id].name, paths: strokes ? plan.paths : plan.drawn, guides: strokes ? null : plan.guides, locked: !strokes,
    settings: { grid: id, unit: "px", params, note: `a & b < "c"` }, style: { color: slot === 2 ? "#ff8a1f" : "#00e5ff", weight: 1, filled: false },
  };
}

const box = (layer) => { const b = layer.boundsNoEffects; return [b.left, b.top, b.right, b.bottom]; };
const at = (doc, direction) => doc._guides.filter((g) => g.direction === direction).map((g) => Math.round(g.at)).sort((a, b) => a - b);
const total = (j) => j.guides.v.length + j.guides.h.length;

test("a straight grid becomes coloured Photoshop guides and no layer", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget(), j = job(target, "columns");
  await host.drawGrid(target, j);
  assert.equal(doc.artboards[0].layers.length, 0);
  assert.deepEqual(at(doc, "vertical"), j.guides.v.map(Math.round));
  assert.deepEqual(at(doc, "horizontal"), [20, 1330]);
  assert.ok(doc._guides.every((g) => g.color === "#00e5ff"));
  const g = await host.readGrids(target);
  assert.deepEqual(g[1].data.settings, j.settings);
  assert.equal(g[1].visible, true);
  assert.equal(mock.histories.length, 1, "one undo step");
});

test("curves and slanted lines go on a locked layer, with guides for the straight ones", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "goldenSpiral"));
  const [layer] = doc.artboards[0].layers;
  assert.equal(layer.name, "Keyline 1 · Golden Spiral");
  assert.ok(layer.allLocked);
  assert.deepEqual(layer._.stroke, { on: true, fill: false, width: 1, color: "#00e5ff" });
  assert.equal(doc._guides.length, 12);
  assert.equal((await host.readGrids(target))[1].layer.id, layer.id);
});

test("strokes make an unlocked layer and no guides", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  await host.drawGrid(target, job(target, "columns", { strokes: true }));
  assert.equal(doc._guides.length, 0);
  assert.equal(doc.artboards[0].layers[0].allLocked, false);
  assert.equal(doc.artboards[0].layers[0]._.mask.length, 6);
});

for (const [name, options] of [["coloured guides are refused", { plainGuides: true }], ["guides are rounded to pixels", { roundGuides: true }], ["the ruler origin follows the artboard", { artboardOrigin: true }],
  ["the ruler origin cannot be moved", { artboardOrigin: true, stickyOrigin: true }], ["metadata cannot be written", { noMetadata: true }], ["vector masks come out empty", { emptyMask: true }]]) {
  test(`every grid lands in place and is found again when ${name}`, async () => {
    const { host, doc } = setup(options);
    await host.createArtboard({ name: "Second", w: 800, h: 1000, ppi: 72 });
    const target = await host.getTarget();
    assert.ok(target.rect.x > 1080);
    for (const grid of Grids.GRIDS) {
      const j = job(target, grid.id);
      await host.drawGrid(target, j);
      assert.equal(doc._guides.length, total(j), grid.id);
      const near = (list, want) => list.length === want.length && list.every((v, i) => Math.abs(v - want[i]) <= 1);
      assert.ok(near(at(doc, "vertical"), j.guides.v.slice().sort((a, b) => a - b)) && near(at(doc, "horizontal"), j.guides.h.slice().sort((a, b) => a - b)), grid.id);
      const g = (await host.readGrids(target))[1];
      assert.equal(g.data.settings.grid, grid.id);
      assert.equal(!!g.layer, j.paths.length > 0, grid.id);
      if (!g.layer) continue;
      const want = LG.host.boxOf(j.paths), b = box(g.layer);
      assert.equal(g.layer._.mask.length, j.paths.length, grid.id);
      assert.ok(Math.abs((b[0] + b[2] - want.left - want.right) / 2) < 1.5 && Math.abs((b[1] + b[3] - want.top - want.bottom) / 2) < 1.5, grid.id);
    }
    await host.removeGrid(target, 1);
    assert.equal(doc._guides.length, 0);
    assert.equal((await host.readGrids(target))[1], undefined);
    if (options.artboardOrigin && !options.stickyOrigin) assert.equal(doc._origin.x, target.rect.x, "the origin is put back");
  });
}

test("the user's guides are left alone", async () => {
  const { mock, host, doc } = setup();
  mock.setup(() => { doc.guides.add("vertical", 5); doc.guides.add("horizontal", 777); });
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  await host.drawGrid(target, job(target, "modular"));
  await host.removeGrid(target, 1);
  assert.deepEqual([at(doc, "vertical"), at(doc, "horizontal")], [[5], [777]]);
});

test("two grids keep their own guides, also where they coincide", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget(), a = job(target, "thirds"), b = job(target, "fifths", { slot: 2 });
  await host.drawGrid(target, a);
  await host.drawGrid(target, b);
  assert.equal(doc._guides.length, total(a) + total(b));
  await host.removeGrid(target, 2);
  assert.deepEqual(at(doc, "vertical"), a.guides.v.map(Math.round));
  assert.ok((await host.readGrids(target))[1]);
});

test("a guide shared by two grids stays until neither needs it", async () => {
  /* Without the coloured command, a guide already there is not added twice. */
  const { host, doc } = setup({ plainGuides: true });
  const target = await host.getTarget(), a = job(target, "thirds");
  await host.drawGrid(target, a);
  await host.drawGrid(target, job(target, "fifths", { slot: 2 }));
  assert.equal(doc._guides.length, 16);
  await host.removeGrid(target, 2);
  assert.deepEqual(at(doc, "vertical"), a.guides.v.map(Math.round));
  assert.equal(at(doc, "horizontal").length, 4);
});

test("undo brings back the previous grid and the panel recognises it", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget(), grid = async () => { const g = (await host.readGrids(target))[1]; return g && [g.data.settings.grid, g.visible]; };
  await host.drawGrid(target, job(target, "columns"));
  await host.drawGrid(target, job(target, "radial"));
  await host.setGridVisible(target, 1, false);
  assert.deepEqual(await grid(), ["radial", false]);
  mock.undo();
  assert.deepEqual(await grid(), ["radial", true]);
  mock.undo();
  assert.deepEqual(await grid(), ["columns", true]);
  await host.removeGrid(target, 1);
  assert.equal(await grid(), undefined);
  mock.undo();
  assert.deepEqual(await grid(), ["columns", true]);
  assert.equal(doc._guides.length, 14);
});

test("undo is recognised also when one grid's lines are part of the other's", async () => {
  const { mock, host } = setup();
  const target = await host.getTarget(), columns = async () => (await host.readGrids(target))[1].data.settings.params.columns;
  const draw = (n) => { const j = job(target, "columns"); j.settings.params.columns = n; j.guides = Grids.plan("columns", target.rect, j.settings.params, "px", 72).guides; return host.drawGrid(target, j); };
  await draw(6);
  await draw(3);
  assert.equal(await columns(), 3);
  mock.undo();
  assert.equal(await columns(), 6);
});

test("undoing a hide leaves nothing behind when the grid is removed", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "radial"));
  await host.setGridVisible(target, 1, false);
  mock.undo();
  await host.removeGrid(target, 1);
  assert.deepEqual([doc._guides.length, doc.artboards[0].layers.length], [0, 0]);
});

test("a hidden grid stays known until it is removed", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  await host.setGridVisible(target, 1, false);
  assert.equal(doc._guides.length, 0);
  assert.equal((await host.readGrids(target))[1].visible, false);
  await host.setGridVisible(target, 1, true);
  assert.equal(doc._guides.length, 14);
  await host.setGridVisible(target, 1, false);
  await host.removeGrid(target, 1);
  assert.equal((await host.readGrids(target))[1], undefined);
});

test("moving one guide by hand does not break the link", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  doc._guides[3].at += 30;
  assert.ok((await host.readGrids(target))[1]);
});

test("settings are kept in the file, next to the metadata already there", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget(), j = job(target, "columns");
  await host.drawGrid(target, j);
  assert.match(doc._xmp, /xmp:CreatorTool="Mock"/);
  /* A new host knows nothing, as after Photoshop is reopened. */
  const again = LG.host.createHost(mock.photoshop), g = await again.readGrids(await again.getTarget());
  assert.deepEqual(g[1].data.settings, j.settings);
  await again.drawGrid(target, job(target, "modular"));
  assert.equal(doc._xmp.match(/<keyline:grids>/g).length, 1, "written once, not piled up");
});

test("metadata survives being rewritten by Photoshop as an attribute", () => {
  const { intoXmp, fromXmp } = LG.host, data = { canvas: { 1: { a: `x & "y" <z>`, n: [1, 2] } } };
  assert.deepEqual(fromXmp(intoXmp("", data)), data);
  const json = JSON.stringify(data).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const attribute = `<rdf:RDF><rdf:Description xmp:Rating="4" keyline:grids="${json}"/></rdf:RDF>`;
  assert.deepEqual(fromXmp(attribute), data);
  const next = intoXmp(attribute, { b: 1 });
  assert.deepEqual(fromXmp(next), { b: 1 });
  assert.match(next, /xmp:Rating="4"/);
  assert.equal(fromXmp("<x/>"), null);
});

test("documents made when the plugin was called LaserGrid still work", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget(), j = job(target, "columns");
  await host.drawGrid(target, j);
  doc._xmp = doc._xmp.replace(/keyline/g, "lasergrid");
  const again = LG.host.createHost(mock.photoshop);
  assert.deepEqual((await again.readGrids(target))[1].data.settings, j.settings);
  await again.drawGrid(target, job(target, "modular"));
  assert.equal(doc._guides.length, 20, "the old guides are replaced");
  assert.doesNotMatch(doc._xmp, /lasergrid:grids/);
  assert.match(doc._xmp, /keyline:grids/);
});

test("the user's work path and layer selection survive", async () => {
  const { mock, host, doc } = setup();
  const photo = mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Photo", box: { left: 0, top: 0, right: 10, bottom: 10 } }));
  mock.select(photo);
  doc._work = [{ closed: false, op: "add", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }];
  const target = await host.getTarget(), before = JSON.stringify(doc._work);
  await host.drawGrid(target, job(target, "radial"));
  assert.equal(JSON.stringify(doc._work), before);
  assert.deepEqual(doc.activeLayers, [photo]);
  doc._work = null;
  await host.drawGrid(target, job(target, "concentric"));
  assert.equal(doc._work, null);
  assert.ok(!mock.log.some((c) => c._obj === "get" && c._target[0]._property === "workPath" && !before), "no command about a missing path");
});

test("a missing work path is never asked for", async () => {
  const { mock, host } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "radial"));
  assert.ok(!mock.log.some((c) => c._obj === "get" && c._target[0]._property === "workPath"));
});

test("a failure while drawing rolls the document back and reports Photoshop's message", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  mock.opt.fail = (c) => c._obj === "make" && c._target && c._target[0]._ref === "contentLayer";
  await assert.rejects(host.drawGrid(target, job(target, "radial")), /Made to fail/);
  mock.opt.fail = null;
  assert.equal(doc.artboards[0].layers.length, 0);
  assert.equal(doc._guides.length, 14);
  assert.equal((await host.readGrids(target))[1].data.settings.grid, "columns");
});

test("a busy Photoshop gives a clear message", async () => {
  const { mock, host } = setup();
  const target = await host.getTarget();
  mock.opt.busy = true;
  await assert.rejects(host.drawGrid(target, job(target, "columns")), /Photoshop is busy/);
});

test("works on a plain canvas", async () => {
  const { host, doc } = setup({}, false);
  const target = await host.getTarget();
  assert.equal(target.kind, "canvas");
  await host.drawGrid(target, job(target, "radial"));
  assert.deepEqual(doc.layers.map((l) => l.name), ["Keyline 1 · Radial", "Background"]);
  assert.equal(await host.fitBackground(target), "created");
  assert.deepEqual(doc.layers.map((l) => l.name), ["Keyline 1 · Radial", "Grid background", "Background"]);
  await host.createArtboard({ name: "A4", w: 595, h: 842, ppi: 72 });
  assert.equal((await host.getTarget()).name, "01 - A4");
});

test("the target follows the selection and stays put when nothing is selected", async () => {
  const { mock, host, doc } = setup();
  await host.createArtboard({ name: "B", w: 500, h: 500, ppi: 72 });
  const first = doc.artboards.find((b) => b.name === "Artboard 1"), second = doc.artboards.find((b) => b.name === "02 - B");
  assert.equal((await host.getTarget()).layerId, second.id);
  mock.select(first);
  assert.equal((await host.getTarget()).layerId, first.id);
  doc._active = [];
  assert.equal((await host.getTarget()).layerId, first.id);
});

test("grids on different artboards do not mix", async () => {
  const { mock, host, doc } = setup();
  const first = await host.getTarget();
  await host.drawGrid(first, job(first, "thirds"));
  await host.createArtboard({ name: "B", w: 1080, h: 1350, ppi: 72 });
  const second = await host.getTarget();
  assert.deepEqual(await host.readGrids(second), {});
  await host.drawGrid(second, job(second, "thirds"));
  await host.removeGrid(second, 1);
  assert.equal(doc._guides.length, 8);
  mock.select(doc.artboards.find((b) => b.id === first.layerId));
  assert.ok((await host.readGrids(await host.getTarget()))[1]);
});

test("fits the selected layer to the artboard", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  const photo = mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Photo", box: { left: 100, top: 50, right: 300, bottom: 150 } }));
  mock.select(photo);
  assert.equal(await host.fitBackground(target), "fitted");
  assert.deepEqual(box(photo), [0, 0, 1080, 1350]);
});

test("artboards and backgrounds are placed from the canvas corner, wherever the ruler origin is", async () => {
  for (const stickyOrigin of [false, true]) {
    const { host, doc } = setup({ artboardOrigin: true, stickyOrigin });
    for (const left of [1130, 1680]) {
      await host.createArtboard({ name: "B", w: 500, h: 600, ppi: 72 });
      const { rect } = await host.getTarget();
      assert.deepEqual(rect, { x: left, y: 0, w: 500, h: 600 });
      assert.equal(await host.fitBackground(await host.getTarget()), "created");
      assert.deepEqual(box(doc.activeLayers[0]), [left, 0, left + 500, 600]);
    }
  }
});

test("a locked grid layer left by an earlier version is replaced, an unlocked one is not", async () => {
  const { mock, host, doc } = setup();
  mock.setup(() => {
    mock.addLayer(doc, doc.artboards[0], { name: "LaserGrid 1 · Baseline", locked: true, box: { left: 0, top: 0, right: 9, bottom: 9 } });
    mock.addLayer(doc, doc.artboards[0], { name: "LaserGrid 1 · Radial", box: { left: 0, top: 0, right: 9, bottom: 9 } });
  });
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  assert.deepEqual(doc.artboards[0].layers.map((l) => l.name), ["LaserGrid 1 · Radial"]);
});

test("detached grids are left alone afterwards", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns", { strokes: true }));
  await host.releaseGrid(target, 1, "Columns");
  await host.drawGrid(target, job(target, "radial"));
  assert.deepEqual(doc.artboards[0].layers.map((l) => l.name), ["Keyline 1 · Radial", "Columns grid"]);
});

test("new documents hold an artboard, or a canvas when Photoshop makes none", async () => {
  for (const noArtboardDocuments of [false, true]) {
    const { host } = setup({ noArtboardDocuments }, null);
    assert.equal(await host.getTarget(), null);
    await host.createDocument({ name: "A4", w: 2480, h: 3508, ppi: 300 });
    const t = await host.getTarget();
    assert.deepEqual([t.kind, t.rect.w, t.rect.h, t.ppi], [noArtboardDocuments ? "canvas" : "artboard", 2480, 3508, 300]);
    if (!noArtboardDocuments) assert.equal(t.name, "01 - A4");
  }
});

test("hide all, then show all", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  assert.deepEqual(await host.toggleAll(), { count: 0, visible: true });
  await host.drawGrid(target, job(target, "columns"));
  await host.drawGrid(target, job(target, "radial", { slot: 2 }));
  const n = doc._guides.length;
  await host.setGridVisible(target, 1, false);
  await host.toggleAll();
  assert.equal(doc._guides.length, 0);
  assert.equal(doc.artboards[0].layers[0].visible, false);
  await host.toggleAll();
  assert.equal(doc._guides.length, n);
  assert.equal(doc.artboards[0].layers[0].visible, true);
  assert.equal(doc._guides.filter((g) => g.color === "#ff8a1f").length, 10, "colours come back too");
});

test("the self-test passes on a working Photoshop and reports a broken one", async () => {
  for (const options of [{}, { emptyMask: true }, { artboardOrigin: true }, { plainGuides: true }, { roundGuides: true }]) {
    const { host, mock } = setup(options);
    const report = await LG.selfTest(host, () => {});
    assert.equal(report.failed, 0, report.text);
    assert.equal(mock.photoshop.app.documents.length, 1, "the test document is closed");
  }
  const { host, mock } = setup();
  mock.opt.fail = (c) => c._obj === "make" && c._target && c._target[0]._ref === "contentLayer";
  assert.ok((await LG.selfTest(host, () => {})).failed >= 11);
  const other = setup({ noMetadata: true });
  assert.match((await LG.selfTest(other.host, () => {})).text, /FAIL +Settings in the document/);
});

test("there are 55 formats with unique names, and search finds them", () => {
  const { FORMATS, find } = LG.formats;
  assert.equal(FORMATS.length, 55);
  assert.equal(new Set(FORMATS.map((f) => f.id)).size, 55);
  assert.deepEqual(find(FORMATS, "insta port", "all").map((f) => f.name), ["Instagram Portrait Post"]);
  assert.deepEqual(find(FORMATS, "210x297", "all").map((f) => f.name), ["A4"]);
  assert.equal(find(FORMATS, "", "ads").length, 6);
});

test("search finds formats by their name in either language", () => {
  const { FORMATS, find } = LG.formats;
  LG.i18n.use("it");
  assert.deepEqual(find(FORMATS, "insta vert", "all").map((f) => f.name), ["Instagram Portrait Post"]);
  assert.deepEqual(find(FORMATS, "insta port", "all").map((f) => f.name), ["Instagram Portrait Post"]);
  LG.i18n.use("en");
});

test("messages from Photoshop's side follow the language", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  mock.opt.busy = true;
  LG.i18n.use("it");
  await assert.rejects(host.drawGrid(target, job(target, "columns")), /Photoshop è occupato/);
  mock.opt.busy = false;
  await host.removeGrid(target, 1);
  assert.equal(mock.histories.pop().name, "Keyline: Rimuovi griglia");
  LG.i18n.use("en");
  assert.throws(() => Grids.plan("columns", target.rect, Object.assign(Grids.defaults("columns", target.rect, "px", 72), { gutter: 900 }), "px", 72), /gutters leave no room/);
  assert.equal(doc._guides.length, 0);
});

test("presets saved while the plugin was called LaserGrid are kept", () => {
  const data = { "lasergrid.v1": JSON.stringify({ grids: [{ id: "a", name: "Mine" }], unit: "cm" }) };
  const storage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  const store = LG.createStore(storage);
  assert.deepEqual([store.get("grids")[0].name, store.get("unit"), store.get("language")], ["Mine", "cm", "en"]);
  store.set("unit", "mm");
  assert.equal(LG.createStore(storage).get("grids").length, 1);
});

test("saved presets survive a restart and broken storage", () => {
  const data = {}, storage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  LG.createStore(storage).add("grids", { name: "Mine" });
  const again = LG.createStore(storage);
  assert.equal(again.get("grids")[0].name, "Mine");
  again.remove("grids", again.get("grids")[0].id);
  assert.equal(again.get("grids").length, 0);
  data[Object.keys(data)[0]] = "{oops";
  assert.deepEqual(LG.createStore(storage).get("formats"), []);
});

test("the trace survives a crash and names the step it happened in", async () => {
  let file = null;
  const fs = { readFileSync: () => { if (file === null) throw new Error("none"); return file; }, writeFileSync: (n, t) => { file = t; } };
  const first = LG.trace, { mock, host } = setup();
  LG.trace = LG.createTrace(fs);
  assert.equal(LG.trace.interrupted, false);
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  LG.trace.idle();
  assert.equal(LG.createTrace(fs).interrupted, false, "a finished session is not reported");
  mock.opt.fail = (c) => { if (c._obj === "make" && c._target && c._target[0]._ref === "contentLayer") { mock.crash = file; } return false; };
  await host.drawGrid(target, job(target, "radial"));
  file = mock.crash;
  const next = LG.createTrace(fs);
  assert.equal(next.interrupted, true);
  assert.equal(next.previous[next.previous.length - 1], "make contentLayer");
  LG.trace = first;
});

test("a trace that cannot be written changes nothing", () => {
  const t = LG.createTrace(null);
  t.step("x"); t.idle();
  assert.equal(t.interrupted, false);
});
