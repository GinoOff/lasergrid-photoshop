/* The panel: draws the interface, keeps its state and passes work to the host. */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const { units: U, grids: Grids, bento: B, formats: F } = LG;
  const { el, icon, rows, field, fieldRows, fill } = LG.ui;

  const COLORS = ["#00e5ff", "#ff8a1f", "#ff2e88", "#ffe14d", "#3dff8b", "#ffffff", "#000000"];
  const SLOT_COLOR = { 1: COLORS[0], 2: COLORS[1] };
  const DRAW_DELAY = 120;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const autoWeight = (rect) => Math.max(1, Math.round(Math.max(rect.w, rect.h) / 1350));
  const number = (v) => String(v).replace(".", ",");
  const GUIDES = [["all", "Tutti i punti"], ["main", "Essenziali"], ["none", "Nessuna"]];
  /* A greyer version of a colour, for guides that lie over a drawing in that colour. */
  const soften = (hex) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.4 + 112 * 0.6).toString(16).padStart(2, "0")).join("");
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function createPanel(mount, host, store) {
    const S = {
      tab: store.get("tab"),
      gridView: "all", formatView: "all",
      category: "all", query: "",
      unit: U.UNITS.includes(store.get("unit")) ? store.get("unit") : "px",
      size: { w: 1080, h: 1350, unit: "px", name: "Instagram verticale", id: "instagram-verticale" },
      ppi: Object.assign({ screen: 72, print: 300 }, store.get("ppi")), newDocument: false,
      target: null, grids: {}, loaded: {}, configs: { 1: null, 2: null }, slot: 1, second: false,
      clipboard: null, saveOpen: false, saveName: "", lineOpen: false, outdated: false, crash: LG.trace.interrupted ? LG.trace.previous : null,
    };
    /* Settings tried for each grid on each artboard, so switching back and forth loses nothing. */
    const memory = {};

    const box = (cls) => el("div", { class: cls });
    const ui = { tabs: box("tabs"), top: box("top"), list: box("list"), settings: box("settings"), status: box("status") };
    const panel = el("div", { class: "panel" },
      el("div", { class: "header" }, el("div", { class: "brand" }, "LASER", el("span", { class: "brand-2" }, "GRID")), el("img", { class: "mark", src: "icons/mark.png" })),
      el("div", { class: "beam" }), ui.tabs, ui.top, ui.list, ui.settings, ui.status);
    mount.appendChild(panel);

    const say = (text, bad) => {
      ui.status.className = "status" + (bad ? " bad" : "");
      ui.status.textContent = text;
    };
    const fail = (e) => {
      LG.trace.step("error: " + ((e && e.stack) || e));
      LG.trace.idle();
      say((e && e.message) || String(e), true);
    };

    const { build, keep, button, checkbox, choice, textField, stepper } = LG.ui.createControls(panel, fail);
    const config = () => S.configs[S.slot];
    /* Shows one child, leaving it in place when it is already there. */
    const show = (node, child) => { if (node.firstChild !== child || node.childNodes.length !== 1) fill(node, child); };
    const mark = (node, cls, on) => { const c = cls + (on ? " on" : ""); if (node.className !== c) node.className = c; };
    const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

    /* ---------- work queue: Photoshop runs one command at a time ---------- */

    let chain = Promise.resolve(), waiting = 0;

    function enqueue(work) {
      waiting++;
      chain = chain.then(work).catch(fail).then(() => { waiting--; if (!waiting) { LG.trace.idle(); refreshSoon(); } });
      return chain;
    }

    /* ---------- drawing ---------- */

    const keyOf = (t) => (t ? `${t.docId}:${t.layerId || 0}` : "");
    const pending = {};
    let timer = null;

    /* Draws a slot's current settings. Changes made close together are drawn once. */
    function draw(slot, delay) {
      pending[slot] = { target: S.target, config: copy(S.configs[slot]) };
      clearTimeout(timer);
      timer = setTimeout(flush, delay === undefined ? DRAW_DELAY : delay);
    }

    function flush() {
      clearTimeout(timer);
      timer = null;
      for (const slot of [1, 2]) {
        if (!pending[slot]) continue;
        enqueue(async () => {
          const job = pending[slot];
          if (!job) return;
          delete pending[slot];
          await drawNow(slot, job.target, job.config);
        });
      }
    }

    const planOf = (c, target) => Grids.plan(c.grid, target.rect, c.params, c.unit, target.ppi, { guides: c.guides, draw: c.draw });

    async function drawNow(slot, target, c) {
      const now = await host.getTarget();
      if (keyOf(now) === keyOf(target)) target = now;
      const grid = Grids.byId[c.grid], plan = planOf(c, target);
      const guides = c.strokes ? null : plan.guides, paths = c.strokes ? plan.paths : plan.drawn;
      if (!guides && !paths.length) throw new Error("Scegli almeno le guide o il disegno.");
      say("Creo la griglia…");
      await host.drawGrid(target, {
        slot, title: grid.name, paths, guides, settings: c, locked: !c.strokes, guideColor: paths.length ? soften(c.color) : c.color,
        style: { color: c.color, weight: c.weight || autoWeight(target.rect), filled: !!(grid.dots && c.strokes) },
      });
      if (keyOf(S.target) === keyOf(target)) {
        /* Taken in here, so the next refresh sees nothing new and leaves fields being typed in alone. */
        S.loaded[slot] = JSON.stringify(c);
        S.grids = await host.readGrids(target);
        if (S.outdated && S.tab === "grids") renderSettings();
      }
      const n = guides ? guides.v.length + guides.h.length : 0;
      say("Griglia aggiornata: " + [n && plural(n, "guida", "guide"), paths.length && plural(paths.length, "linea su livello", "linee su livello")].filter(Boolean).join(" e ") + "."
        + (plan.reduced && !c.strokes ? " Troppi punti: ho messo solo le guide essenziali." : ""));
    }

    /* ---------- state changes ---------- */

    function needTarget() {
      if (S.target) return true;
      say("Apri un documento o crea una tavola da disegno.", true);
      return false;
    }

    const defaults = (grid) => Grids.defaults(grid, S.target.rect, S.unit, S.target.ppi);
    const memoryKey = (slot, grid) => `${keyOf(S.target)}:${slot}:${grid}`;

    function applyConfig(slot, given) {
      const before = S.configs[slot] || {};
      const params = given.params ? Grids.convert(given.grid, Grids.sanitize(given.grid, given.params, defaults(given.grid)), given.unit || S.unit, S.unit, S.target.ppi) : null;
      const pick = (key, fallback) => (given[key] !== undefined ? given[key] : before[key] !== undefined ? before[key] : fallback);
      S.configs[slot] = {
        grid: given.grid, unit: S.unit, params: params || defaults(given.grid),
        strokes: pick("strokes", false), color: pick("color", SLOT_COLOR[slot]), weight: pick("weight", 0),
        /* These belong to the grid: what suits circles does not suit dots. */
        guides: GUIDES.some((g) => g[0] === given.guides) ? given.guides : "all", draw: given.draw === undefined ? !Grids.byId[given.grid].dots : given.draw,
      };
    }

    function changed() {
      const c = config();
      memory[memoryKey(S.slot, c.grid)] = { params: copy(c.params), unit: c.unit, guides: c.guides, draw: c.draw };
      draw(S.slot);
    }

    function chooseGrid(id) {
      if (!needTarget()) return;
      LG.trace.step("chose " + id);
      applyConfig(S.slot, Object.assign({ grid: id }, memory[memoryKey(S.slot, id)]));
      renderList(); renderSettings();
      if (ui.settings.scrollTop) ui.settings.scrollTop = 0;
      draw(S.slot, 0);
    }

    function useConfig(given) {
      if (!needTarget()) return;
      applyConfig(S.slot, copy(given));
      renderList(); renderSettings();
      changed();
    }

    function setUnit(unit) {
      const ppi = S.target ? S.target.ppi : 72;
      for (const slot of [1, 2]) {
        const c = S.configs[slot];
        if (c) { c.params = Grids.convert(c.grid, c.params, c.unit, unit, ppi); c.unit = unit; }
      }
      S.unit = unit;
      store.set("unit", unit);
      renderTop(); renderSettings();
    }

    function removeGrid(slot) {
      const target = S.target;
      delete pending[slot];
      S.configs[slot] = null;
      if (slot === 2) { S.second = false; S.slot = 1; }
      renderList(); renderSettings();
      enqueue(async () => { await host.removeGrid(target, slot); say("Griglia rimossa."); });
    }

    function setSecond(on) {
      if (!on) { if (S.configs[2]) removeGrid(2); else { S.second = false; S.slot = 1; renderList(); renderSettings(); } return; }
      S.second = true;
      S.slot = 2;
      say("Scegli la seconda griglia.");
      renderList(); renderSettings();
    }

    function toggleVisible() {
      const slot = S.slot, target = S.target, g = S.grids[slot];
      if (!g) return;
      const visible = !g.visible;
      enqueue(async () => { await host.setGridVisible(target, slot, visible); say(visible ? "Griglia visibile." : "Griglia nascosta."); });
    }

    function release() {
      const slot = S.slot, target = S.target, c = config();
      flush();
      S.configs[slot] = null;
      if (slot === 2) { S.second = false; S.slot = 1; }
      renderList(); renderSettings();
      enqueue(async () => { await host.releaseGrid(target, slot, Grids.byId[c.grid].name); say("Griglia staccata: ora è un normale livello forma."); });
    }

    async function toggleAll() {
      await enqueue(async () => {
        const r = await host.toggleAll();
        say(r.count ? (r.visible ? "Griglie visibili." : "Griglie nascoste.") : "In questo documento non ci sono griglie.");
      });
    }

    /* ---------- following Photoshop ---------- */

    let refreshTimer = null, refreshing = false;

    function refreshSoon() {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 80);
    }

    async function refresh() {
      if (waiting || timer || refreshing) return;
      refreshing = true;
      try {
        const target = await host.getTarget(), found = target ? await host.readGrids(target) : {};
        if (!waiting && !timer) adopt(target, found);
      } catch (e) {
        /* Photoshop is in the middle of something; the next event tries again. */
      } finally {
        refreshing = false;
      }
    }

    function adopt(target, found) {
      const moved = keyOf(target) !== keyOf(S.target);
      const r = target && target.rect, q = S.target && S.target.rect;
      const resized = moved || !!(r && q && (r.w !== q.w || r.h !== q.h || target.ppi !== S.target.ppi));
      const renamed = !!(target && S.target && target.name !== S.target.name);
      const looks = (g) => JSON.stringify([1, 2].map((s) => (g[s] ? [g[s].visible, g[s].data.rect.w, g[s].data.rect.h] : null)));
      let update = resized || looks(found) !== looks(S.grids);
      S.target = target;
      S.grids = found;
      if (moved) { S.configs = { 1: null, 2: null }; S.loaded = {}; S.slot = 1; S.second = false; }
      for (const slot of [1, 2]) {
        const settings = found[slot] ? found[slot].data.settings : null, text = settings ? JSON.stringify(settings) : undefined;
        if (text === S.loaded[slot]) continue;
        S.loaded[slot] = text;
        update = true;
        if (settings && Grids.byId[settings.grid]) applyConfig(slot, settings);
        else S.configs[slot] = null;
        if (slot === 2) { S.second = !!S.configs[2] || (S.second && !moved); if (!S.second) S.slot = 1; }
      }
      if (moved) {
        const n = [1, 2].filter((s) => S.configs[s]).length;
        say(!target ? "" : n ? `${plural(n, "griglia ritrovata", "griglie ritrovate")}.` : "Scegli una griglia.");
      }
      if (resized || renamed) { renderTop(); if (S.tab === "artboards") renderSettings(); }
      if (update && S.tab === "grids") { renderList(); renderSettings(); }
      if (moved && ui.settings.scrollTop) ui.settings.scrollTop = 0;
    }

    /* ---------- rendering ---------- */

    function render() {
      renderTabs(); renderTop(); renderList(); renderSettings();
    }

    const toTop = () => { for (const n of [ui.list, ui.settings]) if (n.scrollTop) n.scrollTop = 0; };

    const tabs = {};
    build(ui.tabs, () => {
      for (const [id, label] of [["grids", "GRIGLIE"], ["artboards", "TAVOLE"]]) {
        tabs[id] = button("tab", () => {
          if (S.tab === id) return;
          S.tab = id;
          store.set("tab", id);
          S.saveOpen = false;
          S.saveName = "";
          render();
          toTop();
        }, label);
        ui.tabs.appendChild(tabs[id]);
      }
    });

    function renderTabs() {
      for (const id of Object.keys(tabs)) mark(tabs[id], "tab", S.tab === id);
    }

    /* A row of buttons of which one is on. */
    function segments(options, get, set) {
      const parts = options.map(([id, text]) => [id, button("segment", () => set(id), text)]);
      return { node: el("div", { class: "segments" }, parts.map((p) => p[1])), update: () => parts.forEach(([id, node]) => mark(node, "segment", get() === id)) };
    }

    const views = (key) => segments([["all", "Tutte"], ["custom", "Le mie"]], () => S[key], (id) => { S[key] = id; renderTop(); renderList(); toTop(); });

    const gridTop = () => {
      const name = box("target"), size = box("size"), choose = views("gridView"), units = segments(U.UNITS.map((u) => [u, u]), () => S.unit, setUnit);
      const node = el("div", null, el("div", { class: "readout" }, name, size), units.node, choose.node);
      return { node, update() {
        const t = S.target, n = (v) => number(U.round(U.fromPx(v, S.unit, t.ppi), S.unit));
        write(name, t ? t.name : "Nessun documento");
        write(size, t ? `${n(t.rect.w)} × ${n(t.rect.h)} ${S.unit}` : "");
        units.update(); choose.update();
      } };
    };

    const formatTop = () => {
      const choose = views("formatView");
      const search = textField(S.query, { placeholder: "Cerca un formato", typing: (t) => { S.query = t; renderList(); } });
      const category = choice([["all", "Tutti"]].concat(F.CATEGORIES), S.category, (v) => { S.category = v; renderList(); toTop(); });
      return { node: el("div", null, el("div", { class: "row" }, el("div", { class: "half" }, search), el("div", { class: "half" }, category)), choose.node), update: choose.update };
    };

    let topView = null;

    function renderTop() {
      if (!topView || topView.tab !== S.tab) topView = Object.assign(build(ui.top, S.tab === "grids" ? gridTop : formatTop), { tab: S.tab });
      topView.update();
      show(ui.top, topView.node);
    }

    const empty = (text) => el("div", { class: "empty" }, text);

    function card(opts) {
      return button("card" + (opts.on ? " on" : ""), opts.action,
        opts.picture, el("div", { class: "card-name" }, opts.name), opts.detail && el("div", { class: "card-detail" }, opts.detail),
        opts.remove && button("card-x", opts.remove, icon("close")));
    }

    const thumb = (id) => el("img", { class: "thumb", src: `thumbs/${id}.png` });
    const cardRows = (cards, cls) => el("div", null, rows(cards, 2, "card-row" + (cls || "")));

    /* The grid cards are made once per visit to the tab; only the highlight moves. */
    let gridCards = null;

    function renderList() {
      if (S.tab === "grids" && S.gridView === "all") {
        if (!gridCards) {
          build(ui.list, () => {
            const cards = Grids.GRIDS.map((g) => [g.id, card({ name: g.name, picture: thumb(g.id), action: () => chooseGrid(g.id) })]);
            gridCards = { cards, node: cardRows(cards.map((c) => c[1])) };
          });
        }
        const c = config();
        gridCards.cards.forEach(([id, node]) => mark(node, "card", !!c && c.grid === id));
        show(ui.list, gridCards.node);
        return;
      }
      gridCards = null;
      build(ui.list, () => fill(ui.list, S.tab === "grids" ? savedGrids() : formatCards()));
    }

    function savedGrids() {
      const saved = store.get("grids").filter((g) => Grids.byId[g.config.grid]);
      if (!saved.length) return empty("Nessuna griglia salvata. Regola una griglia, poi usa “Salva griglia”.");
      return cardRows(saved.map((g) => card({
        name: g.name, detail: Grids.byId[g.config.grid].name, picture: thumb(g.config.grid), action: () => useConfig(g.config),
        remove: () => { store.remove("grids", g.id); renderList(); say(`“${g.name}” eliminata.`); },
      })), " saved");
    }

    function formatCards() {
      const custom = S.formatView === "custom", all = custom ? store.get("formats") : F.FORMATS;
      const found = F.find(all, S.query, custom ? "all" : S.category);
      if (!found.length) return empty(all.length ? "Nessun formato corrisponde." : "Nessuna tavola salvata. Scrivi le misure, poi usa “Salva tavola”.");
      return cardRows(found.map((f) => card({
        name: f.name, detail: `${number(f.w)} × ${number(f.h)} ${f.unit}`, picture: outline(f), on: S.size.id === f.id,
        action: () => { S.size = { w: f.w, h: f.h, unit: f.unit, name: f.name, id: f.id }; renderList(); renderSettings(); },
        remove: custom ? () => { store.remove("formats", f.id); renderList(); say(`“${f.name}” eliminata.`); } : null,
      })), custom ? " saved" : " tall");
    }

    /* A small rectangle in the format's proportions. */
    function outline(f) {
      const k = Math.min(64 / f.w, 44 / f.h);
      return el("div", { class: "outline-box" }, el("div", { class: "outline", style: { width: Math.max(4, Math.round(f.w * k)) + "px", height: Math.max(4, Math.round(f.h * k)) + "px" } }));
    }

    const small = (label, action, off) => button("btn small" + (off ? " off" : ""), action, label);
    const actions = (...buttons) => el("div", { class: "actions" }, ...buttons);
    const hint = (text) => el("div", { class: "hint" }, text);

    function saveBox(title, save) {
      const open = S.saveOpen, parts = [button("fold-title", () => { S.saveOpen = !open; renderSettings(); }, icon(open ? "open" : "closed"), title)];
      if (open) {
        const go = () => {
          const text = S.saveName.trim();
          if (!text) { say("Scrivi prima un nome.", true); return; }
          save(text);
          S.saveOpen = false;
          S.saveName = "";
          renderList(); renderSettings();
          say(`“${text}” salvata in “Le mie”.`);
        };
        const name = textField(S.saveName, { placeholder: "Nome", typing: (t) => { S.saveName = t; }, enter: (input) => { S.saveName = input.value; go(); } });
        parts.push(el("div", { class: "row fold-body" }, el("div", { class: "grow" }, name), small("Salva", () => { S.saveName = name.value; go(); })));
      }
      return el("div", { class: "fold" }, parts);
    }

    function renderSettings() {
      build(ui.settings, () => fill(ui.settings, S.tab === "grids" ? gridSettings() : artboardSettings()));
    }

    function gridSettings() {
      const c = config(), parts = [];
      if (S.crash) parts.push(crashNotice());
      if (S.second) {
        const name = (slot) => (S.configs[slot] ? Grids.byId[S.configs[slot].grid].name : "Scegli…");
        parts.push(el("div", { class: "slots" }, [1, 2].map((slot) => button("slot" + (S.slot === slot ? " on" : ""),
          () => { S.slot = slot; renderList(); renderSettings(); },
          el("div", { class: "slot-color", style: { backgroundColor: (S.configs[slot] || { color: SLOT_COLOR[slot] }).color } }), el("div", { class: "slot-name" }, `${slot}  ${name(slot)}`)))));
      }
      if (!c) {
        parts.push(empty(S.slot === 2 ? "Scegli la seconda griglia dall’elenco qui sopra." : S.target ? "Scegli una griglia dall’elenco qui sopra." : "Apri un documento, oppure creane uno nella scheda TAVOLE."));
        if (S.clipboard && S.target) parts.push(actions(small("Incolla griglia", () => useConfig(S.clipboard))));
        if (S.second) parts.push(checkbox("Aggiungi seconda griglia", true, () => setSecond(false)));
        return parts;
      }

      const grid = Grids.byId[c.grid], shown = S.grids[S.slot], hidden = shown && !shown.visible;
      parts.push(el("div", { class: "title-row" }, el("div", { class: "title" }, grid.name), button("icon-btn", toggleVisible, icon(hidden ? "hidden" : "eye"))));
      parts.push(actions(
        small("Copia", () => { S.clipboard = copy(c); say("Griglia copiata. Scegli un’altra tavola e incolla."); renderSettings(); }),
        small("Incolla", () => { if (S.clipboard) useConfig(S.clipboard); }, !S.clipboard),
        small("Ripristina", () => useConfig({ grid: c.grid })),
        small("Rimuovi", () => removeGrid(S.slot))));

      const q = S.target && S.target.rect, drawn = shown && shown.data.rect;
      S.outdated = !!(drawn && q && (Math.abs(drawn.w - q.w) > 0.5 || Math.abs(drawn.h - q.h) > 0.5));
      if (S.outdated) parts.push(el("div", { class: "notice" }, el("div", null, "Le misure sono cambiate da quando la griglia è stata creata."), actions(small("Aggiorna", () => draw(S.slot, 0)))));

      const note = el("div", { class: "note" });
      const updateNote = () => { note.textContent = grid.note ? grid.note(c.params) : ""; };
      updateNote();
      const set = (key, value) => { c.params = Object.assign({}, c.params, { [key]: value }); updateNote(); changed(); };
      const isBento = (f) => f.type === "bento";
      parts.push(...fieldRows(grid.fields.filter((f) => !isBento(f)).map((f) => fieldFor(f, c, set))));
      parts.push(...grid.fields.filter(isBento).map((f) => bentoField(f, c, set)));
      if (grid.note) parts.push(note);

      let plan = null;
      try { plan = planOf(c, S.target); } catch (e) { /* the message appears when drawing */ }
      const redo = (key) => (value) => { c[key] = value; renderSettings(); changed(); };
      if (!c.strokes && plan && plan.mixed) {
        parts.push(...fieldRows([field("Guide", choice(GUIDES, c.guides, redo("guides")), true)]));
        parts.push(checkbox(grid.dots ? "Disegna anche i punti" : "Disegna anche le linee", c.draw, redo("draw")));
        parts.push(hint(grid.dots ? "Ogni punto è l’incrocio di due guide." : "Photoshop non ammette guide curve o oblique. Le guide passano per i punti chiave della figura, dove i livelli si agganciano; il disegno sta su un livello bloccato."));
      }
      parts.push(checkbox(grid.dots ? "Crea come punti pieni" : "Crea come tracciati", c.strokes, (on) => { c.strokes = on; renderSettings(); draw(S.slot, 0); }));
      if (c.strokes) parts.push(hint("Livello forma modificabile, senza guide. Il pannello continua a sostituirlo finché non lo stacchi."), actions(small("Stacca dal pannello", release)));
      if (S.slot === 1 || S.second) parts.push(checkbox("Aggiungi seconda griglia", S.second, setSecond));
      parts.push(lineBox(c, c.strokes || !plan || plan.drawn.length > 0));
      parts.push(saveBox("Salva griglia", (name) => store.add("grids", { name, config: copy(c) })));
      return parts;
    }

    function fieldFor(f, c, set) {
      const v = c.params[f.key], unit = ` (${S.unit})`;
      const length = (value, change) => stepper({ value: U.round(value, S.unit), min: f.min, step: U.STEP[S.unit], set: change });
      if (f.type === "int" || f.type === "num") return field(f.label, stepper({ value: v, min: f.min, max: f.max, step: f.step, whole: f.type === "int", set: (n) => {
        set(f.key, n);
        if (c.params.tiles) { c.params.tiles = B.normalize(c.params.tiles, c.params.columns, c.params.rows); redrawBento(); }
      } }));
      if (f.type === "len") return field(f.label + unit, length(v, (n) => set(f.key, n)));
      if (f.type === "select") return field(f.label, choice(f.options, v, (o) => set(f.key, o)), true);
      if (f.type === "list") {
        return field(f.label, textField(v.join(" "), {
          typing: (t) => { const n = Grids.parseList(t); if (n) set(f.key, n); },
          done: (input) => { input.value = c.params[f.key].join(" "); },
        }), true);
      }
      const link = button("link", () => {
        const now = c.params[f.key], b = now.linked ? now.b : now.a, redraw = now.b !== b;
        c.params = Object.assign({}, c.params, { [f.key]: { linked: !now.linked, a: now.a, b } });
        renderSettings();
        if (redraw) changed();
      }, icon(v.linked ? "linked" : "unlinked"));
      if (v.linked) return field(f.label + unit, length(v.a, (n) => set(f.key, { linked: true, a: n, b: n })), false, link);
      const part = (key) => length(v[key], (n) => set(f.key, Object.assign({}, c.params[f.key], { [key]: n })));
      return [field(f.a + unit, part("a"), true), field(f.b + unit, part("b"), true, link)];
    }

    let redrawBento = () => {};

    function bentoField(f, c, set) {
      const WIDTH = 216, board = keep(el("div", { class: "bento" }), null);
      let from = null, to = null;
      redrawBento = () => {
        const { columns, rows: lines, tiles } = c.params, r = S.target.rect;
        const height = Math.round(Math.max(90, Math.min(260, (WIDTH * r.h) / r.w))), cw = WIDTH / columns, ch = height / lines;
        Object.assign(board.style, { width: WIDTH + "px", height: height + "px" });
        const tile = (t, cls) => el("div", { class: cls, style: { left: Math.round(t.c * cw) + 1 + "px", top: Math.round(t.r * ch) + 1 + "px", width: Math.round(t.cs * cw) - 3 + "px", height: Math.round(t.rs * ch) - 3 + "px" } });
        fill(board, tiles.map((t) => tile(t, "tile")), from ? [tile(B.block(from, to), "tile drag")] : []);
      };
      const cellAt = (e) => {
        const r = board.getBoundingClientRect(), { columns, rows: lines } = c.params;
        const at = (v, size, n) => Math.max(0, Math.min(n - 1, Math.floor((v / size) * n)));
        return { c: at(e.clientX - r.left, r.width, columns), r: at(e.clientY - r.top, r.height, lines) };
      };
      const move = (e) => { to = cellAt(e); redrawBento(); };
      const end = () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", end);
        const { columns, rows: lines, tiles } = c.params, a = from, b = to;
        from = null;
        set(f.key, a.c === b.c && a.r === b.r ? B.split(tiles, a) : B.merge(tiles, a, b, columns, lines));
        redrawBento();
      };
      board.addEventListener("mousedown", (e) => {
        e.preventDefault();
        from = to = cellAt(e);
        redrawBento();
        document.addEventListener("mousemove", move);
        document.addEventListener("mouseup", end);
      });
      redrawBento();
      return el("div", null, el("div", { class: "label-row" }, el("div", { class: "label" }, f.label)), board,
        hint("Trascina sulle celle per unirle. Fai clic su un riquadro per dividerlo."),
        actions(
          small("Mescola", () => { set(f.key, B.shuffle(c.params.columns, c.params.rows)); redrawBento(); }),
          small("Svuota", () => { set(f.key, B.normalize([], c.params.columns, c.params.rows)); redrawBento(); })));
    }

    function lineBox(c, drawn) {
      const open = S.lineOpen, title = button("fold-title", () => { S.lineOpen = !open; renderSettings(); }, icon(open ? "open" : "closed"), "Colore e linee");
      if (!open) return el("div", { class: "fold" }, title);
      const setColor = (hex) => { c.color = hex; renderSettings(); draw(S.slot); };
      const hex = textField(c.color, { done: (input) => {
        const m = /^#?([0-9a-f]{6})$/i.exec(input.value.trim());
        if (m) setTimeout(() => setColor("#" + m[1].toLowerCase()), 0); else input.value = c.color;
      } });
      const weight = drawn && stepper({ value: c.weight || autoWeight(S.target.rect), min: 0.25, max: 200, step: 1, set: (n) => { c.weight = n; draw(S.slot); } });
      return el("div", { class: "fold" }, title, el("div", { class: "fold-body" },
        el("div", { class: "swatches" }, COLORS.map((h) => button("swatch" + (h === c.color ? " on" : ""), () => setColor(h), el("div", { class: "swatch-in", style: { backgroundColor: h } })))),
        fieldRows([field("Colore", hex), weight && field("Spessore (px)", weight)])));
    }

    /* New documents measured in pixels or points start at 72 ppi, the rest at 300. */
    const mediumOf = (unit) => (unit === "px" || unit === "pt" ? "screen" : "print");

    function artboardSettings() {
      const z = S.size, fresh = S.newDocument || !S.target, medium = mediumOf(z.unit);
      const size = (key) => stepper({ value: z[key], min: 0.01, max: 300000, step: U.STEP[z.unit], set: (n) => { z[key] = n; z.id = null; } });
      const units = choice(U.UNITS.map((u) => [u, u]), z.unit, (u) => {
        const ppi = fresh ? S.ppi[medium] : S.target.ppi;
        z.w = U.convert(z.w, z.unit, u, ppi); z.h = U.convert(z.h, z.unit, u, ppi); z.unit = u;
        renderSettings();
      });
      return [
        S.crash && crashNotice(),
        el("div", { class: "heading" }, "Misure"),
        ...fieldRows([
          field("Larghezza", size("w")),
          field("Altezza", size("h"), false, button("link", () => { const w = z.w; z.w = z.h; z.h = w; renderSettings(); }, icon("swap"))),
          field("Unità", units),
          fresh && field("Pixel/pollice", stepper({ value: S.ppi[medium], min: 1, max: 9999, step: 1, set: (n) => { S.ppi[medium] = n; store.set("ppi", S.ppi); } })),
        ]),
        checkbox("Crea un nuovo documento", fresh, (on) => {
          if (!S.target) { say("Nessun documento aperto: ne verrà creato uno nuovo."); return; }
          S.newDocument = on; renderSettings();
        }),
        saveBox("Salva tavola", (name) => store.add("formats", { name, w: z.w, h: z.h, unit: z.unit })),
        button("btn big", createArtboard, "Crea tavola da disegno"),
        button("btn fit", fitBackground, "Adatta sfondo"),
        hint("Adatta il livello selezionato alla tavola, oppure aggiunge uno sfondo con il colore di primo piano."),
      ];
    }

    function createArtboard() {
      const fresh = S.newDocument || !S.target, z = S.size, ppi = fresh ? S.ppi[mediumOf(z.unit)] : S.target.ppi;
      const size = { name: z.name || "Su misura", ppi, w: Math.round(U.toPx(z.w, z.unit, ppi)), h: Math.round(U.toPx(z.h, z.unit, ppi)) };
      if (!z.id) size.name = `Su misura ${number(z.w)} × ${number(z.h)} ${z.unit}`;
      if (!(size.w >= 1 && size.h >= 1 && size.w <= 300000 && size.h <= 300000)) { say("Photoshop ammette da 1 a 300.000 pixel per lato.", true); return; }
      enqueue(async () => {
        await (fresh ? host.createDocument(size) : host.createArtboard(size));
        adopt(await host.getTarget(), {});
        say(fresh ? "Documento creato: le griglie andranno qui." : "Tavola aggiunta: le griglie andranno qui.");
      });
    }

    function fitBackground() {
      if (!needTarget()) return;
      const target = S.target;
      enqueue(async () => { say(await host.fitBackground(target) === "fitted" ? "Livello adattato alla tavola." : "Sfondo aggiunto con il colore di primo piano."); });
    }

    /* Shows text to select and copy in place of the settings. */
    function report(title, text) {
      const area = el("textarea", { class: "report" });
      area.value = text;
      build(ui.settings, () => fill(ui.settings, el("div", { class: "heading" }, title), keep(area, null), actions(small("Chiudi", renderSettings))));
    }

    function lastRun() {
      report("Registro", ["Sessione precedente:"].concat(LG.trace.previous, "", "Sessione attuale:", LG.trace.lines).join("\n"));
    }

    /* Shown when the last session stopped halfway through something. */
    function crashNotice() {
      return el("div", { class: "notice" },
        el("div", null, "Photoshop si è chiuso mentre LaserGrid lavorava. Ultimi passi:"),
        el("div", { class: "notice-step" }, S.crash.slice(-4).join(" → ")),
        actions(small("Dettagli", lastRun), small("Ignora", () => { S.crash = null; renderSettings(); })));
    }

    function selfTest() {
      return enqueue(async () => {
        say("Verifica in corso…");
        const result = await LG.selfTest(host, (text) => { LG.trace.step(text); say(text); });
        report(result.failed ? `Verifica: ${plural(result.failed, "controllo fallito", "controlli falliti")}` : "Verifica superata", result.text);
        say(result.failed ? "Seleziona il testo del resoconto e copialo." : "Tutti i controlli superati.", result.failed > 0);
      });
    }

    render();
    host.onChange(refreshSoon);
    /* Catches changes that sent no event by the time the user turns to the panel. */
    panel.addEventListener("mouseenter", refreshSoon);
    refreshSoon();

    return { refresh, toggleAll, selfTest, lastRun, state: S, idle: () => !waiting && !timer };
  }

  LG.createPanel = createPanel;
})(typeof window !== "undefined" ? window : globalThis);
