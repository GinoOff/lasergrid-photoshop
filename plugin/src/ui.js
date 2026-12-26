/*
 * Building blocks for the panel, made for Photoshop's own interface engine.
 *
 * Clicks are handled in one place. Listeners set on elements that no script variable points to
 * stop working in Photoshop, and the engine may name the wrong element near scrolling areas. So
 * one listener on the panel looks up what was pressed, and every live control is kept in a list.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const key of Object.keys(props || {})) {
      const v = props[key];
      if (v === null || v === undefined || v === false) continue;
      if (key === "class") node.className = v;
      else if (key === "style") Object.assign(node.style, v);
      else node.setAttribute(key, v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
    return node;
  }

  const icon = (name) => el("img", { class: "icon", src: `icons/${name}.png` });

  /*
   * createControls(panel, report) keeps the live controls. Controls made inside build(area, fn)
   * belong to that area and replace the ones it had before.
   */
  function createControls(panel, report) {
    const areas = new Map();
    let current = null, count = 0;

    function build(area, fn) {
      const outer = current;
      current = new Map();
      areas.set(area, current);
      try { return fn(); } finally { current = outer; }
    }

    function keep(node, run) {
      const id = String(++count);
      node.setAttribute("data-control", id);
      current.set(id, { node, run });
      return node;
    }

    const button = (cls, run, ...children) => keep(el("div", { class: cls }, ...children), run);

    /* ---------- finding what was pressed ---------- */

    const inside = (node, e) => {
      const r = node.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
    };

    function find(e) {
      /* Clicks sent by a script carry no position; what they were sent to is right by definition. */
      const placed = e.clientX || e.clientY;
      for (let n = e.target; n && n !== panel; n = n.parentNode) {
        const id = n.getAttribute && n.getAttribute("data-control");
        if (!id) continue;
        for (const [area, controls] of areas) {
          const c = controls.get(id);
          if (c && c.run && (!placed || (inside(area, e) && inside(c.node, e)))) return c;
        }
        break;
      }
      if (!placed) return null;
      let best = null, size = Infinity;
      for (const [area, controls] of areas) {
        if (!area.parentNode || !inside(area, e)) continue;
        for (const c of controls.values()) {
          if (!c.run || !c.node.parentNode || !inside(c.node, e)) continue;
          const r = c.node.getBoundingClientRect(), s = r.width * r.height;
          if (s < size) { best = c; size = s; }
        }
      }
      return best;
    }

    /* The work starts once Photoshop is done with the event, so nothing is changed under it. */
    function fire(c, e) {
      const shiftKey = !!e.shiftKey;
      setTimeout(() => {
        try { c.run({ shiftKey }); } catch (error) { report(error); }
      }, 0);
    }

    /* A press counts on "click", or shortly after the button is released if no click arrives. */
    let down = null, press = 0, handled = 0;
    panel.addEventListener("mousedown", (e) => { down = find(e); });
    panel.addEventListener("mouseup", (e) => {
      const c = find(e), mine = ++press;
      if (!c || c !== down) { handled = mine; return; }
      setTimeout(() => { if (handled < mine) { handled = mine; fire(c, e); } }, 60);
    });
    panel.addEventListener("click", (e) => {
      const real = e.clientX || e.clientY;
      if (real && handled >= press) return;
      handled = press;
      const c = find(e);
      if (c) fire(c, e);
    });

    /* ---------- controls ---------- */

    const checkbox = (label, on, action) => button("check" + (on ? " on" : ""), () => action(!on), el("div", { class: "box" }, el("div", { class: "dot" })), el("div", { class: "check-label" }, label));

    /* One value out of a few, changed with the arrows or by pressing the name. */
    function choice(options, value, set) {
      let at = Math.max(0, options.findIndex((o) => o[0] === value));
      const name = el("div", { class: "choice-name" }, options[at][1]);
      const step = (by) => () => {
        at = (at + by + options.length) % options.length;
        name.textContent = options[at][1];
        set(options[at][0]);
      };
      return el("div", { class: "choice" }, button("choice-arrow", step(-1), icon("back")), keep(name, step(1)), button("choice-arrow", step(1), icon("closed")));
    }

    function parseNumber(text) {
      const t = String(text).trim().replace(",", ".");
      return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : NaN;
    }

    /* Italian decimals: 1,5 rather than 1.5. */
    const show = (v) => String(v).replace(".", ",");

    function textField(value, opts) {
      const input = keep(el("input", { type: "text", class: opts.cls || "text", placeholder: opts.placeholder }), null);
      input.value = value;
      if (opts.typing) input.addEventListener("input", () => opts.typing(input.value));
      if (opts.done) input.addEventListener("change", () => opts.done(input));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && opts.enter) setTimeout(() => opts.enter(input), 0);
        if (opts.arrow && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); opts.arrow(e.key === "ArrowUp" ? 1 : -1, e); }
      });
      return input;
    }

    /*
     * Number field with arrows. set(value) is called while typing, only with values in range.
     * Arrow keys work too; Shift steps by ten.
     */
    function stepper(opts) {
      const { min, max, step, whole } = opts;
      const fit = (v) => {
        const c = Math.min(max === undefined ? 1e6 : max, Math.max(min === undefined ? -1e6 : min, v));
        return whole ? Math.round(c) : Math.round(c * 1e4) / 1e4;
      };
      let value = opts.value;
      const put = (v) => { if (v !== value) { value = v; opts.set(v); } };
      const nudge = (sign, e) => {
        const typed = parseNumber(input.value);
        put(fit((isNaN(typed) ? value : typed) + sign * step * (e && e.shiftKey ? 10 : 1)));
        input.value = show(value);
      };
      const input = textField(show(value), {
        cls: "num", arrow: nudge,
        typing: (t) => { const v = parseNumber(t); if (!isNaN(v) && fit(v) === v) put(v); },
        done: () => { const v = parseNumber(input.value); if (!isNaN(v)) put(fit(v)); if (input.value !== show(value)) input.value = show(value); },
      });
      return el("div", { class: "stepper" }, input, el("div", { class: "arrows" },
        button("arrow", (e) => nudge(1, e), icon("up")), button("arrow", (e) => nudge(-1, e), icon("down"))));
    }

    return { build, keep, button, checkbox, choice, textField, stepper };
  }

  /*
   * Lays items out in rows of n. Photoshop collapses wrapped flex lines inside a scrolling area,
   * so rows are always explicit and nothing relies on wrapping.
   */
  function rows(items, n, cls) {
    const out = [];
    for (let i = 0; i < items.length; i += n) {
      const line = items.slice(i, i + n);
      while (line.length < n) line.push(el("div", { class: "blank" }));
      out.push(el("div", { class: cls }, line));
    }
    return out;
  }

  const field = (label, control, wide, extra) => el("div", { class: "field" + (wide ? " wide" : "") }, el("div", { class: "label-row" }, el("div", { class: "label" }, label), extra), control);

  /* Fields three to a row; wide ones two to a row. */
  function fieldRows(fields) {
    const out = [];
    let line = [], wide = false;
    const flush = () => { if (line.length) out.push(...rows(line, wide ? 2 : 3, "field-row")); line = []; };
    for (const f of fields.flat().filter(Boolean)) {
      const w = f.className.indexOf("wide") >= 0;
      if (w !== wide) { flush(); wide = w; }
      line.push(f);
    }
    flush();
    return out;
  }

  /* Replaces what a node holds, keeping its scroll position. */
  function fill(node, ...children) {
    const top = node.scrollTop;
    while (node.firstChild) node.removeChild(node.firstChild);
    children.flat().forEach((c) => { if (c) node.appendChild(c); });
    if (top) node.scrollTop = top;
  }

  LG.ui = { el, icon, createControls, rows, field, fieldRows, fill };
})(typeof window !== "undefined" ? window : globalThis);
