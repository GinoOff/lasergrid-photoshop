const test = require("node:test"), assert = require("node:assert");
const createMock = require("./mock-photoshop.js");
const LG = require("./load.js").load("trace", "units", "geometry", "bento", "grids", "formats", "store", "host", "selftest");
const { grids: Grids, geometry: G } = LG;

function setup(options, artboard) {
  const mock = createMock(options), host = LG.host.createHost(mock.photoshop);
  const doc = artboard === null ? null : mock.setup(() => mock.newDocument({ width: 1080, height: 1350, artboard: artboard !== false }));
  return { mock, host, doc };
}

function job(target, id, extra) {
  const settings = { grid: id, unit: "px", params: Grids.defaults(id, target.rect, "px", target.ppi), note: `a & b < "c"` };
  const paths = Grids.build(id, target.rect, settings.params, "px", target.ppi);
  return Object.assign({ slot: 1, title: Grids.byId[id].name, paths, settings, locked: true, guides: null, style: { color: "#00e5ff", weight: 1, filled: false } }, extra);
}

const box = (layer) => { const b = layer.boundsNoEffects; return [b.left, b.top, b.right, b.bottom]; };

test("draws a locked, outlined layer on top of the artboard and saves its settings", async () => {
  const { mock, host, doc } = setup();
  mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Photo", box: { left: 0, top: 0, right: 10, bottom: 10 } }));
  const target = await host.getTarget();
  assert.deepEqual(target.rect, { x: 0, y: 0, w: 1080, h: 1350 });
  const j = job(target, "columns");
  await host.drawGrid(target, j);
  const [layer, photo] = doc.artboards[0].layers;
  assert.equal(layer.name, "LaserGrid 1 · Columns");
  assert.equal(photo.name, "Photo");
  assert.ok(layer.allLocked);
  assert.equal(layer._.mask.length, 6);
  assert.deepEqual(layer._.stroke, { on: true, fill: false, width: 1, color: "#00e5ff" });
  const g = await host.readGrids(target);
  assert.deepEqual(g[1].data.settings, j.settings);
  assert.equal(mock.histories.length, 1, "one undo step");
});

test("redrawing replaces the layer, keeps the other grid and the hidden state", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  await host.drawGrid(target, job(target, "goldenSpiral", { slot: 2 }));
  await host.setGridVisible(target, 1, false);
  await host.drawGrid(target, job(target, "baseline"));
  const g = await host.readGrids(target);
  assert.equal(doc.artboards[0].layers.length, 2);
  assert.equal(g[1].data.settings.grid, "baseline");
  assert.equal(g[1].visible, false);
  assert.equal(g[2].data.settings.grid, "goldenSpiral");
});

test("the user's work path and layer selection survive", async () => {
  const { mock, host, doc } = setup();
  const photo = mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Photo", box: { left: 0, top: 0, right: 10, bottom: 10 } }));
  mock.select(photo);
  doc._work = [{ closed: false, op: "add", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }];
  const target = await host.getTarget(), before = JSON.stringify(doc._work);
  await host.drawGrid(target, job(target, "columns"));
  assert.equal(JSON.stringify(doc._work), before);
  assert.deepEqual(doc.activeLayers, [photo]);
  doc._work = null;
  await host.drawGrid(target, job(target, "modular"));
  assert.equal(doc._work, null);
});

for (const [name, options] of [["empty vector masks", { emptyMask: true }], ["an origin that follows the artboard", { artboardOrigin: true }],
  ["an origin that cannot be moved", { artboardOrigin: true, stickyOrigin: true }]]) {
  test(`every grid lands in place despite ${name}`, async () => {
    const { host, doc } = setup(options);
    await host.createArtboard({ name: "Second", w: 800, h: 1000, ppi: 72 });
    const target = await host.getTarget();
    assert.ok(target.rect.x > 1080);
    for (const grid of Grids.GRIDS) {
      const j = job(target, grid.id);
      await host.drawGrid(target, j);
      const { layer } = (await host.readGrids(target))[1], want = LG.host.boxOf(j.paths), b = box(layer);
      assert.equal(layer._.mask.length, j.paths.length, grid.id);
      assert.ok(layer._.stroke && layer._.stroke.on, grid.id);
      assert.ok(Math.abs((b[0] + b[2] - want.left - want.right) / 2) < 1.5 && Math.abs((b[1] + b[3] - want.top - want.bottom) / 2) < 1.5, grid.id);
    }
    if (!options.stickyOrigin && options.artboardOrigin) assert.equal(doc._origin.x, target.rect.x, "the origin is put back");
  });
}

test("a failure while drawing rolls the document back and reports Photoshop's message", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  mock.opt.fail = (c) => c._obj === "set" && c.to && c.to.XMPMetadataAsUTF8;
  await assert.rejects(host.drawGrid(target, job(target, "modular")), /Made to fail/);
  mock.opt.fail = null;
  const g = await host.readGrids(target);
  assert.equal(doc.artboards[0].layers.length, 1);
  assert.equal(g[1].data.settings.grid, "columns");
});

test("a busy Photoshop gives a clear message", async () => {
  const { mock, host } = setup();
  const target = await host.getTarget();
  mock.opt.busy = true;
  await assert.rejects(host.drawGrid(target, job(target, "columns")), /Photoshop is busy/);
});

test("guides are added with the grid and only those are removed", async () => {
  const { mock, host, doc } = setup({ artboardOrigin: true });
  await host.createArtboard({ name: "Second", w: 800, h: 1000, ppi: 72 });
  mock.setup(() => doc.guides.add("vertical", 5 - doc._origin.x));
  const target = await host.getTarget(), j = job(target, "columns");
  j.guides = G.guidePositions(j.paths);
  await host.drawGrid(target, j);
  assert.deepEqual(doc._guides.filter((g) => g.direction === "vertical").map((g) => Math.round(g.at)).slice(1, 3), j.guides.v.slice(0, 2).map(Math.round));
  await host.drawGrid(target, j);
  assert.equal(doc._guides.length, 1 + j.guides.v.length + j.guides.h.length);
  await host.removeGrid(target, 1);
  assert.deepEqual(doc._guides, [{ direction: "vertical", at: 5 }]);
});

test("works on a plain canvas", async () => {
  const { host, doc } = setup({}, false);
  const target = await host.getTarget();
  assert.equal(target.kind, "canvas");
  await host.drawGrid(target, job(target, "columns"));
  assert.deepEqual(doc.layers.map((l) => l.name), ["LaserGrid 1 · Columns", "Background"]);
  assert.equal(await host.fitBackground(target), "created");
  assert.deepEqual(doc.layers.map((l) => l.name), ["LaserGrid 1 · Columns", "Background", "Background"]);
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

test("fits the selected layer to the artboard", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  const photo = mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Photo", box: { left: 100, top: 50, right: 300, bottom: 150 } }));
  mock.select(photo);
  assert.equal(await host.fitBackground(target), "fitted");
  assert.deepEqual(box(photo), [0, 0, 1080, 1350]);
});

test("a background goes below everything on the artboard", async () => {
  const { mock, host, doc } = setup();
  const target = await host.getTarget();
  mock.setup(() => mock.addLayer(doc, doc.artboards[0], { name: "Text", kind: "text", box: { left: 0, top: 0, right: 1, bottom: 1 } }));
  await host.drawGrid(target, job(target, "columns"));
  assert.equal(await host.fitBackground(target), "created");
  assert.deepEqual(doc.artboards[0].layers.map((l) => l.name), ["LaserGrid 1 · Columns", "Text", "Background"]);
  assert.equal(doc.artboards[0].layers[2]._.fill, "#182d7a");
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

test("detached grids are left alone afterwards", async () => {
  const { host, doc } = setup();
  const target = await host.getTarget();
  await host.drawGrid(target, job(target, "columns"));
  await host.releaseGrid(target, 1, "Columns");
  await host.drawGrid(target, job(target, "modular"));
  assert.deepEqual(doc.artboards[0].layers.map((l) => l.name), ["LaserGrid 1 · Modular", "Columns grid"]);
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
  await host.setGridVisible(target, 1, false);
  await host.toggleAll();
  assert.ok(doc.artboards[0].layers.every((l) => !l.visible));
  await host.toggleAll();
  assert.ok(doc.artboards[0].layers.every((l) => l.visible));
});

test("settings survive being rewritten by Photoshop as an attribute", () => {
  const data = { a: `x & "y" <z>`, n: [1, 2] };
  assert.deepEqual(LG.host.fromXmp(LG.host.toXmp(data)), data);
  const json = JSON.stringify(data).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  assert.deepEqual(LG.host.fromXmp(`<rdf:Description lasergrid:grid="${json}"/>`), data);
  assert.equal(LG.host.fromXmp("<x/>"), null);
});

test("the self-test passes on a working Photoshop and reports a broken one", async () => {
  for (const options of [{}, { emptyMask: true }, { artboardOrigin: true }]) {
    const { host, mock } = setup(options);
    const report = await LG.selfTest(host, () => {});
    assert.equal(report.failed, 0, report.text);
    assert.equal(mock.photoshop.app.documents.length, 1, "the test document is closed");
  }
  const { host, mock } = setup();
  mock.opt.fail = (c) => c._obj === "make" && c._target && c._target[0]._ref === "contentLayer";
  assert.ok((await LG.selfTest(host, () => {})).failed >= 28);
});

test("there are 55 formats with unique names, and search finds them", () => {
  const { FORMATS, find } = LG.formats;
  assert.equal(FORMATS.length, 55);
  assert.equal(new Set(FORMATS.map((f) => f.id)).size, 55);
  assert.deepEqual(find(FORMATS, "insta port", "all").map((f) => f.name), ["Instagram Portrait Post"]);
  assert.deepEqual(find(FORMATS, "210x297", "all").map((f) => f.name), ["A4"]);
  assert.equal(find(FORMATS, "", "ads").length, 6);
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
  await host.drawGrid(target, job(target, "modular"));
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
