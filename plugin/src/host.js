/*
 * Everything that talks to Photoshop.
 *
 * Each grid is one vector shape layer. Its settings are stored in the layer's own XMP, so
 * they travel with the PSD and with duplicated artboards. Photoshop has no public API for
 * shape layers, so they are made with batchPlay.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const PREFIX = "LaserGrid";
  const XMP_NS = "http://ns.lasergrid.app/1.0/";
  const VECTOR_MASK = { _ref: "path", _enum: "path", _value: "vectorMask" };
  const WORK_PATH = { _ref: "path", _property: "workPath" };
  const ACTIVE_LAYER = { _ref: "layer", _enum: "ordinal", _value: "targetEnum" };

  /* ---------- descriptors ---------- */

  const px = (v) => ({ _unit: "pixelsUnit", _value: v });

  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    /* "grain" is Photoshop's own name for the green channel. */
    return { _obj: "RGBColor", red: (n >> 16) & 255, grain: (n >> 8) & 255, blue: n & 255 };
  }

  const point = (p) => ({ _obj: "paint", horizontal: px(p.x), vertical: px(p.y) });

  /*
   * Paths combine with "exclude overlapping shapes": with "combine" Photoshop would outline
   * only the outer edge of nested shapes such as concentric circles. Open and closed paths
   * are not mixed in one layer; if any path is open, closed ones are drawn as open loops.
   * The first path must be a plain "combine", which starts from an empty area.
   */
  function pathClass(paths) {
    const open = paths.some((p) => !p.closed);
    return {
      _obj: "pathClass",
      pathComponents: paths.map((p, i) => {
        const first = p.pts[0], loop = open && p.closed;
        const pts = loop ? p.pts.concat([{ x: first.x, y: first.y, in: first.in }]) : p.pts;
        return {
          _obj: "pathComponent",
          shapeOperation: { _enum: "shapeOperation", _value: i ? "xor" : "add" },
          subpathListKey: [{
            _obj: "subpathsList",
            closedSubpath: !open,
            points: pts.map((q) => {
              const d = { _obj: "pathPoint", anchor: point(q), smooth: !!q.smooth };
              if (q.out) d.forward = point(q.out);
              if (q.in) d.backward = point(q.in);
              return d;
            }),
          }],
        };
      }),
    };
  }

  function strokeStyle(style, ppi) {
    return {
      _obj: "strokeStyle",
      strokeStyleVersion: 2,
      strokeEnabled: !style.filled,
      fillEnabled: !!style.filled,
      strokeStyleLineWidth: px(style.weight),
      strokeStyleLineDashOffset: { _unit: "pointsUnit", _value: 0 },
      strokeStyleMiterLimit: 100,
      strokeStyleLineCapType: { _enum: "strokeStyleLineCapType", _value: "strokeStyleSquareCap" },
      strokeStyleLineJoinType: { _enum: "strokeStyleLineJoinType", _value: "strokeStyleMiterJoin" },
      strokeStyleLineAlignment: { _enum: "strokeStyleLineAlignment", _value: "strokeStyleAlignCenter" },
      strokeStyleScaleLock: false,
      strokeStyleStrokeAdjust: false,
      strokeStyleLineDashSet: [],
      strokeStyleBlendMode: { _enum: "blendMode", _value: "normal" },
      strokeStyleOpacity: { _unit: "percentUnit", _value: 100 },
      strokeStyleContent: { _obj: "solidColorLayer", color: rgb(style.color) },
      strokeStyleResolution: ppi,
    };
  }

  const shift = (paths, dx, dy) => {
    const move = (p) => p && { x: p.x + dx, y: p.y + dy };
    return paths.map((path) => ({
      closed: path.closed,
      pts: path.pts.map((p) => Object.assign(move(p), { in: move(p.in), out: move(p.out), smooth: p.smooth })),
    }));
  };

  /* The box around the paths. Curves are measured by their Bézier points at quarter steps. */
  function boxOf(paths) {
    const b = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const add = (x, y) => {
      b.left = Math.min(b.left, x); b.right = Math.max(b.right, x);
      b.top = Math.min(b.top, y); b.bottom = Math.max(b.bottom, y);
    };
    for (const { closed, pts } of paths) {
      pts.forEach((p, i) => {
        add(p.x, p.y);
        const q = pts[i + 1] || (closed ? pts[0] : null);
        if (!q || !(p.out || q.in)) return;
        const c1 = p.out || p, c2 = q.in || q;
        for (const t of [0.25, 0.5, 0.75]) {
          const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          add(k[0] * p.x + k[1] * c1.x + k[2] * c2.x + k[3] * q.x, k[0] * p.y + k[1] * c1.y + k[2] * c2.y + k[3] * q.y);
        }
      });
    }
    return b;
  }

  /* ---------- settings in layer XMP ---------- */

  function toXmp(data) {
    const json = JSON.stringify(data).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      `<rdf:Description rdf:about="" xmlns:lasergrid="${XMP_NS}"><lasergrid:grid>${json}</lasergrid:grid>` +
      "</rdf:Description></rdf:RDF></x:xmpmeta>";
  }

  function fromXmp(xmp) {
    const text = String(xmp || "");
    /* Photoshop may write a simple property back as an attribute instead of an element. */
    const m = /<lasergrid:grid>([\s\S]*?)<\/lasergrid:grid>/.exec(text) || /lasergrid:grid="([^"]*)"/.exec(text) || /lasergrid:grid='([^']*)'/.exec(text);
    if (!m) return null;
    const json = m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
    try { return JSON.parse(json); } catch (e) { return null; }
  }

  /* ---------- host ---------- */

  function createHost(ps) {
    const { app, core, action, constants } = ps;
    const list = (collection) => (collection ? Array.from(collection) : []);

    /* A command in a few words, for the trace: "make contentLayer". */
    function label(c) {
      const t = (c._target || [])[0] || {};
      return [c._obj, t._property || t._value || t._ref || (c.new && c.new._obj)].filter(Boolean).join(" ");
    }

    let working = false;

    /*
     * Commands go to Photoshop one at a time, so the trace names the exact one that was running.
     * batchPlay reports most failures as a result object instead of throwing.
     */
    async function play(...commands) {
      const results = [];
      for (const c of commands) {
        if (working) LG.trace.step(label(c));
        const [r] = await action.batchPlay([Object.assign({}, c, { _options: { dialogOptions: "dontDisplay" } })], {});
        if (r && r._obj === "error") throw new Error(r.message || "Photoshop refused the command.");
        results.push(r || {});
      }
      return results;
    }

    async function attempt(...commands) {
      try { return await play(...commands); } catch (e) { return null; }
    }

    /* Runs fn as one undo step. Photoshop rolls the document back if it fails. */
    async function modal(name, docId, fn) {
      let result;
      try {
        LG.trace.step(name);
        await core.executeAsModal(async (context) => {
          working = true;
          LG.trace.step("modal scope open");
          const history = docId ? await context.hostControl.suspendHistory({ documentID: docId, name }) : null;
          try {
            result = await fn();
          } catch (e) {
            if (history) await context.hostControl.resumeHistory(history, false);
            throw e;
          }
          if (history) await context.hostControl.resumeHistory(history, true);
        }, { commandName: name });
      } catch (e) {
        if (e && e.number === 9) throw new Error("Photoshop is busy. Finish the current command and try again.");
        throw e instanceof Error ? e : new Error((e && e.message) || String(e));
      } finally {
        working = false;
      }
      LG.trace.step("modal scope closed");
      return result;
    }

    const activeDocument = () => (app.documents.length ? app.activeDocument : null);

    function targetDocument(target) {
      const doc = activeDocument();
      if (!doc || doc.id !== target.docId) throw new Error("The document changed. Try again.");
      return doc;
    }

    async function artboardRect(docId, layerId) {
      const [r] = await play({ _obj: "get", _target: [{ _property: "artboard" }, { _ref: "layer", _id: layerId }, { _ref: "document", _id: docId }] });
      const q = r.artboard.artboardRect, n = (v) => (typeof v === "object" ? v._value : v);
      return { x: n(q.left), y: n(q.top), w: n(q.right) - n(q.left), h: n(q.bottom) - n(q.top) };
    }

    /* The artboard that holds the layer, itself included. */
    function artboardOf(doc, layer) {
      const boards = list(doc.artboards);
      for (let l = layer; l; l = l.parent) {
        const board = boards.find((b) => b.id === l.id);
        if (board) return board;
      }
      return null;
    }

    let lastBoard = {};

    /*
     * Where grids go: the artboard being worked on, or the canvas when there are no artboards.
     * With nothing selected on an artboard, the last one used stays the target.
     */
    async function getTarget() {
      const doc = activeDocument();
      if (!doc) return null;
      const boards = list(doc.artboards);
      const base = { docId: doc.id, docName: doc.name, ppi: doc.resolution };
      if (!boards.length) return Object.assign(base, { kind: "canvas", layerId: null, name: doc.name, rect: { x: 0, y: 0, w: doc.width, h: doc.height } });
      const active = list(doc.activeLayers)[0];
      const board = (active && artboardOf(doc, active)) || boards.find((b) => b.id === lastBoard[doc.id]) || boards[0];
      lastBoard = { [doc.id]: board.id };
      return Object.assign(base, { kind: "artboard", layerId: board.id, name: board.name, rect: await artboardRect(doc.id, board.id) });
    }

    function container(doc, target) {
      if (target.kind === "canvas") return doc;
      const board = list(doc.artboards).find((b) => b.id === target.layerId);
      if (!board) throw new Error("The artboard no longer exists.");
      return board;
    }

    async function readSettings(layer) {
      const r = await attempt({ _obj: "get", _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "layer", _id: layer.id }] });
      return r ? fromXmp(r[0].XMPMetadataAsUTF8) : null;
    }

    /* The grids on the target: { 1: { layer, visible, data }, 2: … }. */
    async function readGrids(target) {
      const out = {};
      for (const layer of list(container(targetDocument(target), target).layers)) {
        if (layer.name.indexOf(PREFIX) !== 0) continue;
        const data = await readSettings(layer);
        if (data && (data.slot === 1 || data.slot === 2) && !out[data.slot]) out[data.slot] = { layer, visible: layer.visible, data };
      }
      return out;
    }

    /* ---------- drawing ---------- */

    /*
     * Photoshop measures paths and guides from the ruler origin, which the user can drag and
     * which can move to the active artboard. fn runs with the origin at the top left of the
     * canvas; it receives whatever offset Photoshop did not let go of.
     */
    async function fromTopLeft(doc, fn) {
      const target = (key) => [{ _property: key }, { _ref: "document", _id: doc.id }];
      /* Stored as pixels times 65536. */
      const read = async () => {
        const r = await attempt({ _obj: "get", _target: target("rulerOriginH") }, { _obj: "get", _target: target("rulerOriginV") });
        return r ? { x: (r[0].rulerOriginH || 0) / 65536, y: (r[1].rulerOriginV || 0) / 65536 } : { x: 0, y: 0 };
      };
      const write = (o) => attempt(
        { _obj: "set", _target: target("rulerOriginH"), to: Math.round(o.x * 65536) },
        { _obj: "set", _target: target("rulerOriginV"), to: Math.round(o.y * 65536) },
      );
      const start = await read(), moved = start.x !== 0 || start.y !== 0;
      if (moved) await write({ x: 0, y: 0 });
      try {
        return await fn(moved ? await read() : start);
      } finally {
        if (moved) await write(start);
      }
    }

    /* Moves the layer onto its paths if Photoshop placed it somewhere else. */
    async function settle(layer, paths, weight) {
      const b = layer.boundsNoEffects, want = boxOf(paths);
      if (!(b.right > b.left) && !(b.bottom > b.top)) return;
      const dx = (want.left + want.right - b.left - b.right) / 2, dy = (want.top + want.bottom - b.top - b.bottom) / 2;
      /* Pointed corners and antialiasing make small differences normal. */
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 4 + weight * 8) await layer.translate(Math.round(dx), Math.round(dy));
    }

    /* Paths in a shape layer's vector mask; the active layer unless an id is given. */
    async function maskPathCount(layerId) {
      const r = await attempt({ _obj: "get", _target: [VECTOR_MASK, layerId ? { _ref: "layer", _id: layerId } : ACTIVE_LAYER] });
      const c = r && r[0].pathContents && r[0].pathContents.pathComponents;
      return c ? c.reduce((n, k) => n + (k.subpathListKey ? k.subpathListKey.length : 0), 0) : 0;
    }

    /*
     * Makes a shape layer from paths and leaves it active.
     *
     * Making a shape from the current path has been unreliable since Photoshop 22.1: the new
     * layer can come out with an empty vector mask. When that happens the mask is replaced
     * with the path by hand, and the stroke is set again because it goes with the old mask.
     */
    async function makeShape(doc, paths, style) {
      await fromTopLeft(doc, (origin) => shapeFromPaths(doc, shift(paths, -origin.x, -origin.y), style));
      LG.trace.step("check position");
      const layer = list(doc.activeLayers)[0];
      await settle(layer, paths, style.filled ? 0 : style.weight);
      return layer;
    }

    async function shapeFromPaths(doc, paths, style) {
      const stroke = strokeStyle(style, doc.resolution);
      /* Asked for only when there is one: a command about a missing path has no safe answer. */
      LG.trace.step("look for a work path");
      const busy = list(doc.pathItems).some((p) => p.kind === constants.PathKind.WORKPATH);
      const saved = busy && await attempt({ _obj: "get", _target: [WORK_PATH, { _ref: "document", _id: doc.id }] });
      const ownPath = saved && saved[0].pathContents;
      try {
        await play({ _obj: "set", _target: [WORK_PATH], to: pathClass(paths) }, { _obj: "select", _target: [WORK_PATH] });
        await play({
          _obj: "make",
          _target: [{ _ref: "contentLayer" }],
          using: {
            _obj: "contentLayer",
            type: { _obj: "solidColorLayer", color: rgb(style.color) },
            shape: { _obj: "pathClass", targetPath: { _enum: "pathKind", _value: "targetPath" } },
            strokeStyle: stroke,
          },
        });
        if (await maskPathCount() !== paths.length) {
          await attempt({ _obj: "delete", _target: [VECTOR_MASK, ACTIVE_LAYER] });
          await play(
            { _obj: "select", _target: [WORK_PATH] },
            { _obj: "make", _target: [{ _ref: "path" }], at: VECTOR_MASK, using: { _ref: "path", _enum: "ordinal", _value: "targetEnum" } },
            {
              _obj: "set",
              _target: [{ _ref: "contentLayer", _enum: "ordinal", _value: "targetEnum" }],
              to: { _obj: "shapeStyle", strokeStyle: stroke },
            },
          );
          const n = await maskPathCount();
          if (n !== paths.length) throw new Error(`Photoshop kept ${n} of ${paths.length} paths.`);
        }
      } finally {
        await attempt({ _obj: "delete", _target: [WORK_PATH] });
        if (ownPath) await attempt({ _obj: "set", _target: [WORK_PATH], to: ownPath });
      }
    }

    function toTop(doc, target, layer) {
      const home = container(doc, target);
      const place = constants.ElementPlacement;
      const siblings = list(home.layers);
      if (target.kind === "artboard" && !siblings.some((l) => l.id === layer.id)) layer.move(home, place.PLACEINSIDE);
      const top = list(home.layers)[0];
      if (top && top.id !== layer.id) layer.move(top, place.PLACEBEFORE);
    }

    async function selectLayers(ids) {
      for (let i = 0; i < ids.length; i++) {
        const command = { _obj: "select", _target: [{ _ref: "layer", _id: ids[i] }], makeVisible: false };
        if (i) command.selectionModifier = { _enum: "selectionModifierType", _value: "addToSelection" };
        await attempt(command);
      }
    }

    function removeLayer(layer) {
      layer.allLocked = false;
      layer.delete();
    }

    /* ---------- Photoshop guides ---------- */

    const isVertical = (guide) => guide.direction === constants.Direction.VERTICAL;

    /* Removes the guides a grid added, leaving the user's own alone, and adds the new ones. */
    function replaceGuides(doc, before, after) {
      if (!before && !after) return null;
      LG.trace.step("replace guides");
      return fromTopLeft(doc, async (origin) => {
        const D = constants.Direction;
        if (before) removeGuides(doc, before, origin);
        if (after) {
          after.v.forEach((x) => doc.guides.add(D.VERTICAL, x - origin.x));
          after.h.forEach((y) => doc.guides.add(D.HORIZONTAL, y - origin.y));
        }
      });
    }

    function removeGuides(doc, positions, origin) {
      const left = { v: positions.v.slice(), h: positions.h.slice() };
      for (const guide of list(doc.guides)) {
        const vertical = isVertical(guide), rest = vertical ? left.v : left.h;
        const at = guide.coordinate + (vertical ? origin.x : origin.y);
        const i = rest.findIndex((p) => Math.abs(p - at) < 0.05);
        if (i < 0) continue;
        rest.splice(i, 1);
        guide.delete();
      }
    }

    /*
     * Draws or redraws one grid. `job` is { slot, title, paths, style, locked, guides, settings };
     * guides is { v, h } or null.
     */
    function drawGrid(target, job) {
      return modal(`${PREFIX}: ${job.title}`, target.docId, async () => {
        LG.trace.step("read layers");
        const doc = targetDocument(target);
        const old = (await readGrids(target))[job.slot];
        LG.trace.step("read selected layers");
        const before = list(doc.activeLayers).map((l) => l.id);
        /* The new layer goes into the active artboard. */
        if (target.kind === "artboard") await selectLayers([target.layerId]);

        const layer = await makeShape(doc, job.paths, job.style);
        LG.trace.step("name and stack layer");
        layer.name = `${PREFIX} ${job.slot} · ${job.title}`;
        toTop(doc, target, layer);

        const guides = job.guides ? { v: job.guides.v, h: job.guides.h } : null;
        await replaceGuides(doc, old && old.data.guides, guides);
        if (old) {
          LG.trace.step("remove old layer");
          layer.visible = old.visible;
          removeLayer(old.layer);
        }

        const data = { slot: job.slot, settings: job.settings, rect: target.rect, guides };
        await play({
          _obj: "set",
          _target: [{ _ref: "property", _property: "XMPMetadataAsUTF8" }, { _ref: "layer", _id: layer.id }],
          to: { _obj: "layer", XMPMetadataAsUTF8: toXmp(data) },
        });
        if (job.locked) {
          LG.trace.step("lock layer");
          layer.allLocked = true;
        }
        await selectLayers(before.filter((id) => !old || id !== old.layer.id));
        return { layerId: layer.id };
      });
    }

    function removeGrid(target, slot) {
      return modal(`${PREFIX}: Remove grid`, target.docId, async () => {
        const doc = targetDocument(target), old = (await readGrids(target))[slot];
        if (!old) return false;
        await replaceGuides(doc, old.data.guides, null);
        removeLayer(old.layer);
        return true;
      });
    }

    function setGridVisible(target, slot, visible) {
      return modal(`${PREFIX}: ${visible ? "Show" : "Hide"} grid`, target.docId, async () => {
        const g = (await readGrids(target))[slot];
        if (g) g.layer.visible = visible;
      });
    }

    /* Turns a grid into ordinary artwork: unlocked, renamed and no longer updated by the panel. */
    function releaseGrid(target, slot, title) {
      return modal(`${PREFIX}: Release grid`, target.docId, async () => {
        const g = (await readGrids(target))[slot];
        if (!g) throw new Error("There is no grid to release.");
        g.layer.allLocked = false;
        g.layer.name = `${title} grid`;
      });
    }

    /* Hides every grid in the document, or shows them again when all are hidden. */
    async function toggleAll() {
      const doc = activeDocument();
      if (!doc) throw new Error("Open a document first.");
      const layers = [];
      for (const home of [doc].concat(list(doc.artboards))) {
        for (const l of list(home.layers)) if (l.name.indexOf(PREFIX) === 0 && await readSettings(l)) layers.push(l);
      }
      const show = layers.every((l) => !l.visible);
      if (layers.length) {
        await modal(`${PREFIX}: ${show ? "Show" : "Hide"} all grids`, doc.id, async () => { layers.forEach((l) => { l.visible = show; }); });
      }
      return { count: layers.length, visible: show };
    }

    /* ---------- artboards and backgrounds ---------- */

    const boardName = (number, name) => `${String(number).padStart(2, "0")} - ${name}`;

    /* A new document holding one artboard, or a plain canvas if Photoshop will not make the artboard. */
    async function createDocument(size) {
      await modal(`${PREFIX}: New document`, null, async () => {
        const count = app.documents.length, points = (v) => ({ _unit: "distanceUnit", _value: (v / size.ppi) * 72 });
        await attempt({
          _obj: "make",
          new: {
            _obj: "document", name: size.name, artboard: true, autoPromoteBackgroundLayer: false,
            mode: { _class: "RGBColorMode" }, depth: 8, fill: { _enum: "fill", _value: "white" },
            width: points(size.w), height: points(size.h), resolution: { _unit: "densityUnit", _value: size.ppi }, pixelScaleFactor: 1,
          },
        });
        if (app.documents.length === count) {
          await app.createDocument({
            name: size.name, width: size.w, height: size.h, resolution: size.ppi,
            mode: constants.NewDocumentMode.RGB, fill: constants.DocumentFill.WHITE,
          });
        }
        const boards = list(app.activeDocument.artboards);
        if (boards.length === 1) boards[0].name = boardName(1, size.name);
      });
    }

    /* Adds an artboard to the right of the others, level with the current one, and selects it. */
    async function createArtboard(size) {
      const doc = activeDocument();
      const target = await getTarget();
      await modal(`${PREFIX}: New artboard`, doc.id, async () => {
        const boards = list(doc.artboards);
        let right = target.kind === "canvas" ? target.rect.w : -Infinity;
        for (const b of boards) {
          const r = await artboardRect(doc.id, b.id);
          right = Math.max(right, r.x + r.w);
        }
        const left = Math.round(right + Math.max(40, Math.min(size.w, target.rect.w) * 0.1)), top = target.rect.y;
        await fromTopLeft(doc, (o) => play({
          _obj: "make",
          _target: [{ _ref: "artboardSection" }],
          artboardRect: { _obj: "classFloatRect", top: top - o.y, left: left - o.x, bottom: top - o.y + size.h, right: left - o.x + size.w },
        }));
        const known = boards.map((b) => b.id);
        const board = list(doc.artboards).find((b) => known.indexOf(b.id) < 0);
        if (!board) throw new Error("Photoshop did not create the artboard.");
        board.name = boardName(boards.length + 1, size.name);
        await selectLayers([board.id]);
        lastBoard = { [doc.id]: board.id };
      });
    }

    function canFit(layer) {
      const kind = constants.LayerKind;
      return layer && !layer.isBackgroundLayer && !layer.allLocked && !layer.positionLocked && layer.kind !== kind.GROUP && layer.kind !== kind.ARTBOARD &&
        layer.kind !== kind.TEXT && layer.name.indexOf(PREFIX) !== 0;
    }

    /* Stretches the selected layer over the target, or adds a filled rectangle when nothing suitable is selected. */
    function fitBackground(target) {
      return modal(`${PREFIX}: Fit background`, target.docId, async () => {
        const doc = targetDocument(target), r = target.rect, active = list(doc.activeLayers);
        const layer = active.length === 1 ? active[0] : null;
        const size = (b) => ({ x: b.left, y: b.top, w: b.right - b.left, h: b.bottom - b.top });
        if (canFit(layer)) {
          const b = size(layer.boundsNoEffects);
          if (b.w > 0 && b.h > 0) {
            await layer.scale((r.w / b.w) * 100, (r.h / b.h) * 100, constants.AnchorPosition.TOPLEFT);
            const now = size(layer.boundsNoEffects);
            await layer.translate(r.x - now.x, r.y - now.y);
            return "fitted";
          }
        }
        const c = app.foregroundColor.rgb;
        await fromTopLeft(doc, (o) => play({
          _obj: "make",
          _target: [{ _ref: "contentLayer" }],
          using: {
            _obj: "contentLayer",
            type: { _obj: "solidColorLayer", color: { _obj: "RGBColor", red: c.red, grain: c.green, blue: c.blue } },
            shape: { _obj: "rectangle", unitValueQuadVersion: 1, top: px(r.y - o.y), left: px(r.x - o.x), bottom: px(r.y - o.y + r.h), right: px(r.x - o.x + r.w) },
          },
        }));
        const made = list(doc.activeLayers)[0], home = container(doc, target), place = constants.ElementPlacement;
        made.name = "Background";
        if (target.kind === "artboard" && !list(home.layers).some((l) => l.id === made.id)) made.move(home, place.PLACEINSIDE);
        const all = list(home.layers).filter((l) => l.id !== made.id && !(target.kind === "canvas" && l.isBackgroundLayer));
        if (all.length) made.move(all[all.length - 1], place.PLACEAFTER);
        return "created";
      });
    }

    /* Every edit adds a history state, so few events are enough to notice changes. */
    const EVENTS = ["select", "open", "close", "make", "delete", "historyStateChanged"];

    /* The panel also refreshes when the pointer enters it, so it works without the listener too. */
    async function onChange(fn) {
      try { await action.addNotificationListener(EVENTS, fn); } catch (e) { console.warn("LaserGrid: no notifications", e); }
    }

    return {
      ps, maskPathCount, fromTopLeft, artboardRect, getTarget, readGrids, drawGrid, removeGrid, setGridVisible, releaseGrid, toggleAll, createDocument, createArtboard, fitBackground,
      onChange, modal, play, activeDocument,
    };
  }

  LG.host = { createHost, pathClass, strokeStyle, rgb, boxOf, toXmp, fromXmp, PREFIX };
})(typeof window !== "undefined" ? window : globalThis);
