/*
 * A stand-in for the parts of Photoshop the plugin uses, for tests and for running the panel
 * in a browser. It follows Adobe's documentation and recorded commands, so it catches mistakes
 * in the plugin's own logic. It does not prove that the real Photoshop behaves the same way.
 *
 * Options:
 *   emptyMask   shape layers made from the work path come out empty (a known Photoshop bug)
 *   stickyOrigin  the ruler origin cannot be changed by a script
 *   plainGuides   the command that makes coloured guides is refused
 *   roundGuides   guides land on whole pixels
 *   noMetadata    the document's metadata cannot be written
 */
(function (root) {
  const V = (v) => (v && typeof v === "object" ? v._value : v);
  const clone = (v) => JSON.parse(JSON.stringify(v));

  function createMock(options) {
    const opt = options || {};
    const constants = {
      Direction: { VERTICAL: "vertical", HORIZONTAL: "horizontal" },
      ElementPlacement: { PLACEBEFORE: "placeBefore", PLACEAFTER: "placeAfter", PLACEINSIDE: "placeInside" },
      PathKind: { WORKPATH: "workPathIndex" },
      LayerKind: { GROUP: "group", TEXT: "text", ARTBOARD: "artboard", SOLIDFILL: "solidColor", NORMAL: "pixel" },
      AnchorPosition: { TOPLEFT: "top-left" },
      NewDocumentMode: { RGB: "RGBColorMode" }, DocumentFill: { WHITE: "white" },
    };
    let nextId = 1, modalDepth = 0, activeDoc = null;
    const docs = [], listeners = [], log = [], histories = [];
    const mustBeModal = (what) => { if (!modalDepth) throw new Error(`${what} is not allowed outside executeAsModal`); };
    const emit = (name) => { setTimeout(() => listeners.forEach((l) => l(name, {})), 0); };

    class Layer {
      constructor(doc, props) {
        this._ = Object.assign({ name: "Layer", visible: true, locked: false, layers: null, artboard: null, mask: null, fill: null, stroke: null, kind: "pixel", box: null, background: false }, props);
        this.id = nextId++; this.doc = doc; this.parent = null;
      }
      get name() { return this._.name; }
      set name(v) { mustBeModal("Renaming a layer"); this._.name = v; }
      get visible() { return this._.visible; }
      set visible(v) { mustBeModal("Changing visibility"); this._.visible = v; }
      get allLocked() { return this._.locked; }
      set allLocked(v) { mustBeModal("Locking a layer"); this._.locked = v; }
      get positionLocked() { return false; }
      get kind() { return this._.kind; }
      get isBackgroundLayer() { return this._.background; }
      get layers() { return this._.layers; }
      get boundsNoEffects() {
        const _ = this._;
        if (!_.mask) return _.box ? Object.assign({}, _.box) : { left: 0, top: 0, right: 0, bottom: 0 };
        if (!_.mask.length) return { left: 0, top: 0, right: 0, bottom: 0 };
        const xs = [], ys = [];
        _.mask.forEach((s) => s.points.forEach((p) => { xs.push(p.x); ys.push(p.y); }));
        const h = _.stroke && _.stroke.on ? _.stroke.width / 2 : 0;
        return { left: Math.floor(Math.min(...xs) - h), top: Math.floor(Math.min(...ys) - h), right: Math.ceil(Math.max(...xs) + h), bottom: Math.ceil(Math.max(...ys) + h) };
      }
      siblings() { return this.parent ? this.parent._.layers : this.doc._layers; }
      detach() { const s = this.siblings(), i = s.indexOf(this); if (i >= 0) s.splice(i, 1); }
      delete() {
        mustBeModal("Deleting a layer");
        if (this._.locked) throw new Error("The layer is locked.");
        this.detach();
        this.doc._active = this.doc._active.filter((l) => l !== this);
      }
      move(other, placement) {
        mustBeModal("Moving a layer");
        if (this._.locked) throw new Error("The layer is locked.");
        this.detach();
        if (placement === "placeInside") { this.parent = other; other._.layers.unshift(this); return; }
        const s = other.siblings(), i = s.indexOf(other);
        this.parent = other.parent;
        s.splice(placement === "placeBefore" ? i : i + 1, 0, this);
      }
      eachPoint(fn) {
        if (this._.mask) this._.mask.forEach((s) => s.points.forEach((p) => { for (const q of [p, p.in, p.out]) if (q) fn(q); }));
        else { const b = this._.box, a = { x: b.left, y: b.top }, c = { x: b.right, y: b.bottom }; fn(a); fn(c); this._.box = { left: a.x, top: a.y, right: c.x, bottom: c.y }; }
      }
      async translate(dx, dy) { mustBeModal("Moving a layer"); this.eachPoint((p) => { p.x += dx; p.y += dy; }); }
      async scale(w, h) {
        mustBeModal("Scaling a layer");
        const b = this.boundsNoEffects;
        this.eachPoint((p) => { p.x = b.left + ((p.x - b.left) * w) / 100; p.y = b.top + ((p.y - b.top) * h) / 100; });
      }
    }

    class Doc {
      constructor(o) {
        this.id = nextId++; this.name = o.name; this.width = o.width; this.height = o.height; this.resolution = o.resolution;
        this._xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmp:CreatorTool="Mock"/></rdf:RDF></x:xmpmeta>';
        this._layers = []; this._active = []; this._work = null; this._pathSelected = false; this._origin = { x: 0, y: 0 }; this._guides = [];
        this.guides = {
          add: (direction, coordinate) => { mustBeModal("Adding a guide"); this.addGuide(direction, coordinate, null); },
          [Symbol.iterator]: () => this._guides.map((g) => ({
            direction: g.direction,
            get coordinate() { return g.at - (g.direction === "vertical" ? activeDoc._origin.x : activeDoc._origin.y); },
            delete: () => { mustBeModal("Deleting a guide"); this._guides.splice(this._guides.indexOf(g), 1); },
          }))[Symbol.iterator](),
        };
      }
      addGuide(direction, coordinate, color) {
        const at = coordinate + (direction === "vertical" ? this._origin.x : this._origin.y);
        if (!isFinite(at)) throw new Error("Bad guide position");
        this._guides.push({ direction, at: opt.roundGuides ? Math.round(at) : at, color });
      }
      get layers() { return this._layers; }
      get pathItems() { return this._work ? [{ kind: "workPathIndex", name: "Tracciato di lavoro" }] : []; }
      get artboards() { return this._layers.filter((l) => l._.artboard); }
      get activeLayers() { return this._active.slice(); }
      all(list) { return (list || this._layers).reduce((o, l) => o.concat([l], l._.layers ? this.all(l._.layers) : []), []); }
      find(id) { const l = this.all().find((x) => x.id === id); if (!l) throw new Error("No such layer: " + id); return l; }
      async closeWithoutSaving() { mustBeModal("Closing a document"); docs.splice(docs.indexOf(this), 1); activeDoc = docs[docs.length - 1] || null; emit("close"); }
      snapshot() {
        const save = (l) => ({ layer: l, parent: l.parent, _: Object.assign({}, l._, { mask: l._.mask && clone(l._.mask), layers: l._.layers && l._.layers.map(save) }) });
        return { layers: this._layers.map(save), active: this._active.slice(), work: this._work && clone(this._work), guides: clone(this._guides), origin: Object.assign({}, this._origin) };
      }
      restore(s) {
        const load = (x) => { x.layer.parent = x.parent; x.layer._ = Object.assign({}, x._, { layers: x._.layers && x._.layers.map(load) }); return x.layer; };
        this._layers = s.layers.map(load); this._active = s.active; this._work = s.work; this._guides = s.guides; this._origin = s.origin;
      }
    }

    const app = {
      version: "mock", foregroundColor: { rgb: { red: 24, green: 45, blue: 122 } }, documents: docs,
      get activeDocument() { return activeDoc; },
      async createDocument(o) { mustBeModal("Creating a document"); return newDocument(o); },
    };

    function newDocument(o) {
      const d = new Doc(o);
      if (!o.artboard) d._layers.push(new Layer(d, { name: "Background", background: true, locked: true, box: { left: 0, top: 0, right: o.width, bottom: o.height }, fill: "#ffffff" }));
      docs.push(d); activeDoc = d;
      if (o.artboard) newArtboard(d, { left: 0, top: 0, right: o.width, bottom: o.height }); else d._active = [d._layers[0]];
      emit("make");
      return d;
    }

    function newArtboard(d, r) {
      const l = new Layer(d, { name: "Artboard 1", kind: "artboard", layers: [], artboard: r });
      d._layers.unshift(l); d._active = [l];
      return l;
    }

    /* ---------- descriptors ---------- */

    const hex = (c) => "#" + [c.red, c.grain, c.blue].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

    function readPath(d, o) {
      if (o._obj !== "pathClass" || !Array.isArray(o.pathComponents)) throw new Error("Bad path description");
      const at = (p) => {
        const x = V(p.horizontal), y = V(p.vertical);
        if (!isFinite(x) || !isFinite(y)) throw new Error("Bad point");
        return { x: x + d._origin.x, y: y + d._origin.y };
      };
      const out = [];
      for (const c of o.pathComponents) for (const s of c.subpathListKey) {
        out.push({ closed: !!s.closedSubpath, op: V(c.shapeOperation), points: s.points.map((p) => {
          const q = at(p.anchor);
          if (p.backward) q.in = at(p.backward);
          if (p.forward) q.out = at(p.forward);
          if (p.smooth) q.smooth = true;
          return q;
        }) });
      }
      return out;
    }

    function writePath(d, subs) {
      const at = (p) => ({ _obj: "paint", horizontal: { _unit: "pixelsUnit", _value: p.x - d._origin.x }, vertical: { _unit: "pixelsUnit", _value: p.y - d._origin.y } });
      return { _obj: "pathContents", pathComponents: subs.map((s) => ({
        _obj: "pathComponent", shapeOperation: { _enum: "shapeOperation", _value: s.op },
        subpathListKey: [{ _obj: "subpathsList", closedSubpath: s.closed, points: s.points.map((p) => Object.assign({ _obj: "pathPoint", anchor: at(p), smooth: !!p.smooth }, p.in && { backward: at(p.in) }, p.out && { forward: at(p.out) })) }],
      })) };
    }

    function readStroke(s) {
      if (!s) return null;
      if (!s.strokeStyleContent || !s.strokeStyleLineWidth) throw new Error("Bad stroke style");
      return { on: s.strokeEnabled, fill: s.fillEnabled, width: V(s.strokeStyleLineWidth), color: hex(s.strokeStyleContent.color) };
    }

    const isMask = (t) => t && t._ref === "path" && t._value === "vectorMask";

    function run(c) {
      const t = c._target || [], first = t[0] || {}, byId = (ref) => t.find((x) => x._ref === ref && x._id !== undefined);
      if (c._obj === "make" && c.new && c.new._obj === "document") {
        mustBeModal("make");
        const n = c.new, ppi = V(n.resolution);
        const size = (v) => (v._unit === "distanceUnit" ? (v._value / 72) * ppi : v._value);
        newDocument({ name: n.name, width: Math.round(size(n.width)), height: Math.round(size(n.height)), resolution: ppi, artboard: n.artboard && !opt.noArtboardDocuments });
        return {};
      }
      const docRef = byId("document"), d = docRef ? docs.find((x) => x.id === docRef._id) : activeDoc;
      if (!d) throw new Error("There is no open document.");
      const layerRef = byId("layer"), layer = layerRef ? d.find(layerRef._id) : d._active[0];

      if (c._obj === "get") {
        if (first._property === "artboard") {
          const r = layer._.artboard;
          return { artboard: { _obj: "artboard", artboardRect: Object.assign({ _obj: "classFloatRect" }, r) } };
        }
        if (first._property === "XMPMetadataAsUTF8") return { XMPMetadataAsUTF8: d._xmp };
        if (first._property === "rulerOriginH") return { rulerOriginH: d._origin.x * 65536 };
        if (first._property === "rulerOriginV") return { rulerOriginV: d._origin.y * 65536 };
        if (first._property === "workPath") { if (!d._work) throw new Error("The path is not available."); return { pathContents: writePath(d, d._work) }; }
        if (isMask(first)) { if (!layer._.mask) throw new Error("No vector mask."); return { pathContents: writePath(d, layer._.mask) }; }
        throw new Error("Mock cannot get " + JSON.stringify(first));
      }

      mustBeModal(c._obj);
      if (c._obj === "set") {
        if (first._property === "workPath") { d._work = c.to._obj === "pathContents" ? readPath(d, { _obj: "pathClass", pathComponents: c.to.pathComponents }) : readPath(d, c.to); return {}; }
        if (first._property === "XMPMetadataAsUTF8") {
          if (opt.noMetadata) throw new Error("The command is not available");
          if (!t.some((x) => x._ref === "document")) throw new Error("Metadata belongs to the document here");
          d._xmp = c.to.XMPMetadataAsUTF8;
          return {};
        }
        if (/^rulerOrigin/.test(first._property)) { if (!opt.stickyOrigin) d._origin[first._property === "rulerOriginH" ? "x" : "y"] = c.to / 65536; return {}; }
        if (first._ref === "contentLayer") { layer._.stroke = readStroke(c.to.strokeStyle); return {}; }
      }
      if (c._obj === "select") {
        if (first._property === "workPath") { if (!d._work) throw new Error("No work path"); d._pathSelected = true; return {}; }
        if (layerRef) {
          d._active = c.selectionModifier ? d._active.concat([layer]) : [layer];
          if (opt.artboardOrigin) { let b = layer; while (b && !b._.artboard) b = b.parent; if (b) d._origin = { x: b._.artboard.left, y: b._.artboard.top }; }
          return {};
        }
      }
      if (c._obj === "delete") {
        if (first._property === "workPath") { if (!d._work) throw new Error("No work path"); d._work = null; d._pathSelected = false; return {}; }
        if (isMask(first)) { if (!layer._.mask) throw new Error("No mask"); layer._.mask = null; layer._.stroke = null; return {}; }
      }
      if (c._obj === "make") {
        if (first._ref === "artboardSection") {
          const q = c.artboardRect, o = d._origin, r = { left: q.left + o.x, top: q.top + o.y, right: q.right + o.x, bottom: q.bottom + o.y };
          newArtboard(d, r);
          d.width = Math.max(d.width, r.right); d.height = Math.max(d.height, r.bottom);
          return {};
        }
        if (first._ref === "guide") {
          if (opt.plainGuides) throw new Error("The command is not available");
          const n = c.new;
          if (c.guideTarget._value !== "guideTargetCanvas" || !/^(vertical|horizontal)$/.test(V(n.orientation))) throw new Error("Bad guide");
          d.addGuide(V(n.orientation), V(n.position), hex({ red: n.$GdCR, grain: n.$GdCG, blue: n.$GdCB }));
          return {};
        }
        if (first._ref === "path" && isMask(c.at)) { layer._.mask = clone(d._work); return {}; }
        if (first._ref === "contentLayer") {
          const u = c.using, s = u.shape;
          let mask;
          if (s._obj === "rectangle") {
            const k = (v) => V(v), o = d._origin;
            const [l, tp, r, b] = [k(s.left) + o.x, k(s.top) + o.y, k(s.right) + o.x, k(s.bottom) + o.y];
            mask = [{ closed: true, op: "add", points: [{ x: l, y: tp }, { x: r, y: tp }, { x: r, y: b }, { x: l, y: b }] }];
          } else {
            if (!d._work || !d._pathSelected) throw new Error("No path is selected");
            mask = opt.emptyMask ? [] : clone(d._work);
          }
          const made = new Layer(d, { name: "Shape 1", kind: "solidColor", fill: hex(u.type.color), mask, stroke: readStroke(u.strokeStyle) });
          const over = d._active[0];
          if (over && over._.artboard) { made.parent = over; over._.layers.unshift(made); }
          else if (over) { made.parent = over.parent; const list = over.siblings(); list.splice(list.indexOf(over), 0, made); }
          else d._layers.unshift(made);
          d._active = [made];
          return {};
        }
      }
      throw new Error("Mock does not know " + JSON.stringify(c).slice(0, 200));
    }

    const action = {
      async batchPlay(commands) {
        const out = [];
        for (const c of clone(commands)) {
          log.push(c);
          if (opt.fail && opt.fail(c)) { out.push({ _obj: "error", message: "Made to fail", result: -1 }); break; }
          try { out.push(run(c)); } catch (e) { out.push({ _obj: "error", message: e.message, result: -25920 }); break; }
          if (c._obj !== "get") emit(c._obj);
        }
        return out;
      },
      addNotificationListener(events, fn) { listeners.push(fn); },
    };

    const core = {
      async executeAsModal(fn, o) {
        if (opt.busy) { const e = new Error("host is in a modal state"); e.number = 9; throw e; }
        if (!o || !o.commandName) throw new Error("commandName is missing");
        if (modalDepth) throw new Error("Nested modal scopes are not expected");
        modalDepth++;
        const open = [];
        try {
          await fn({ hostControl: {
            async suspendHistory({ documentID, name }) { const d = docs.find((x) => x.id === documentID); const h = { d, name, before: d.snapshot() }; open.push(h); return h; },
            async resumeHistory(h, commit) { open.splice(open.indexOf(h), 1); if (commit) histories.push(h); else h.d.restore(h.before); },
          } });
          if (open.length) throw new Error("History was left suspended");
        } finally { modalDepth--; }
      },
    };

    const imaging = {
      async getPixels({ documentID, layerID }) {
        const l = docs.find((x) => x.id === documentID).find(layerID), n = l._.mask && l._.mask.length ? 10 : 0;
        const data = new Uint8Array(400);
        for (let i = 0; i < n; i++) data[i * 4 + 3] = 255;
        return { imageData: { components: 4, async getData() { return data; }, dispose() {} } };
      },
    };

    const photoshop = { app, core, action, constants, imaging };
    const setup = (fn) => { modalDepth++; try { return fn(); } finally { modalDepth--; } };
    return {
      photoshop, log, histories, setup, opt,
      newDocument: (o) => newDocument(Object.assign({ name: "Untitled-1", resolution: 72 }, o)),
      undo() { const h = histories.pop(); if (h) { h.d.restore(h.before); emit("undoEvent"); } return h && h.name; },
      select(layer) { layer.doc._active = layer ? [layer] : []; emit("select"); },
      addLayer(doc, parent, props) { const l = new Layer(doc, props); l.parent = parent; (parent ? parent._.layers : doc._layers).unshift(l); return l; },
      emit,
    };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = createMock; else root.createMockPhotoshop = createMock;
})(typeof window !== "undefined" ? window : globalThis);
