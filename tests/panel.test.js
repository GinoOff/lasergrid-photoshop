/* Drives the real panel in Chromium against the simulated Photoshop. Needs Playwright; skipped without it. */
const { describe, test, before, after } = require("node:test"), assert = require("node:assert");
let chromium = null;
try { chromium = require("playwright").chromium; } catch (e) { /* not installed */ }
const serve = require("../tools/preview.js");

let server, browser;
const skip = chromium ? false : "Playwright is not installed";
before(async () => { if (chromium) { server = await serve(0); browser = await chromium.launch(); } });
after(async () => { if (chromium) { await browser.close(); server.close(); } });

/* The panel starts in English; most tests here use the Italian one, which covers the dictionary as well. */
async function open(boards, language) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  if (language !== "en") await page.frameLocator("#side").locator(".language", { hasText: "IT" }).click();
  const ui = page.frameLocator("#side");
  await ui.locator(".tab", { hasText: language === "en" ? "GRIDS" : "GRIGLIE" }).waitFor();
  const t = {
    page, ui, errors,
    button: (name) => ui.locator(".tab, .segment, .btn, .fold-title", { hasText: new RegExp(`^${name}$`) }).first(),
    card: (name) => ui.locator(".list .card", { hasText: new RegExp("^" + name) }).first(),
    input: (label) => ui.locator(".field", { hasText: label }).locator("input").first(),
    /* Presses the right arrow of a choice n times. */
    next: async (field, n) => { for (let i = 0; i < (n || 1); i++) await field.locator(".choice-arrow").nth(1).click(); },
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
    /* What the document holds: guides by direction, colours, and the grid layers of an artboard. */
    doc: (board) => page.evaluate((b) => {
      const d = window.preview.mock.photoshop.app.activeDocument, of = (x) => d._guides.filter((g) => g.direction === x).map((g) => Math.round(g.at)).sort((p, q) => p - q);
      const boards = d.artboards.slice().sort((p, q) => p._.artboard.left - q._.artboard.left);
      return {
        v: of("vertical"), h: of("horizontal"), colors: Array.from(new Set(d._guides.map((g) => g.color))).sort(), boards: boards.map((a) => a.name),
        layers: boards[b || 0] ? boards[b || 0].layers.map((l) => ({ name: l.name, paths: l._.mask && l._.mask.length, locked: l.allLocked, visible: l.visible, stroke: l._.stroke })) : [],
        xmp: d._xmp.replace(/&quot;/g, '"'),
      };
    }, board),
    select: async (board) => {
      await page.evaluate((b) => { const d = window.preview.mock.photoshop.app.activeDocument; window.preview.mock.select(d.artboards.slice().sort((p, q) => p._.artboard.left - q._.artboard.left)[b]); }, board);
      await t.settle();
    },
  };
  for (let i = 0; i < boards; i++) {
    await t.button("TAVOLE").click();
    await t.card("Instagram verticale").click();
    await t.button("Crea tavola da disegno").click();
    await t.settle();
  }
  if (boards) { await t.button("GRIGLIE").click(); await t.settle(); }
  return t;
}

describe("panel", { skip, concurrency: 6 }, () => {

test("without a document the panel says what to do", async () => {
  const t = await open(0);
  await t.card("Colonne").click();
  assert.match(await t.status(), /Apri un documento/);
  assert.deepEqual(t.errors, []);
});

for (const half of [0, 1]) {
  test(`all cards draw their grid, part ${half + 1}`, async () => {
    const t = await open(1);
    assert.equal(await t.ui.locator(".list .card").count(), 28);
    const names = await t.ui.locator(".list .card-name").allTextContents();
    for (let i = half * 14; i < half * 14 + 14; i++) {
      await t.ui.locator(".list .card").nth(i).click();
      assert.match(await t.status(), /^Griglia aggiornata: (\d+ guid[ae])?( e )?(\d+ line[ae] su livello)?\.$/, names[i]);
      const d = await t.doc();
      assert.ok(d.layers.length <= 1 && d.v.length + d.h.length + d.layers.length > 0, names[i]);
      d.layers.forEach((l) => assert.equal(l.name, `Keyline 1 · ${names[i]}`));
    }
    assert.ok(await t.ui.locator(".thumb").evaluateAll((all) => all.every((n) => n.naturalWidth === 144)), "every thumbnail loads");
    assert.deepEqual(t.errors, []);
  });
}

test("the cards form 14 separate rows that can be scrolled", async () => {
  const t = await open(0);
  const boxes = await t.ui.locator(".list .card").evaluateAll((all) => all.map((n) => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
  assert.equal(new Set(boxes.map((b) => b[1])).size, 14);
  assert.equal(new Set(boxes.map((b) => b[0])).size, 2);
  for (let i = 2; i < 28; i++) assert.ok(boxes[i][1] >= boxes[i - 2][1] + boxes[i - 2][3], `card ${i} covers the one above`);
  assert.ok(await t.ui.locator(".list").evaluate((n) => n.scrollHeight > n.clientHeight + 500));
});

test("the panel starts in English, and switching language changes everything but the grid", async () => {
  const t = await open(0, "en"), panel = t.ui.locator(".panel"), menu = () => t.page.evaluate(() => window.preview.entry.panels.keyline.menuItems.map((m) => m.label));
  const italian = /\b(griglia|griglie|tavola|margine|colonne|righe|spazio|copia|rimuovi|salva|crea|scegli|guide su|misure)\b/i;
  assert.equal(await t.ui.locator(".language.on").textContent(), "EN");
  assert.equal(await t.ui.locator(".list .card-name").first().textContent(), "Columns");
  await t.button("ARTBOARDS").click();
  await t.button("Create artboard").click();
  assert.match(await t.status(), /Document created/);
  assert.doesNotMatch(await panel.innerText(), italian);
  await t.button("GRIDS").click();
  await t.card("Columns").click();
  assert.match(await t.status(), /^Grid updated: 14 guides\.$/);
  await t.button("cm").click();
  await t.settle();
  assert.equal(await t.input("Margin").inputValue(), "0.706");
  assert.doesNotMatch(await panel.innerText(), italian);
  assert.deepEqual(await menu(), ["Show or hide all grids", "Run self-test", "Show log"]);
  const before = await t.doc(), steps = () => t.page.evaluate(() => window.preview.mock.histories.length), count = await steps();
  assert.deepEqual(before.boards, ["01 - Instagram Portrait Post"]);

  await t.ui.locator(".language", { hasText: "IT" }).click();
  await t.settle();
  assert.equal(await t.ui.locator(".language.on").textContent(), "IT");
  assert.equal(await t.ui.locator(".card.on .card-name").textContent(), "Colonne");
  assert.equal(await t.input("Margine").inputValue(), "0,706");
  assert.deepEqual(await menu(), ["Mostra o nascondi le griglie", "Esegui la verifica", "Mostra il registro"]);
  assert.deepEqual([(await t.doc()).v, await steps()], [before.v, count], "the document is not touched");
  await t.input("Colonne").fill("4");
  assert.match(await t.status(), /Griglia aggiornata: 10 guide\./);

  await t.page.reload();
  await t.ui.locator(".tab", { hasText: "GRIGLIE" }).waitFor();
  assert.equal(await t.ui.locator(".language.on").textContent(), "IT", "the choice is remembered");
  assert.deepEqual(t.errors, []);
});

test("the Italian interface has no English left and no native buttons or menus", async () => {
  const t = await open(1), english = /\b(grid|save|copy|paste|reset|remove|margin|columns|rows|create|choose|line|the|artboard)\b/i;
  for (const name of ["Modulare", "Bento", "Griglia di punti"]) {
    await t.card(name).click();
    await t.settle();
    for (const fold of ["Colore e linee", "Salva griglia"]) if (await t.ui.locator(".fold-body").count() < 2) await t.button(fold).click();
    await t.settle();
    assert.doesNotMatch((await t.ui.locator(".panel").innerText()).replace("KEYLINE", ""), english);
  }
  await t.button("TAVOLE").click();
  await t.settle();
  assert.doesNotMatch((await t.ui.locator(".settings").innerText()), english);
  assert.equal(await t.ui.locator("select, button").count(), 0);
});

/* ---------- presses that Photoshop does not deliver the way a browser does ---------- */

const send = (t, steps) => t.ui.locator(".panel").evaluate((panel, list) => {
  const at = (s) => { const r = panel.querySelector(s.over).getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }; };
  for (const s of list) panel.querySelector(s.target || s.over).dispatchEvent(new MouseEvent(s.type, at(s)));
}, steps);

test("a press works when it is reported on a card scrolled out of sight", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const over = ".settings .actions .btn", target = ".list .card-row:last-child .card";
  await send(t, ["mousedown", "mouseup", "click"].map((type) => ({ type, over, target })));
  assert.match(await t.status(), /Griglia copiata/);
  assert.equal(await t.ui.locator(".card.on .card-name").textContent(), "Colonne");
});

test("a press works when no click follows it, and counts once when one does", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const over = ".settings .stepper .arrow";
  await send(t, ["mousedown", "mouseup"].map((type) => ({ type, over })));
  await t.settle();
  assert.equal(await t.input("Colonne").inputValue(), "7");
  await send(t, ["mousedown", "mouseup", "click"].map((type) => ({ type, over })));
  await t.settle();
  assert.equal(await t.input("Colonne").inputValue(), "8");
  await send(t, [{ type: "mousedown", over }, { type: "mouseup", over: ".settings .title" }]);
  await t.settle();
  assert.equal(await t.input("Colonne").inputValue(), "8", "letting go elsewhere cancels");
});

test("an error in a control is shown instead of being lost", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  await t.page.evaluate(() => { const w = document.getElementById("side").contentWindow; w.JSON.parse = () => { throw new Error("guasto di prova"); }; });
  await t.button("Copia").click();
  await t.page.waitForTimeout(200);
  assert.match(await t.ui.locator(".status").textContent(), /guasto di prova/);
});

/* ---------- settings ---------- */

test("choosing a grid keeps the cards in place", async () => {
  const t = await open(1);
  await t.ui.locator(".list .card").evaluateAll((all) => { window.cards = all; });
  await t.card("Radiale").click();
  await t.settle();
  assert.equal(await t.ui.locator(".list .card").evaluateAll((all) => all.every((n, i) => n === window.cards[i])), true);
  assert.equal(await t.ui.locator(".card.on .card-name").textContent(), "Radiale");
});

test("after a crash the panel says where it happened", async () => {
  const t = await open(1);
  await t.card("Radiale").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
  const log = await t.page.evaluate(() => localStorage.getItem("file:plugin-data:/last-run.txt"));
  assert.match(log, /chose radial\n(.*\n)*make contentLayer\n(.*\n)*make 10 guides\n/);
  assert.match(log, /idle\n$/);
  await t.page.evaluate(() => localStorage.setItem("file:plugin-data:/last-run.txt", "Keyline\nchose radial\nmake contentLayer\n"));
  await t.page.reload();
  assert.equal(await t.ui.locator(".notice-step").textContent(), "Keyline → chose radial → make contentLayer");
  await t.button("Dettagli").click();
  assert.match(await t.ui.locator(".report").inputValue(), /chose radial/);
  await t.button("Chiudi").click();
  await t.button("Ignora").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
});

test("fields redraw while typing, with arrows and with keys, and refuse nonsense", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const columns = t.input("Colonne"), lines = async () => { await t.settle(); return (await t.doc()).v.length; };
  await columns.fill("9");
  assert.equal(await lines(), 18);
  assert.equal(await columns.evaluate((n) => n === n.ownerDocument.activeElement), true, "the field keeps the focus");
  await columns.press("ArrowUp");
  assert.equal(await lines(), 20);
  await t.ui.locator(".field", { hasText: "Colonne" }).locator(".arrow").nth(1).click();
  assert.equal(await lines(), 18);
  await columns.fill("abc");
  await columns.press("Tab");
  assert.equal(await columns.inputValue(), "9");
  await columns.fill("5000");
  await columns.press("Tab");
  await t.settle();
  assert.equal(await columns.inputValue(), "100");
  await t.input("Margine").fill("700");
  assert.match(await t.status(), /margini non lasciano spazio/);
  await t.input("Margine").fill("0,5");
  assert.match(await t.status(), /spazi non lasciano posto/);
  await t.input("Spazio").fill("2");
  assert.match(await t.status(), /Griglia aggiornata: 202 guide\./);
  assert.deepEqual(t.errors, []);
});

test("quick changes are drawn once", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const count = () => t.page.evaluate(() => window.preview.mock.histories.length);
  const before = await count(), up = t.ui.locator(".field", { hasText: "Colonne" }).locator(".arrow").first();
  await up.evaluate((n) => { for (let i = 0; i < 8; i++) n.click(); });
  await t.settle();
  assert.equal((await t.doc()).v.length, 28);
  assert.equal(await count(), before + 1);
});

test("linked and separate margins", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  await t.ui.locator(".link").click();
  await t.input("Ai lati").fill("200");
  await t.settle();
  let d = await t.doc();
  assert.deepEqual([d.v[0], d.v[d.v.length - 1], d.h], [200, 880, [20, 1330]]);
  await t.ui.locator(".link").click();
  await t.settle();
  d = await t.doc();
  assert.deepEqual([d.v[0], d.h], [20, [20, 1330]]);
});

test("an update from Photoshop does not disturb what is being typed", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.button("Salva griglia").click();
  const name = t.ui.locator(".fold-body input");
  await name.pressSequentially("La mia griglia", { delay: 40 });
  await t.settle();
  assert.equal(await name.inputValue(), "La mia griglia");
  assert.equal(await name.evaluate((n) => n === n.ownerDocument.activeElement), true);
});

test("two grids on one artboard are managed separately", async () => {
  const t = await open(1);
  await t.card("Regola dei terzi").click();
  await t.settle();
  await t.check("Aggiungi seconda griglia").click();
  await t.card("Sezione aurea").click();
  await t.settle();
  let d = await t.doc();
  assert.deepEqual([d.v.length, d.h.length, d.colors], [6, 6, ["#00e5ff", "#ff8a1f"]]);
  await t.ui.locator(".slot").first().click();
  await t.settle();
  await t.input("Margine").fill("100");
  await t.settle();
  assert.equal((await t.doc()).v.filter((x) => x === 100).length, 1);
  await t.ui.locator(".slot").nth(1).click();
  await t.settle();
  await t.ui.locator(".title-row .icon-btn").click();
  await t.settle();
  assert.deepEqual((await t.doc()).colors, ["#00e5ff"]);
  await t.ui.locator(".title-row .icon-btn").click();
  await t.settle();
  assert.deepEqual((await t.doc()).colors, ["#00e5ff", "#ff8a1f"]);
  await t.check("Aggiungi seconda griglia").click();
  await t.settle();
  d = await t.doc();
  assert.deepEqual([d.v.length, d.colors], [4, ["#00e5ff"]]);
  assert.equal(await t.ui.locator(".title").textContent(), "Regola dei terzi");
  assert.deepEqual(t.errors, []);
});

test("settings follow the selected artboard and can be copied to another", async () => {
  const t = await open(2);
  await t.select(0);
  await t.card("Colonne").click();
  await t.input("Colonne").fill("3");
  await t.settle();
  await t.button("Copia").click();
  await t.select(1);
  assert.match(await t.status(), /Scegli una griglia/);
  await t.button("Incolla griglia").click();
  await t.settle();
  assert.equal((await t.doc()).v.length, 12);
  await t.card("Radiale").click();
  await t.settle();
  await t.select(0);
  assert.match(await t.status(), /1 griglia ritrovata/);
  assert.equal(await t.input("Colonne").inputValue(), "3");
  assert.deepEqual(t.errors, []);
});

test("undo in Photoshop is picked up by the panel", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  await t.input("Colonne").fill("3");
  await t.settle();
  await t.page.evaluate(() => window.preview.mock.undo());
  await t.settle();
  assert.equal(await t.input("Colonne").inputValue(), "6");
  assert.equal((await t.doc()).v.length, 12);
});

test("reset and remove", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.input("Colonne").fill("3");
  await t.settle();
  await t.button("Ripristina").click();
  await t.settle();
  assert.equal(await t.input("Colonne").inputValue(), "6");
  await t.button("Rimuovi").click();
  assert.match(await t.status(), /Griglia rimossa/);
  const d = await t.doc();
  assert.deepEqual([d.v, d.h], [[], []]);
  assert.match(await t.ui.locator(".empty").textContent(), /Scegli una griglia/);
});

test("bento tiles are joined by dragging and split by clicking", async () => {
  const t = await open(1);
  await t.card("Bento").click();
  await t.settle();
  await t.button("Svuota").click();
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
  assert.match((await t.doc()).xmp, /\{"c":0,"r":0,"cs":3,"rs":2\}/);
  await t.page.mouse.click(...at(1, 1));
  await t.settle();
  assert.equal(await board.locator(".tile").count(), 16);
  await t.input("Colonne").fill("5");
  await t.settle();
  assert.equal(await board.locator(".tile").count(), 20);
  assert.deepEqual(t.errors, []);
});

test("strokes are editable and can be detached", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  assert.equal((await t.doc()).layers.length, 0);
  await t.check("Crea come tracciati").click();
  await t.settle();
  let d = await t.doc();
  assert.deepEqual([d.v.length, d.layers.length, d.layers[0].locked, d.layers[0].paths], [0, 1, false, 6]);
  await t.button("Stacca dal pannello").click();
  await t.settle();
  assert.deepEqual((await t.doc()).layers.map((l) => l.name), ["Griglia Colonne"]);
  await t.card("Radiale").click();
  await t.settle();
  assert.deepEqual((await t.doc()).layers.map((l) => l.name), ["Keyline 1 · Radiale", "Griglia Colonne"]);
  assert.match(await t.ui.locator(".hint").first().textContent(), /punti chiave/);
  await t.card("Griglia di punti").click();
  await t.settle();
  d = await t.doc();
  assert.deepEqual([d.layers.map((l) => l.name), d.v.length > 5, d.h.length > 5], [["Griglia Colonne"], true, true], "dots are guides alone");
  await t.check("Crea come punti pieni").click();
  await t.settle();
  d = await t.doc();
  assert.equal(d.layers[0].stroke.fill, true);
  assert.match(await t.ui.locator(".note").textContent(), /punti · Massimo 1000/);
});

test("guides and drawing of a round grid can be chosen, and the choice stays with that grid", async () => {
  const t = await open(1);
  await t.card("Concentrica").click();
  assert.match(await t.status(), /34 guide e 8 linee su livello/);
  const guides = t.ui.locator(".field", { hasText: "Guide" });
  await t.next(guides);
  assert.match(await t.status(), /: 2 guide e 8 linee/);
  await t.check("Disegna anche le linee").click();
  assert.match(await t.status(), /: 2 guide\./);
  assert.equal((await t.doc()).layers.length, 0);
  await t.next(guides);
  assert.match(await t.status(), /Scegli almeno le guide o il disegno/);
  await t.next(guides);
  assert.match(await t.status(), /: 34 guide\./);
  await t.card("Radiale").click();
  assert.match(await t.status(), /10 guide e 6 linee/);
  await t.card("Concentrica").click();
  assert.match(await t.status(), /: 34 guide\./);
  await t.card("Colonne").click();
  await t.settle();
  assert.equal(await guides.count(), 0, "straight grids have nothing to choose");
  assert.deepEqual(t.errors, []);
});

test("colour and weight", async () => {
  const t = await open(1);
  await t.card("Radiale").click();
  await t.settle();
  await t.button("Colore e linee").click();
  await t.ui.locator(".swatch").nth(2).click();
  await t.settle();
  await t.input("Spessore").fill("4");
  await t.settle();
  let d = await t.doc();
  assert.deepEqual([d.layers[0].stroke.color, d.layers[0].stroke.width, d.colors], ["#ff2e88", 4, ["#a9567a"]], "guides are paler than the drawing");
  await t.card("Colonne").click();
  await t.settle();
  assert.equal(await t.input("Spessore").count(), 0, "guides have no weight");
  await t.input("Colore").fill("00ff00");
  await t.input("Colore").press("Tab");
  await t.settle();
  assert.deepEqual((await t.doc()).colors, ["#00ff00"]);
});

test("custom grids and artboards are saved, used and deleted", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.input("Colonne").fill("8");
  await t.button("Salva griglia").click();
  await t.ui.locator(".fold-body input").fill("Otto");
  await t.button("Salva").click();
  await t.card("Radiale").click();
  await t.button("Le mie").click();
  await t.card("Otto").click();
  await t.settle();
  assert.equal((await t.doc()).v.length, 16);
  await t.ui.locator(".card-x").click();
  await t.settle();
  assert.equal(await t.ui.locator(".card").count(), 0);

  await t.button("TAVOLE").click();
  await t.input("Larghezza").fill("640");
  await t.button("Salva tavola").click();
  await t.ui.locator(".fold-body input").fill("Banner");
  await t.ui.locator(".fold-body input").press("Enter");
  await t.button("Le mie").click();
  await t.card("Banner").click();
  await t.button("Crea tavola da disegno").click();
  await t.settle();
  assert.deepEqual((await t.doc()).boards, ["01 - Instagram verticale", "02 - Banner"]);
  assert.deepEqual(t.errors, []);
});

test("artboard formats: search, category, swap, units and new document", async () => {
  const t = await open(1);
  const cards = async () => { await t.settle(); return t.ui.locator(".list .card").count(); };
  await t.button("TAVOLE").click();
  assert.equal(await cards(), 55);
  await t.ui.locator(".top input").fill("storia");
  assert.equal(await cards(), 1);
  await t.ui.locator(".top input").fill("");
  await t.next(t.ui.locator(".top"));
  assert.equal(await cards(), 13);
  await t.card("A4").click();
  await t.check("Crea un nuovo documento").click();
  await t.input("Pixel/pollice").fill("150");
  await t.ui.locator(".settings .link").click();
  await t.settle();
  assert.equal(await t.input("Larghezza").inputValue(), "297");
  await t.button("Crea tavola da disegno").click();
  assert.match(await t.status(), /Documento creato/);
  const size = await t.page.evaluate(() => { const d = window.preview.mock.photoshop.app.activeDocument; return [d.width, d.height, d.resolution, window.preview.mock.photoshop.app.documents.length]; });
  assert.deepEqual(size, [1754, 1240, 150, 2]);
  await t.button("Adatta sfondo").click();
  assert.match(await t.status(), /Sfondo aggiunto/);
  assert.deepEqual(t.errors, []);
});

test("choices step through their options", async () => {
  const t = await open(1);
  await t.card("Modulare").click();
  await t.settle();
  const style = t.ui.locator(".field", { hasText: "Stile" });
  assert.equal(await style.locator(".choice-name").textContent(), "Linee");
  await t.next(style);
  await t.settle();
  assert.equal(await style.locator(".choice-name").textContent(), "Moduli");
  assert.match((await t.doc()).xmp, /"style":"modules"/);
  await style.locator(".choice-name").click();
  await t.settle();
  assert.match((await t.doc()).xmp, /"style":"lines"/);
});

test("the chosen unit is shown, kept after a restart, and does not move the grid", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const before = (await t.doc()).v;
  await t.button("cm").click();
  await t.settle();
  assert.equal(await t.input("Margine").inputValue(), "0,706");
  assert.equal(await t.ui.locator(".size").textContent(), "38,1 × 47,625 cm");
  assert.deepEqual((await t.doc()).v, before);
  await t.input("Spazio").fill("1");
  await t.settle();
  assert.match((await t.doc()).xmp, /"unit":"cm"/);
  await t.page.reload();
  assert.equal(await t.ui.locator(".top .segment.on").first().textContent(), "cm");
});

test("a resized artboard offers to update its grid", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  await t.page.evaluate(() => { const b = window.preview.mock.photoshop.app.activeDocument.artboards[0]; b._.artboard = { left: 0, top: 0, right: 600, bottom: 1350 }; window.preview.mock.emit("historyStateChanged"); });
  await t.settle();
  await t.button("Aggiorna").click();
  await t.settle();
  assert.equal(await t.ui.locator(".notice").count(), 0);
  const { v } = await t.doc();
  assert.equal(v[v.length - 1], 580);
});

test("menu: hide all, self-test and log", async () => {
  const t = await open(1);
  await t.card("Colonne").click();
  await t.settle();
  const menu = (id) => t.page.evaluate((x) => window.preview.entry.panels.keyline.invokeMenu(x), id);
  await menu("toggleAll");
  await t.settle();
  assert.equal((await t.doc()).v.length, 0);
  await menu("toggleAll");
  await t.settle();
  assert.equal((await t.doc()).v.length, 12);
  await menu("selfTest");
  await t.ui.locator(".report").waitFor();
  assert.match(await t.ui.locator(".report").inputValue(), /All checks passed/);
  await t.button("Chiudi").click();
  await t.settle();
  assert.equal(await t.ui.locator(".title").textContent(), "Colonne");
  await menu("lastRun");
  await t.settle();
  assert.match(await t.ui.locator(".report").inputValue(), /Sessione attuale:/);
  assert.deepEqual(t.errors, []);
});

});
