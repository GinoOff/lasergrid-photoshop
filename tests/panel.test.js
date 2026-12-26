/* Drives the real panel in Chromium against the simulated Photoshop. Needs Playwright; skipped without it. */
const { describe, test, before, after } = require("node:test"), assert = require("node:assert");
let chromium = null;
try { chromium = require("playwright").chromium; } catch (e) { /* not installed */ }
const serve = require("../tools/preview.js");

let server, browser;
const skip = chromium ? false : "Playwright is not installed";
before(async () => { if (chromium) { server = await serve(0); browser = await chromium.launch(); } });
after(async () => { if (chromium) { await browser.close(); server.close(); } });

async function open(boards) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const ui = page.frameLocator("#side");
  await ui.locator(".tabs").waitFor();
  const t = {
    page, ui, errors,
    button: (name) => ui.locator(".tab, .segment, .btn, .fold-title", { hasText: new RegExp(`^${name}$`) }).first(),
    card: (name) => ui.locator(".list .card", { hasText: new RegExp("^" + name) }).first(),
    input: (label) => ui.locator(".field", { hasText: label }).locator("input").first(),
    check: (label) => ui.locator(".check", { hasText: label }),
    /* Waits until the panel's trace says idle and nothing but reads has reached Photoshop for a while. */
    async settle() {
      await page.evaluate(async () => {
        const { log } = window.preview.mock, writes = () => log.filter((c) => c._obj !== "get").length;
        for (let quiet = 0, n = writes(); quiet < 300; quiet += 50) {
          await new Promise((done) => setTimeout(done, 50));
          const busy = !/idle\n$/.test(localStorage.getItem("file:plugin-data:/last-run.txt"));
          if (busy || writes() !== n) { n = writes(); quiet = 0; }
        }
      });
    },
    status: async () => { await t.settle(); return ui.locator(".status").textContent(); },
    /* Layers of the active document: [[artboard, [layer names]], …]. */
    layers: () => page.evaluate(() => window.preview.mock.photoshop.app.activeDocument.artboards.map((b) => [b.name, b.layers.map((l) => l.name)])),
    grid: (board, slot) => page.evaluate(([b, s]) => {
      const l = window.preview.mock.photoshop.app.activeDocument.artboards[b].layers.find((x) => x.name.indexOf(`LaserGrid ${s}`) === 0);
      return l && { paths: l._.mask.length, locked: l.allLocked, visible: l.visible, stroke: l._.stroke, xmp: l._.xmp };
    }, [board, slot]),
    select: async (board) => { await page.evaluate((b) => window.preview.mock.select(window.preview.mock.photoshop.app.activeDocument.artboards[b]), board); await t.settle(); },
  };
  for (let i = 0; i < boards; i++) {
    await t.button("ARTBOARDS").click();
    await t.card("Instagram Portrait Post").click();
    await t.button("Create Artboard").click();
    await t.settle();
  }
  if (boards) await t.button("GRIDS").click();
  return t;
}

describe("panel", { skip, concurrency: 6 }, () => {

test("without a document the panel says what to do", async () => {
  const t = await open(0);
  await t.card("Columns").click();
  assert.match(await t.status(), /Open a document or create an artboard first/);
  assert.deepEqual(t.errors, []);
});

test("all 28 cards draw their grid", async () => {
  const t = await open(1);
  assert.equal(await t.ui.locator(".list .card").count(), 28);
  const names = await t.ui.locator(".list .card-name").allTextContents();
  for (let i = 0; i < 28; i++) {
    await t.ui.locator(".list .card").nth(i).click();
    assert.match(await t.status(), /^Updated grid: \d+ paths?\.$/, names[i]);
    assert.deepEqual(await t.layers(), [["01 - Instagram Portrait Post", [`LaserGrid 1 · ${names[i]}`]]]);
  }
  assert.ok(await t.ui.locator(".thumb").evaluateAll((all) => all.every((i) => i.naturalWidth === 144)), "every thumbnail loads");
  assert.deepEqual(t.errors, []);
});

test("the cards form 14 separate rows that can be scrolled", async () => {
  const t = await open(0);
  const boxes = await t.ui.locator(".list .card").evaluateAll((all) => all.map((n) => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
  assert.equal(new Set(boxes.map((b) => b[1])).size, 14);
  assert.equal(new Set(boxes.map((b) => b[0])).size, 2);
  for (let i = 2; i < 28; i++) assert.ok(boxes[i][1] >= boxes[i - 2][1] + boxes[i - 2][3], `card ${i} covers the one above`);
  assert.ok(await t.ui.locator(".list").evaluate((n) => n.scrollHeight > n.clientHeight + 500));
});

test("choosing a grid keeps the cards in place", async () => {
  const t = await open(1);
  await t.ui.locator(".list .card").evaluateAll((all) => { window.cards = all; });
  await t.card("Radial").click();
  await t.settle();
  assert.equal(await t.ui.locator(".list .card").evaluateAll((all) => all.every((n, i) => n === window.cards[i])), true);
  assert.equal(await t.ui.locator(".card.on .card-name").textContent(), "Radial");
});

test("after a crash the panel says where it happened", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
  const log = await t.page.evaluate(() => localStorage.getItem("file:plugin-data:/last-run.txt"));
  assert.match(log, /chose columns\n(.*\n)*.*make contentLayer/);
  assert.match(log, /idle\n$/);
  await t.page.evaluate(() => localStorage.setItem("file:plugin-data:/last-run.txt", "LaserGrid\nchose columns\nmake contentLayer\n"));
  await t.page.reload();
  assert.equal(await t.ui.locator(".notice-step").textContent(), "LaserGrid → chose columns → make contentLayer");
  await t.button("Details").click();
  assert.match(await t.ui.locator(".report").inputValue(), /chose columns/);
  await t.button("Close").click();
  await t.button("Dismiss").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
});

test("the first grid is drawn step by step, later ones at once", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  const log = await t.page.evaluate(() => localStorage.getItem("file:plugin-data:/last-run.txt"));
  assert.match(log, /chose columns\nshow title-row\nshow actions\nshow field-row\n(show .*\n)+panel ready, drawing\n/);
  assert.equal((await t.grid(0, 1)).paths, 6);
  await t.card("Modular").click();
  await t.settle();
  const next = await t.page.evaluate(() => localStorage.getItem("file:plugin-data:/last-run.txt"));
  assert.match(next, /chose modular\nLaserGrid: Modular\n/);
  assert.deepEqual(t.errors, []);
});

test("fields redraw while typing, with arrows and with keys, and refuse nonsense", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  const columns = t.input("Columns");
  await columns.fill("9");
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 9);
  assert.equal(await columns.evaluate((n) => n === n.ownerDocument.activeElement), true, "the field keeps the focus");
  await columns.press("ArrowUp");
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 10);
  await t.ui.locator(".field", { hasText: "Columns" }).locator(".arrow").nth(1).click();
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 9);
  await columns.fill("abc");
  await columns.press("Tab");
  assert.equal(await columns.inputValue(), "9");
  await columns.fill("5000");
  await columns.press("Tab");
  await t.settle();
  assert.equal(await columns.inputValue(), "100");
  await t.input("Margin").fill("700");
  assert.match(await t.status(), /margins leave no room/);
  await t.input("Margin").fill("0,5");
  assert.match(await t.status(), /gutters leave no room/);
  await t.input("Gutter").fill("2");
  assert.match(await t.status(), /Updated grid: 100 paths/);
  assert.deepEqual(t.errors, []);
});

test("quick changes are drawn once", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  const count = () => t.page.evaluate(() => window.preview.mock.histories.length);
  const before = await count(), up = t.ui.locator(".field", { hasText: "Columns" }).locator(".arrow").first();
  await up.evaluate((n) => { for (let i = 0; i < 8; i++) n.click(); });
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 14);
  assert.equal(await count(), before + 1);
});

test("linked and separate margins", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.ui.locator(".link").click();
  await t.input("Left and right").fill("200");
  await t.settle();
  assert.match((await t.grid(0, 1)).xmp, /"margin":\{"linked":false,"a":20,"b":200\}/);
  await t.ui.locator(".link").click();
  await t.settle();
  assert.match((await t.grid(0, 1)).xmp, /"margin":\{"linked":true,"a":20,"b":20\}/);
});

test("an update from Photoshop does not disturb what is being typed", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.button("Save Custom Grid").click();
  const name = t.ui.locator(".fold-body input");
  await name.pressSequentially("My own grid", { delay: 40 });
  await t.settle();
  assert.equal(await name.inputValue(), "My own grid");
  assert.equal(await name.evaluate((n) => n === n.ownerDocument.activeElement), true);
});

test("two grids on one artboard are managed separately", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  await t.check("Add second grid").click();
  await t.card("Golden Spiral").click();
  await t.settle();
  assert.deepEqual((await t.layers())[0][1].sort(), ["LaserGrid 1 · Columns", "LaserGrid 2 · Golden Spiral"]);
  assert.equal((await t.grid(0, 2)).stroke.color, "#ff8a1f");
  await t.ui.locator(".slot").first().click();
  await t.input("Columns").fill("4");
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 4);
  await t.ui.locator(".slot").nth(1).click();
  await t.ui.locator(".title-row .icon-btn").click();
  await t.settle();
  assert.equal((await t.grid(0, 2)).visible, false);
  assert.equal((await t.grid(0, 1)).visible, true);
  await t.check("Add second grid").click();
  await t.settle();
  assert.deepEqual((await t.layers())[0][1], ["LaserGrid 1 · Columns"]);
  assert.equal(await t.ui.locator(".title").textContent(), "Columns");
  assert.deepEqual(t.errors, []);
});

test("settings follow the selected artboard and can be copied to another", async () => {
  const t = await open(2);
  await t.card("Columns").click();
  await t.input("Columns").fill("3");
  await t.settle();
  await t.button("Copy").click();
  await t.select(1);
  assert.match(await t.status(), /Choose a grid/);
  await t.button("Paste grid").click();
  await t.settle();
  assert.equal((await t.grid(1, 1)).paths, 3);
  await t.card("Radial").click();
  await t.settle();
  await t.select(0);
  assert.match(await t.status(), /Restored 1 grid/);
  assert.equal(await t.input("Columns").inputValue(), "3");
  assert.deepEqual(t.errors, []);
});

test("undo in Photoshop is picked up by the panel", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  await t.input("Columns").fill("3");
  await t.settle();
  await t.page.evaluate(() => window.preview.mock.undo());
  await t.settle();
  assert.equal(await t.input("Columns").inputValue(), "6");
  assert.equal((await t.grid(0, 1)).paths, 6);
});

test("bento tiles are joined by dragging and split by clicking", async () => {
  const t = await open(1);
  await t.card("Bento").click();
  await t.settle();
  await t.button("Clear").click();
  await t.settle();
  const board = t.ui.locator(".bento");
  assert.equal(await board.locator(".tile").count(), 16);
  await board.scrollIntoViewIfNeeded();
  const b = await board.boundingBox(), at = (c, r) => [b.x + ((c + 0.5) * b.width) / 4, b.y + ((r + 0.5) * b.height) / 4];
  await t.page.mouse.move(...at(0, 0));
  await t.page.mouse.down();
  await t.page.mouse.move(...at(2, 1), { steps: 4 });
  await t.page.mouse.up();
  await t.settle();
  assert.equal(await board.locator(".tile").count(), 11);
  assert.match((await t.grid(0, 1)).xmp, /\{"c":0,"r":0,"cs":3,"rs":2\}/);
  await t.page.mouse.click(...at(1, 1));
  await t.settle();
  assert.equal(await board.locator(".tile").count(), 16);
  await t.input("Columns").fill("5");
  await t.settle();
  assert.equal(await board.locator(".tile").count(), 20);
  assert.deepEqual(t.errors, []);
});

test("strokes are editable and can be detached", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  assert.equal((await t.grid(0, 1)).locked, true);
  await t.check("Create as strokes").click();
  await t.settle();
  assert.equal((await t.grid(0, 1)).locked, false);
  await t.button("Detach from panel").click();
  await t.settle();
  assert.deepEqual((await t.layers())[0][1], ["Columns grid"]);
  await t.card("Radial").click();
  await t.settle();
  assert.deepEqual((await t.layers())[0][1], ["LaserGrid 1 · Radial", "Columns grid"]);
  await t.card("Dot Grid").click();
  await t.check("Create as filled dots").click();
  await t.settle();
  assert.equal((await t.grid(0, 1)).stroke.fill, true);
  assert.match(await t.ui.locator(".note").textContent(), /dots · Maximum 1,000 dots/);
});

test("line colour, weight and Photoshop guides", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  await t.button("Line and guides").click();
  await t.ui.locator(".swatch").nth(2).click();
  await t.input("Weight").fill("4");
  await t.check("Add Photoshop guides too").click();
  await t.settle();
  const s = (await t.grid(0, 1)).stroke, guides = () => t.page.evaluate(() => window.preview.mock.photoshop.app.activeDocument._guides.length);
  assert.deepEqual([s.color, s.width], ["#ff2e88", 4]);
  assert.equal(await guides(), 14);
  await t.card("Radial").click();
  await t.settle();
  assert.equal(await guides(), 0);
  await t.button("Remove").click();
  assert.match(await t.status(), /Grid removed/);
  assert.deepEqual((await t.layers())[0][1], []);
});

test("custom grids and artboards are saved, used and deleted", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.input("Columns").fill("8");
  await t.button("Save Custom Grid").click();
  await t.ui.locator(".fold-body input").fill("Eight");
  await t.button("Save").click();
  await t.card("Radial").click();
  await t.button("Custom").click();
  await t.card("Eight").click();
  await t.settle();
  assert.equal((await t.grid(0, 1)).paths, 8);
  await t.ui.locator(".card-x").click();
  await t.settle();
  assert.equal(await t.ui.locator(".card").count(), 0);

  await t.button("ARTBOARDS").click();
  await t.input("Width").fill("640");
  await t.button("Save Custom Artboard").click();
  await t.ui.locator(".fold-body input").fill("Banner");
  await t.button("Save").click();
  await t.button("Custom").click();
  await t.card("Banner").click();
  await t.button("Create Artboard").click();
  await t.settle();
  assert.equal((await t.layers())[0][0], "02 - Banner");
  assert.deepEqual(t.errors, []);
});

test("artboard formats: search, category, swap, units and new document", async () => {
  const t = await open(1);
  const cards = async () => { await t.settle(); return t.ui.locator(".list .card").count(); };
  await t.button("ARTBOARDS").click();
  assert.equal(await cards(), 55);
  await t.ui.locator(".top .search").fill("story");
  assert.equal(await cards(), 1);
  await t.ui.locator(".top .search").fill("");
  await t.ui.locator(".top .select").selectOption("paper");
  assert.equal(await cards(), 13);
  await t.card("A4").click();
  await t.check("Create new document").click();
  await t.input("Pixels per inch").fill("150");
  await t.ui.locator(".settings .link").click();
  assert.equal(await t.input("Width").inputValue(), "297");
  await t.button("Create Artboard").click();
  assert.match(await t.status(), /Created a document/);
  const size = await t.page.evaluate(() => { const d = window.preview.mock.photoshop.app.activeDocument; return [d.width, d.height, d.resolution, window.preview.mock.photoshop.app.documents.length]; });
  assert.deepEqual(size, [1754, 1240, 150, 2]);
  await t.button("Fit Background").click();
  assert.match(await t.status(), /Added a background/);
  assert.deepEqual(t.errors, []);
});

test("changing the unit keeps the drawing the same", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  await t.ui.locator(".top .select").selectOption("mm");
  assert.equal(await t.input("Margin").inputValue(), "7.06");
  assert.equal(await t.ui.locator(".size").textContent(), "381 × 476.25");
  await t.input("Gutter").fill("10");
  await t.settle();
  assert.match((await t.grid(0, 1)).xmp, /"unit":"mm"/);
});

test("a resized artboard offers to update its grid", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  await t.page.evaluate(() => { const b = window.preview.mock.photoshop.app.activeDocument.artboards[0]; b._.artboard = { left: 0, top: 0, right: 600, bottom: 1350 }; window.preview.mock.emit("editArtboardEvent"); });
  await t.settle();
  await t.button("Update").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
  assert.match((await t.grid(0, 1)).xmp, /"w":600/);
});

test("menu: hide all and self-test", async () => {
  const t = await open(1);
  await t.card("Columns").click();
  await t.settle();
  const menu = (id) => t.page.evaluate((x) => window.preview.entry.panels.lasergrid.invokeMenu(x), id);
  await menu("toggleAll");
  await t.settle();
  assert.equal((await t.grid(0, 1)).visible, false);
  await menu("selfTest");
  await t.ui.locator(".report").waitFor();
  assert.match(await t.ui.locator(".report").inputValue(), /All checks passed/);
  assert.match(await t.status(), /All checks passed/);
  await t.button("Close").click();
  assert.equal(await t.ui.locator(".title").textContent(), "Columns");
  assert.deepEqual(t.errors, []);
});

});
