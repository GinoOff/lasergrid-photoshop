/* The panel: draws the interface, keeps its state and passes work to the host. */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const { units: U, grids: Grids, geometry: G, bento: B, formats: F } = LG;

  const COLORS = ["#00e5ff", "#ff8a1f", "#ff2e88", "#ffe14d", "#3dff8b", "#ffffff", "#000000"];
  const SLOT_COLOR = { 1: COLORS[0], 2: COLORS[1] };
  const DRAW_DELAY = 120;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const autoWeight = (rect) => Math.max(1, Math.round(Math.max(rect.w, rect.h) / 1350));

  /* ---------- small DOM helpers ---------- */

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const key of Object.keys(props || {})) {
      const v = props[key];
      if (v === null || v === undefined || v === false) continue;
      if (key === "class") node.className = v;
      else if (key === "style") Object.assign(node.style, v);
      else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), v);
      else node.setAttribute(key, v === true ? key : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
    return node;
  }

  /* Styled divs stand in for buttons: UXP draws native buttons its own way. */
  function button(cls, action, props, ...children) {
    const run = (e) => { e.stopPropagation(); action(e); };
    return el("div", Object.assign({
      class: cls, tabindex: "0", role: "button", onclick: run,
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run(e); } },
    }, props), ...children);
  }

  const icon = (name) => el("img", { class: "icon", src: `icons/${name}.png` });

  const checkbox = (label, on, action) => button("check" + (on ? " on" : ""), () => action(!on), null, el("div", { class: "box" }, el("div", { class: "dot" })), el("div", { class: "check-label" }, label));

  function parseNumber(text) {
    const t = String(text).trim().replace(",", ".");
    return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : NaN;
  }

  /*
   * Number box with arrows. set(value) is called while typing, with values already in range.
   * Arrow keys work too; Shift steps by ten.
   */
  function stepper(opts) {
    const { min, max, step, whole } = opts;
    const fit = (v) => {
      const c = Math.min(max === undefined ? 1e6 : max, Math.max(min === undefined ? -1e6 : min, v));
      return whole ? Math.round(c) : Math.round(c * 1e4) / 1e4;
    };
    let value = opts.value;
    const input = el("input", { type: "text", class: "num" });
    input.value = String(value);
    const put = (v) => { if (v !== value) { value = v; opts.set(v); } };
    const nudge = (sign, e) => {
      const typed = parseNumber(input.value);
      put(fit((isNaN(typed) ? value : typed) + sign * step * (e && e.shiftKey ? 10 : 1)));
      input.value = String(value);
    };
    input.addEventListener("input", () => { const v = parseNumber(input.value); if (!isNaN(v) && fit(v) === v) put(v); });
    input.addEventListener("change", () => { const v = parseNumber(input.value); if (!isNaN(v)) put(fit(v)); input.value = String(value); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); nudge(e.key === "ArrowUp" ? 1 : -1, e); }
    });
    return el("div", { class: "stepper" }, input, el("div", { class: "arrows" },
      button("arrow", (e) => nudge(1, e), { tabindex: null }, icon("up")),
      button("arrow", (e) => nudge(-1, e), { tabindex: null }, icon("down"))));
  }

  function dropdown(options, value, set) {
    const node = el("select", { class: "select" }, options.map(([v, label]) => el("option", { value: v, selected: v === value }, label)));
    node.addEventListener("change", () => set(node.value));
    return node;
  }

  const field = (label, control, cls, extra) => el("div", { class: "field" + (cls ? " " + cls : "") }, el("div", { class: "label-row" }, el("div", { class: "label" }, label), extra), control);

  /* ---------- panel ---------- */

  function createPanel(mount, host, store) {
    const S = {
      tab: store.get("tab"),
      gridView: "all", formatView: "all",
      category: "all", query: "",
      unit: U.UNITS.includes(store.get("unit")) ? store.get("unit") : "px",
      size: { w: 1080, h: 1350, unit: "px", name: "Instagram Portrait Post", id: "instagram-portrait-post" },
      ppi: Object.assign({ screen: 72, print: 300 }, store.get("ppi")), newDocument: false,
      target: null, grids: {}, loaded: {}, configs: { 1: null, 2: null }, slot: 1, second: false,
      clipboard: null, saveOpen: false, saveName: "", lineOpen: false, outdated: false,
      status: { text: "", bad: false },
    };
    /* Settings tried for each grid on each artboard, so switching back and forth loses nothing. */
    const memory = {};

    const ui = {
      tabs: el("div", { class: "tabs" }), top: el("div", { class: "top" }), list: el("div", { class: "list" }),
      settings: el("div", { class: "settings" }), status: el("div", { class: "status" }),
    };
    mount.appendChild(el("div", { class: "panel" },
      el("div", { class: "header" }, el("div", { class: "brand" }, "LASER", el("span", { class: "brand-2" }, "GRID")), el("img", { class: "mark", src: "icons/mark.png" }), el("div", { class: "beam" })),
      ui.tabs, ui.top, ui.list, ui.settings, ui.status));

    const config = () => S.configs[S.slot];
    const fill = (node, ...children) => {
      const top = node.scrollTop;
      while (node.firstChild) node.removeChild(node.firstChild);
      children.flat().forEach((c) => { if (c) node.appendChild(c); });
      if (top) node.scrollTop = top;
    };

    function say(text, bad) {
      S.status = { text, bad: !!bad };
      ui.status.className = "status" + (bad ? " bad" : "");
      ui.status.textContent = text;
    }

    /* ---------- work queue: Photoshop runs one command at a time ---------- */

    let chain = Promise.resolve(), waiting = 0;

    function enqueue(work) {
      waiting++;
      chain = chain.then(work).catch((e) => say(e.message || String(e), true)).then(() => { waiting--; if (!waiting) refreshSoon(); });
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

    async function drawNow(slot, target, c) {
      const now = await host.getTarget();
      if (keyOf(now) === keyOf(target)) target = now;
      const grid = Grids.byId[c.grid], paths = Grids.build(c.grid, target.rect, c.params, c.unit, target.ppi);
      say("Building grid…");
      const guides = c.guides ? G.guidePositions(paths) : null;
      await host.drawGrid(target, {
        slot, title: grid.name, paths, guides, settings: c, locked: !c.strokes,
        style: { color: c.color, weight: c.weight || autoWeight(target.rect), filled: !!(grid.dots && c.strokes) },
      });
      if (keyOf(S.target) === keyOf(target)) {
        /* Taken in here, so the next refresh sees nothing new and leaves fields being typed in alone. */
        S.loaded[slot] = JSON.stringify(c);
        S.grids = await host.readGrids(target);
        if (S.outdated && S.tab === "grids") renderSettings();
      }
      say(`Updated grid: ${paths.length} path${paths.length === 1 ? "" : "s"}.`);
    }

    /* ---------- state changes ---------- */

    function needTarget() {
      if (S.target) return true;
      say("Open a document or create an artboard first.", true);
      return false;
    }

    const defaults = (grid) => Grids.defaults(grid, S.target.rect, S.unit, S.target.ppi);
    const memoryKey = (slot, grid) => `${keyOf(S.target)}:${slot}:${grid}`;

    function applyConfig(slot, given) {
      const before = S.configs[slot] || {};
      const params = given.params ? Grids.convert(given.grid, Grids.sanitize(given.grid, given.params, defaults(given.grid)), given.unit || S.unit, S.unit, S.target.ppi) : null;
      const keep = (key, fallback) => (given[key] !== undefined ? given[key] : before[key] !== undefined ? before[key] : fallback);
      S.configs[slot] = {
        grid: given.grid, unit: S.unit, params: params || defaults(given.grid),
        strokes: keep("strokes", false), color: keep("color", SLOT_COLOR[slot]), weight: keep("weight", 0), guides: keep("guides", false),
      };
    }

    function changed() {
      const c = config();
      memory[memoryKey(S.slot, c.grid)] = { params: copy(c.params), unit: c.unit };
      draw(S.slot);
    }

    function chooseGrid(id) {
      if (!needTarget()) return;
      applyConfig(S.slot, Object.assign({ grid: id }, memory[memoryKey(S.slot, id)]));
      renderList(); renderSettings();
      ui.settings.scrollTop = 0;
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
      enqueue(async () => { await host.removeGrid(target, slot); say("Grid removed."); });
    }

    function setSecond(on) {
      if (!on) { if (S.configs[2]) removeGrid(2); else { S.second = false; S.slot = 1; renderList(); renderSettings(); } return; }
      S.second = true;
      S.slot = 2;
      say("Choose the second grid.");
      renderList(); renderSettings();
    }

    function toggleVisible() {
      const slot = S.slot, target = S.target, g = S.grids[slot];
      if (!g) return;
      const visible = !g.visible;
      enqueue(async () => { await host.setGridVisible(target, slot, visible); say(visible ? "Grid shown." : "Grid hidden."); });
    }

    function release() {
      const slot = S.slot, target = S.target, c = config();
      flush();
      S.configs[slot] = null;
      if (slot === 2) { S.second = false; S.slot = 1; }
      renderList(); renderSettings();
      enqueue(async () => { await host.releaseGrid(target, slot, Grids.byId[c.grid].name); say("Grid detached. It is now a normal shape layer."); });
    }

    async function toggleAll() {
      await enqueue(async () => {
        const r = await host.toggleAll();
        say(r.count ? (r.visible ? "All grids shown." : "All grids hidden.") : "This document has no grids.");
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
        /* Photoshop is in the middle of something; the next event or poll tries again. */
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
        say(!target ? "" : n ? `Restored ${n} grid${n > 1 ? "s" : ""}.` : "Choose a grid.");
      }
      if (resized || renamed) { renderTop(); if (S.tab === "artboards") renderSettings(); }
      if (update && S.tab === "grids") { renderList(); renderSettings(); }
      if (moved) ui.settings.scrollTop = 0;
    }

    /* ---------- rendering ---------- */

    function render() {
      renderTabs(); renderTop(); renderList(); renderSettings();
    }

    function renderTabs() {
      const tab = (id, label) => button("tab" + (S.tab === id ? " on" : ""), () => {
        if (S.tab === id) return;
        S.tab = id;
        store.set("tab", id);
        S.saveOpen = false;
        S.saveName = "";
        render();
        ui.list.scrollTop = 0; ui.settings.scrollTop = 0;
      }, null, label);
      fill(ui.tabs, tab("grids", "GRIDS"), tab("artboards", "ARTBOARDS"));
    }

    const segments = (value, set, ...items) => el("div", { class: "segments" }, items.map(([id, label]) =>
      button("segment" + (value === id ? " on" : ""), () => set(id), null, label)));

    function renderTop() {
      if (S.tab === "grids") {
        const t = S.target, n = (v) => U.round(U.fromPx(v, S.unit, t.ppi), S.unit);
        fill(ui.top,
          el("div", { class: "readout" },
            el("div", { class: "target" }, t ? t.name : "No document"),
            el("div", { class: "size" }, t ? `${n(t.rect.w)} × ${n(t.rect.h)}` : ""),
            dropdown(U.UNITS.map((u) => [u, u]), S.unit, setUnit)),
          segments(S.gridView, (v) => { S.gridView = v; renderTop(); renderList(); ui.list.scrollTop = 0; }, ["all", "All grids"], ["custom", "Custom"]));
        return;
      }
      const search = el("input", { type: "text", class: "search", placeholder: "Find a format" });
      search.value = S.query;
      search.addEventListener("input", () => { S.query = search.value; renderList(); });
      fill(ui.top,
        el("div", { class: "heading" }, "Choose a format"),
        el("div", { class: "row" }, el("div", { class: "grow" }, search),
          dropdown([["all", "All formats"]].concat(F.CATEGORIES), S.category, (v) => { S.category = v; renderList(); ui.list.scrollTop = 0; })),
        segments(S.formatView, (v) => { S.formatView = v; renderTop(); renderList(); ui.list.scrollTop = 0; }, ["all", "All artboards"], ["custom", "Custom"]));
    }

    const empty = (text) => el("div", { class: "empty" }, text);

    function card(opts) {
      return button("card" + (opts.on ? " on" : ""), opts.action, { title: opts.name },
        el("div", { class: "card-in" }, opts.picture, el("div", { class: "card-name" }, opts.name), opts.detail && el("div", { class: "card-detail" }, opts.detail),
          opts.remove && button("card-x", opts.remove, { title: "Delete" }, icon("close"))));
    }

    const thumb = (id) => el("img", { class: "thumb", src: `thumbs/${id}.png` });

    function renderList() {
      if (S.tab === "grids") {
        const c = config();
        if (S.gridView === "all") {
          fill(ui.list, Grids.GRIDS.map((g) => card({ name: g.name, picture: thumb(g.id), on: !!c && c.grid === g.id, action: () => chooseGrid(g.id) })));
          return;
        }
        const saved = store.get("grids").filter((g) => Grids.byId[g.config.grid]);
        fill(ui.list, saved.length ? saved.map((g) => card({
          name: g.name, detail: Grids.byId[g.config.grid].name, picture: thumb(g.config.grid), action: () => useConfig(g.config),
          remove: () => { store.remove("grids", g.id); renderList(); say(`Deleted “${g.name}”.`); },
        })) : empty("No saved grids yet. Set up a grid, then use Save Custom Grid."));
        return;
      }
      const custom = S.formatView === "custom", all = custom ? store.get("formats") : F.FORMATS;
      const found = F.find(all, S.query, custom ? "all" : S.category);
      fill(ui.list, found.length ? found.map((f) => card({
        name: f.name, detail: `${f.w} × ${f.h} ${f.unit}`, picture: outline(f), on: S.size.id === f.id,
        action: () => { S.size = { w: f.w, h: f.h, unit: f.unit, name: f.name, id: f.id }; renderList(); renderSettings(); },
        remove: custom ? () => { store.remove("formats", f.id); renderList(); say(`Deleted “${f.name}”.`); } : null,
      })) : empty(all.length ? "No format matches." : "No saved artboards yet. Set a size, then use Save Custom Artboard."));
    }

    /* A small rectangle in the format's proportions. */
    function outline(f) {
      const k = Math.min(64 / f.w, 44 / f.h);
      return el("div", { class: "outline-box" }, el("div", { class: "outline", style: { width: Math.max(4, Math.round(f.w * k)) + "px", height: Math.max(4, Math.round(f.h * k)) + "px" } }));
    }

    function saveBox(title, placeholder, save) {
      const open = S.saveOpen, name = el("input", { type: "text", class: "search", placeholder });
      name.value = S.saveName;
      name.addEventListener("input", () => { S.saveName = name.value; });
      const go = () => {
        const text = name.value.trim();
        if (!text) { say("Type a name first.", true); return; }
        save(text);
        S.saveOpen = false;
        S.saveName = "";
        renderList(); renderSettings();
        say(`Saved “${text}” under Custom.`);
      };
      name.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      return el("div", { class: "fold" },
        button("fold-title", () => { S.saveOpen = !open; renderSettings(); }, null, icon(open ? "open" : "closed"), title),
        open && el("div", { class: "row fold-body" }, el("div", { class: "grow" }, name), button("btn", go, null, "Save")));
    }

    function renderSettings() {
      if (S.tab === "artboards") { renderArtboardSettings(); return; }
      const c = config(), parts = [];
      if (S.second) {
        const name = (slot) => (S.configs[slot] ? Grids.byId[S.configs[slot].grid].name : "Choose…");
        parts.push(el("div", { class: "slots" }, [1, 2].map((slot) => button("slot" + (S.slot === slot ? " on" : ""),
          () => { S.slot = slot; renderList(); renderSettings(); }, null,
          el("div", { class: "slot-color", style: { backgroundColor: (S.configs[slot] || { color: SLOT_COLOR[slot] }).color } }), el("div", { class: "slot-name" }, `${slot}  ${name(slot)}`)))));
      }
      if (!c) {
        parts.push(empty(S.slot === 2 ? "Pick the second grid from the list above." : S.target ? "Pick a grid from the list above." : "Open a document, or create one in the Artboards tab."));
        if (S.clipboard && S.target) parts.push(el("div", { class: "actions" }, button("btn small", () => useConfig(S.clipboard), null, "Paste grid")));
        if (S.second) parts.push(checkbox("Add second grid", true, () => setSecond(false)));
        fill(ui.settings, parts);
        return;
      }

      const grid = Grids.byId[c.grid], shown = S.grids[S.slot], hidden = shown && !shown.visible;
      parts.push(el("div", { class: "title-row" }, el("div", { class: "title" }, grid.name),
        button("icon-btn" + (hidden ? "" : " on"), toggleVisible, { title: hidden ? "Show grid" : "Hide grid" }, icon(hidden ? "hidden" : "eye"))));
      parts.push(el("div", { class: "actions" },
        button("btn small", () => { S.clipboard = copy(c); say("Grid copied. Select another artboard and paste."); renderSettings(); }, null, "Copy"),
        button("btn small" + (S.clipboard ? "" : " off"), () => { if (S.clipboard) useConfig(S.clipboard); }, null, "Paste"),
        button("btn small", () => useConfig({ grid: c.grid }), { title: "Back to the starting values" }, "Reset"),
        button("btn small", () => removeGrid(S.slot), null, "Remove")));

      const q = S.target && S.target.rect, drawn = shown && shown.data.rect;
      S.outdated = !!(drawn && q && (Math.abs(drawn.w - q.w) > 0.5 || Math.abs(drawn.h - q.h) > 0.5));
      if (S.outdated) {
        parts.push(el("div", { class: "notice" }, el("div", { class: "grow" }, "The size changed since this grid was drawn."), button("btn small", () => draw(S.slot, 0), null, "Update")));
      }

      const note = el("div", { class: "note" });
      const updateNote = () => { note.textContent = grid.note ? grid.note(c.params) : ""; };
      updateNote();
      const set = (key, value) => { c.params = Object.assign({}, c.params, { [key]: value }); updateNote(); changed(); };
      parts.push(el("div", { class: "fields" }, grid.fields.map((f) => fieldFor(f, c, set))));
      if (grid.note) parts.push(note);

      parts.push(checkbox(grid.dots ? "Create as filled dots" : "Create as strokes", c.strokes, (on) => { c.strokes = on; renderSettings(); draw(S.slot, 0); }));
      if (c.strokes) {
        parts.push(el("div", { class: "hint" }, "The layer is unlocked. Changes in this panel still replace it until you detach it."),
          el("div", { class: "actions" }, button("btn small", release, null, "Detach from panel")));
      }
      if (S.slot === 1 || S.second) parts.push(checkbox("Add second grid", S.second, setSecond));
      parts.push(lineBox(c));
      parts.push(saveBox("Save Custom Grid", "Name", (name) => {
        store.add("grids", { name, config: copy(c) });
      }));
      fill(ui.settings, parts);
    }

    function fieldFor(f, c, set) {
      const v = c.params[f.key], unit = ` (${S.unit})`;
      const length = (value, change) => stepper({ value: U.round(value, S.unit), min: f.min, step: U.STEP[S.unit], set: change });
      if (f.type === "int" || f.type === "num") return field(f.label, stepper({ value: v, min: f.min, max: f.max, step: f.step, whole: f.type === "int", set: (n) => {
        set(f.key, n);
        if (c.params.tiles) { c.params.tiles = B.normalize(c.params.tiles, c.params.columns, c.params.rows); redrawBento(); }
      } }));
      if (f.type === "len") return field(f.label + unit, length(v, (n) => set(f.key, n)));
      if (f.type === "select") return field(f.label, dropdown(f.options, v, (o) => set(f.key, o)), "wide");
      if (f.type === "list") {
        const input = el("input", { type: "text", class: "search" });
        input.value = v.join(", ");
        input.addEventListener("input", () => { const n = Grids.parseList(input.value); if (n) set(f.key, n); });
        input.addEventListener("change", () => { input.value = c.params[f.key].join(", "); });
        return field(f.label, input, "wide");
      }
      if (f.type === "bento") return bentoField(f, c, set);

      const link = button("link" + (v.linked ? " on" : ""), () => {
        const now = c.params[f.key], b = now.linked ? now.b : now.a;
        const redraw = now.b !== b;
        c.params = Object.assign({}, c.params, { [f.key]: { linked: !now.linked, a: now.a, b } });
        renderSettings();
        if (redraw) changed();
      }, { title: v.linked ? "Set the two values separately" : "Use one value for both" }, icon(v.linked ? "linked" : "unlinked"));
      if (v.linked) return field(f.label + unit, length(v.a, (n) => set(f.key, { linked: true, a: n, b: n })), "", link);
      const part = (key) => length(v[key], (n) => set(f.key, Object.assign({}, c.params[f.key], { [key]: n })));
      return el("div", { class: "pair" }, field(f.a + unit, part("a")), field(f.b + unit, part("b"), "", link));
    }

    let redrawBento = () => {};

    function bentoField(f, c, set) {
      const WIDTH = 216, board = el("div", { class: "bento" });
      let from = null, to = null;
      redrawBento = () => {
        const { columns, rows, tiles } = c.params, r = S.target.rect;
        const height = Math.round(Math.max(90, Math.min(260, (WIDTH * r.h) / r.w))), cw = WIDTH / columns, ch = height / rows;
        Object.assign(board.style, { width: WIDTH + "px", height: height + "px" });
        const tile = (t, cls) => el("div", { class: cls, style: { left: Math.round(t.c * cw) + 1 + "px", top: Math.round(t.r * ch) + 1 + "px", width: Math.round(t.cs * cw) - 3 + "px", height: Math.round(t.rs * ch) - 3 + "px" } });
        fill(board, tiles.map((t) => tile(t, "tile")), from ? [tile(B.block(from, to), "tile drag")] : []);
      };
      const cellAt = (e) => {
        const r = board.getBoundingClientRect(), { columns, rows } = c.params;
        const at = (v, size, n) => Math.max(0, Math.min(n - 1, Math.floor((v / size) * n)));
        return { c: at(e.clientX - r.left, r.width, columns), r: at(e.clientY - r.top, r.height, rows) };
      };
      const move = (e) => { to = cellAt(e); redrawBento(); };
      const end = () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", end);
        const { columns, rows, tiles } = c.params, a = from, b = to;
        from = null;
        set(f.key, a.c === b.c && a.r === b.r ? B.split(tiles, a) : B.merge(tiles, a, b, columns, rows));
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
      return el("div", { class: "field full" },
        el("div", { class: "label-row" }, el("div", { class: "label" }, f.label)), board,
        el("div", { class: "hint" }, "Drag across cells to join them. Click a tile to split it."),
        el("div", { class: "actions" },
          button("btn small", () => { set(f.key, B.shuffle(c.params.columns, c.params.rows)); redrawBento(); }, null, "Shuffle"),
          button("btn small", () => { set(f.key, B.normalize([], c.params.columns, c.params.rows)); redrawBento(); }, null, "Clear")));
    }

    function lineBox(c) {
      const open = S.lineOpen;
      const box = el("div", { class: "fold" }, button("fold-title", () => { S.lineOpen = !open; renderSettings(); }, null, icon(open ? "open" : "closed"), "Line and guides"));
      if (!open) return box;
      const setColor = (hex) => { c.color = hex; renderSettings(); draw(S.slot); };
      const hex = el("input", { type: "text", class: "hex" });
      hex.value = c.color;
      hex.addEventListener("change", () => {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim());
        if (m) setColor("#" + m[1].toLowerCase()); else hex.value = c.color;
      });
      const weight = stepper({ value: c.weight || autoWeight(S.target.rect), min: 0.25, max: 200, step: 1, set: (n) => { c.weight = n; draw(S.slot); } });
      let straight = null;
      try { straight = G.guidePositions(Grids.build(c.grid, S.target.rect, c.params, c.unit, S.target.ppi)); } catch (e) { /* shown when drawing */ }
      box.appendChild(el("div", { class: "fold-body" },
        el("div", { class: "swatches" }, COLORS.map((h) => button("swatch" + (h === c.color ? " on" : ""), () => setColor(h), { title: h }, el("div", { class: "swatch-in", style: { backgroundColor: h } }))), hex),
        el("div", { class: "fields" }, field("Weight (px)", weight)),
        straight || c.guides
          ? checkbox("Add Photoshop guides too", c.guides, (on) => { c.guides = on; renderSettings(); draw(S.slot, 0); })
          : el("div", { class: "hint" }, "Photoshop guides can only be straight horizontal or vertical lines, so this grid cannot use them.")));
      return box;
    }

    /* New documents measured in pixels or points start at 72 ppi, the rest at 300. */
    const mediumOf = (unit) => (unit === "px" || unit === "pt" ? "screen" : "print");

    function renderArtboardSettings() {
      const z = S.size, fresh = S.newDocument || !S.target, medium = mediumOf(z.unit);
      const size = (key) => stepper({ value: z[key], min: 0.01, max: 300000, step: U.STEP[z.unit], set: (n) => { z[key] = n; z.id = null; } });
      const units = dropdown(U.UNITS.map((u) => [u, u]), z.unit, (u) => {
        const ppi = fresh ? S.ppi[medium] : S.target.ppi;
        z.w = U.convert(z.w, z.unit, u, ppi); z.h = U.convert(z.h, z.unit, u, ppi); z.unit = u;
        renderSettings();
      });
      fill(ui.settings,
        el("div", { class: "heading" }, "Adjust size"),
        el("div", { class: "fields" },
          field("Width", size("w")),
          field("Height", size("h"), "", button("link on", () => { const w = z.w; z.w = z.h; z.h = w; renderSettings(); }, { title: "Swap width and height" }, icon("swap"))),
          field("Units", units),
          fresh && field("Resolution (ppi)", stepper({ value: S.ppi[medium], min: 1, max: 9999, step: 1, set: (n) => { S.ppi[medium] = n; store.set("ppi", S.ppi); } }))),
        checkbox("Create new document", fresh, (on) => {
          if (!S.target) { say("No document is open, so a new one will be created."); return; }
          S.newDocument = on; renderSettings();
        }),
        saveBox("Save Custom Artboard", "Name", (name) => store.add("formats", { name, w: z.w, h: z.h, unit: z.unit })),
        el("div", { class: "row create" },
          button("btn big grow", createArtboard, null, "Create Artboard"),
          button("icon-btn big", fitBackground, { title: "Fit the selected layer to the artboard, or add a background in the foreground colour" }, icon("fit"))));
    }

    function createArtboard() {
      const fresh = S.newDocument || !S.target, z = S.size, ppi = fresh ? S.ppi[mediumOf(z.unit)] : S.target.ppi;
      const size = { name: z.name || "Custom", ppi, w: Math.round(U.toPx(z.w, z.unit, ppi)), h: Math.round(U.toPx(z.h, z.unit, ppi)) };
      if (!z.id) size.name = `Custom ${z.w} × ${z.h} ${z.unit}`;
      if (!(size.w >= 1 && size.h >= 1 && size.w <= 300000 && size.h <= 300000)) { say("Photoshop allows 1 to 300,000 pixels per side.", true); return; }
      enqueue(async () => {
        await (fresh ? host.createDocument(size) : host.createArtboard(size));
        adopt(await host.getTarget(), {});
        say(fresh ? "Created a document. It is now the active grid target." : "Added an artboard. It is now the active grid target.");
      });
    }

    function fitBackground() {
      if (!needTarget()) return;
      const target = S.target;
      enqueue(async () => { say(await host.fitBackground(target) === "fitted" ? "Fitted the layer to the artboard." : "Added a background in the foreground colour."); });
    }

    /* Shows the self-test report in place of the settings. */
    function selfTest() {
      return enqueue(async () => {
        say("Self-test running…");
        const report = await LG.selfTest(host, (text) => say(text));
        const box = el("textarea", { class: "report" });
        box.value = report.text;
        fill(ui.settings, el("div", { class: "heading" }, report.failed ? `Self-test: ${report.failed} failed` : "Self-test passed"), box,
          el("div", { class: "actions" }, button("btn small", renderSettings, null, "Close")));
        say(report.failed ? "Select the report text and copy it." : "All checks passed.", report.failed > 0);
      });
    }

    render();
    host.onChange(refreshSoon);
    refresh();
    /* Some changes, such as resizing an artboard by hand, send no event worth listening for. */
    setInterval(refresh, 1500);

    return { refresh, toggleAll, selfTest, state: S, idle: () => !waiting && !timer };
  }

  LG.createPanel = createPanel;
})(typeof window !== "undefined" ? window : globalThis);
