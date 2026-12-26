/*
 * Everything that talks to Photoshop.
 *
 * A grid is a set of Photoshop guides, a vector shape layer for lines that cannot be guides, or
 * both. What belongs to which grid is written to the document's metadata, so it stays with the
 * PSD. Photoshop has no public API for shape layers, so they are made with batchPlay.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const { t } = LG.i18n;
  const PREFIX = "Keyline";
  /* The plugin was called LaserGrid up to 1.2; documents made with it are still understood. */
  const OLD_PREFIX = "LaserGrid";
  const XMP_NS = "http://ns.keyline.plugin/1.0/";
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

  /* ---------- records in the document's XMP ---------- */

  const PROPERTY = "keyline:grids", OLD_PROPERTY = "lasergrid:grids";
  const escapeXml = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const unescapeXml = (x) => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
  /* Photoshop may write a simple property back as an attribute instead of an element. */
  const element = (name) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`), attribute = (name) => new RegExp(`\\s${name}="([^"]*)"`);

  function fromXmp(xmp) {
    for (const name of [PROPERTY, OLD_PROPERTY]) {
      const m = element(name).exec(xmp || "") || attribute(name).exec(xmp || "");
      if (!m) continue;
      try { return JSON.parse(unescapeXml(m[1])); } catch (e) { /* damaged */ }
    }
    return null;
  }

  /* Puts data into the document's metadata and leaves everything else in there as it is. */
  function intoXmp(xmp, data) {
    const clean = [PROPERTY, OLD_PROPERTY].reduce((text, name) => text.replace(element(name), "").replace(attribute(name), ""), String(xmp || ""));
    const block = `<rdf:Description rdf:about="" xmlns:keyline="${XMP_NS}"><${PROPERTY}>${escapeXml(JSON.stringify(data))}</${PROPERTY}></rdf:Description>`;
    const end = clean.lastIndexOf("</rdf:RDF>");
    if (end >= 0) return clean.slice(0, end) + block + clean.slice(end);
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${block}</rdf:RDF></x:xmpmeta>`;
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
        if (r && r._obj === "error") throw new Error(r.message || t("Photoshop refused the command."));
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
        if (e && e.number === 9) throw new Error(t("Photoshop is busy. Finish the current command and try again."));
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
      if (!doc || doc.id !== target.docId) throw new Error(t("The active document changed. Try again."));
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
      if (!board) throw new Error(t("The artboard no longer exists."));
      return board;
    }

    /* ---------- records: what the plugin put in each document ---------- */

    /*
     * For each document, target and slot, the versions of the grid, newest first. Undo brings
     * back the guides and layers of an older version, so what is really in the document decides
     * which one counts.
     */
    const KEEP = 40;
    const known = new Map();
    const targetKey = (target) => String(target.layerId || "canvas");

    async function recordsOf(doc) {
      if (!known.has(doc.id)) {
        const r = await attempt({ _obj: "get", _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "document", _id: doc.id }] });
        const saved = (r && fromXmp(r[0].XMPMetadataAsUTF8)) || {}, all = {};
        for (const key of Object.keys(saved)) all[key] = { 1: saved[key][1] ? [saved[key][1]] : [], 2: saved[key][2] ? [saved[key][2]] : [] };
        known.set(doc.id, all);
      }
      return known.get(doc.id);
    }

    /* The document's guides, measured from the corner of the canvas. */
    async function guidesOf(doc) {
      const all = list(doc.guides);
      if (!all.length) return [];
      const origin = await readOrigin(doc);
      return all.map((guide) => {
        const vertical = guide.direction === constants.Direction.VERTICAL;
        return { guide, vertical, at: guide.coordinate + (vertical ? origin.x : origin.y) };
      });
    }

    /*
     * Pairs wanted positions with guides one to one, each with the closest within half a pixel,
     * since Photoshop may round what it was given. Returns { found, missing: [[vertical, at], …] }.
     */
    function matching(present, positions) {
      const left = present.slice(), found = [], missing = [];
      for (const [vertical, list] of [[true, positions.v], [false, positions.h]]) {
        for (const at of list) {
          let best = -1;
          left.forEach((g, i) => {
            const d = Math.abs(g.at - at);
            if (g.vertical === vertical && d < 0.51 && (best < 0 || d < Math.abs(left[best].at - at))) best = i;
          });
          if (best >= 0) found.push(left.splice(best, 1)[0]); else missing.push([vertical, at]);
        }
      }
      return { found, missing };
    }

    /* Every grid now in the document: { key, slot, data, layer, visible }. */
    async function currentGrids(doc) {
      const records = await recordsOf(doc), out = [];
      if (!Object.keys(records).length) return out;
      const layers = new Map();
      for (const home of [doc].concat(list(doc.artboards))) for (const l of list(home.layers)) layers.set(l.id, l);
      const present = await guidesOf(doc);
      const size = (g) => (g ? g.v.length + g.h.length : 0);
      const share = (guides, among) => (size(guides) ? matching(among, guides).found.length / size(guides) : 0);

      function pick(versions, other) {
        /* A layer identifies its version for certain; whether it is hidden shows in its guides. */
        const layered = versions.filter((d) => d.layerId && layers.has(d.layerId));
        if (layered.length) return layered.find((d) => !size(d.guides) || !!d.hidden === share(d.guides, present) < 0.5) || layered[0];
        /* Guides of the other grid on the same artboard are not evidence for this one. */
        const theirs = other && !other.hidden && other.guides && share(other.guides, present) === 1 ? matching(present, other.guides).found : [];
        const free = present.filter((g) => theirs.indexOf(g) < 0), plain = versions.filter((d) => !d.layerId && !d.removed);
        const complete = plain.filter((d) => !d.hidden && share(d.guides, free) === 1);
        if (complete.length) return complete.reduce((best, d) => (size(d.guides) > size(best.guides) ? d : best));
        /* A hidden grid leaves nothing in the document, so it counts only until it is removed. */
        const i = versions.findIndex((d) => d.hidden || d.removed);
        if (i >= 0 && versions[i].hidden && !versions[i].layerId) return versions[i];
        /* A few guides moved or deleted by hand do not break the link. */
        return plain.find((d) => !d.hidden && share(d.guides, present) > 0.5);
      }

      for (const key of Object.keys(records)) {
        for (const slot of [1, 2]) {
          const data = pick(records[key][slot], records[key][3 - slot][0]), layer = (data && layers.get(data.layerId)) || null;
          if (data) out.push({ key, slot, data, layer, visible: layer ? layer.visible : !data.hidden });
        }
      }
      return out;
    }

    /* The grids on the target: { 1: { data, layer, visible }, 2: … }. */
    async function readGrids(target) {
      const out = {};
      for (const g of await currentGrids(targetDocument(target))) if (g.key === targetKey(target)) out[g.slot] = g;
      return out;
    }

    /* Adds a version, or forgets the grid when data is null, and saves the current state. */
    async function record(doc, key, slot, data) {
      const records = await recordsOf(doc);
      if (!records[key]) records[key] = { 1: [], 2: [] };
      if (data) records[key][slot] = [data].concat(records[key][slot]).slice(0, KEEP); else records[key][slot] = [];
      const now = {};
      for (const g of await currentGrids(doc)) (now[g.key] = now[g.key] || {})[g.slot] = g.data;
      /* If Photoshop will not take it, the grids stay linked until the document is closed. */
      const r = await attempt({ _obj: "get", _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "document", _id: doc.id }] });
      if (!r) return;
      await attempt({
        _obj: "set",
        _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "document", _enum: "ordinal", _value: "targetEnum" }],
        to: { _obj: "XMPMetadataAsUTF8", XMPMetadataAsUTF8: intoXmp(r[0].XMPMetadataAsUTF8, now) },
      });
    }

    /* ---------- drawing ---------- */

    const originKey = (doc, key) => [{ _property: key }, { _ref: "document", _id: doc.id }];

    /* Photoshop stores the origin as pixels times 65536. */
    async function readOrigin(doc) {
      const r = await attempt({ _obj: "get", _target: originKey(doc, "rulerOriginH") }, { _obj: "get", _target: originKey(doc, "rulerOriginV") });
      return r ? { x: (r[0].rulerOriginH || 0) / 65536, y: (r[1].rulerOriginV || 0) / 65536 } : { x: 0, y: 0 };
    }

    /*
     * Photoshop measures paths and guides from the ruler origin, which the user can drag and
     * which can move to the active artboard. fn runs with the origin at the top left of the
     * canvas; it receives whatever offset Photoshop did not let go of.
     */
    async function fromTopLeft(doc, fn) {
      const read = () => readOrigin(doc);
      const write = (o) => attempt(
        { _obj: "set", _target: originKey(doc, "rulerOriginH"), to: Math.round(o.x * 65536) },
        { _obj: "set", _target: originKey(doc, "rulerOriginV"), to: Math.round(o.y * 65536) },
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
          if (n !== paths.length) throw new Error(t("Photoshop kept {n} of {max} paths.", { n, max: paths.length }));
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

    /* Takes out a grid's guides, except where another grid needs the same one. */
    async function removeGuides(doc, key, slot, positions) {
      if (!positions) return;
      const others = { v: [], h: [] };
      for (const g of await currentGrids(doc)) {
        if ((g.key === key && g.slot === slot) || !g.data.guides || g.data.hidden) continue;
        others.v.push(...g.data.guides.v);
        others.h.push(...g.data.guides.h);
      }
      LG.trace.step("remove guides");
      const present = await guidesOf(doc), needed = matching(present, others).found;
      matching(present.filter((g) => needed.indexOf(g) < 0), positions).found.forEach((g) => g.guide.delete());
    }

    /* Adds guides in the grid's colour; if Photoshop will not colour them, in its own. */
    async function addGuides(doc, positions, color) {
      if (!positions) return;
      const D = constants.Direction, c = rgb(color), wanted = positions.v.map((x) => [true, x]).concat(positions.h.map((y) => [false, y]));
      await fromTopLeft(doc, async (origin) => {
        const place = ([vertical, at]) => (vertical ? at - origin.x : at - origin.y);
        const direction = ([vertical]) => (vertical ? D.VERTICAL : D.HORIZONTAL);
        LG.trace.step(`make ${wanted.length} guides`);
        try {
          await action.batchPlay(wanted.map((w) => ({
            _obj: "make",
            _target: [{ _ref: "guide" }],
            new: { _obj: "guide", position: px(place(w)), orientation: { _enum: "orientation", _value: direction(w) }, $GdCA: 0, $GdCR: c.red, $GdCG: c.grain, $GdCB: c.blue },
            guideTarget: { _enum: "guideTarget", _value: "guideTargetCanvas" },
            _options: { dialogOptions: "dontDisplay" },
          })), {});
        } catch (e) { /* what is missing is added below */ }
        const { missing } = matching(await guidesOf(doc), positions);
        if (!missing.length) return;
        LG.trace.step(`add ${missing.length} missing guides`);
        missing.forEach((w) => doc.guides.add(direction(w), place(w)));
      });
      if (!matching(await guidesOf(doc), positions).found.length) throw new Error(t("Photoshop did not create the guides."));
    }

    /* ---------- grids ---------- */

    /*
     * Draws or redraws one grid. `job` is { slot, title, guides: { v, h } or null, guideColor,
     * paths, style, locked, settings }; paths may be empty when guides say it all.
     */
    function drawGrid(target, job) {
      return modal(`${PREFIX}: ${job.title}`, target.docId, async () => {
        LG.trace.step("read grids");
        const doc = targetDocument(target);
        const old = (await readGrids(target))[job.slot];
        let layer = null;
        if (job.paths.length) {
          LG.trace.step("read selected layers");
          const before = list(doc.activeLayers).map((l) => l.id);
          /* The new layer goes into the active artboard. */
          if (target.kind === "artboard") await selectLayers([target.layerId]);
          layer = await makeShape(doc, job.paths, job.style);
          LG.trace.step("name and stack layer");
          layer.name = `${PREFIX} ${job.slot} · ${job.title}`;
          toTop(doc, target, layer);
          if (job.locked) layer.allLocked = true;
          await selectLayers(before.filter((id) => !old || id !== old.data.layerId));
        }
        if (old) {
          if (!old.data.hidden) await removeGuides(doc, old.key, old.slot, old.data.guides);
          LG.trace.step("remove old layer");
          if (old.layer) removeLayer(old.layer);
        }
        /* Locked grid layers nobody keeps track of: made by an earlier version, or in a file that lost its metadata. */
        for (const l of list(container(doc, target).layers)) {
          if (l !== layer && (!layer || l.id !== layer.id) && l.allLocked && [PREFIX, OLD_PREFIX].some((p) => l.name.indexOf(`${p} ${job.slot} · `) === 0)) removeLayer(l);
        }
        const guides = job.guides && job.guides.v.length + job.guides.h.length ? { v: job.guides.v, h: job.guides.h } : null;
        const color = job.guideColor || job.style.color;
        await addGuides(doc, guides, color);
        await record(doc, targetKey(target), job.slot, { settings: job.settings, rect: target.rect, guides, color, layerId: layer ? layer.id : null });
      });
    }

    function removeGrid(target, slot) {
      return modal(`${PREFIX}: ${t("Remove grid")}`, target.docId, async () => {
        const doc = targetDocument(target), old = (await readGrids(target))[slot];
        if (!old) return false;
        if (!old.data.hidden) await removeGuides(doc, old.key, old.slot, old.data.guides);
        if (old.layer) removeLayer(old.layer);
        await record(doc, targetKey(target), slot, { removed: true });
        return true;
      });
    }

    /* Guides cannot be hidden one by one, so hiding takes them out and showing puts them back. */
    async function show(doc, g, visible) {
      if (g.visible === visible) return;
      if (g.layer) g.layer.visible = visible;
      if (!g.data.guides) return;
      if (visible) await addGuides(doc, g.data.guides, g.data.color); else await removeGuides(doc, g.key, g.slot, g.data.guides);
      await record(doc, g.key, g.slot, Object.assign({}, g.data, { hidden: !visible }));
    }

    function setGridVisible(target, slot, visible) {
      return modal(`${PREFIX}: ${t(visible ? "Show grid" : "Hide grid")}`, target.docId, async () => {
        const doc = targetDocument(target), g = (await readGrids(target))[slot];
        if (g) await show(doc, g, visible);
      });
    }

    /* Leaves a grid in the document as ordinary guides or artwork that the panel no longer touches. */
    function releaseGrid(target, slot, title) {
      return modal(`${PREFIX}: ${t("Detach grid")}`, target.docId, async () => {
        const doc = targetDocument(target), g = (await readGrids(target))[slot];
        if (!g) throw new Error(t("There is no grid to detach."));
        if (g.layer) {
          g.layer.allLocked = false;
          g.layer.name = t("{name} grid", { name: title });
        }
        await record(doc, targetKey(target), slot, null);
      });
    }

    /* Hides every grid in the document, or shows them again when all are hidden. */
    async function toggleAll() {
      const doc = activeDocument();
      if (!doc) throw new Error(t("Open a document first."));
      const grids = await currentGrids(doc), visible = grids.every((g) => !g.visible);
      if (grids.length) {
        await modal(`${PREFIX}: ${t(visible ? "Show grids" : "Hide grids")}`, doc.id, async () => { for (const g of grids) await show(doc, g, visible); });
      }
      return { count: grids.length, visible };
    }

    /* ---------- artboards and backgrounds ---------- */

    const boardName = (number, name) => `${String(number).padStart(2, "0")} - ${name}`;

    /* A new document holding one artboard, or a plain canvas if Photoshop will not make the artboard. */
    async function createDocument(size) {
      await modal(`${PREFIX}: ${t("New document")}`, null, async () => {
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
      await modal(`${PREFIX}: ${t("New artboard")}`, doc.id, async () => {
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
        if (!board) throw new Error(t("Photoshop did not create the artboard."));
        board.name = boardName(boards.length + 1, size.name);
        await selectLayers([board.id]);
        lastBoard = { [doc.id]: board.id };
      });
    }

    function canFit(layer) {
      const kind = constants.LayerKind;
      return layer && !layer.isBackgroundLayer && !layer.allLocked && !layer.positionLocked && layer.kind !== kind.GROUP && layer.kind !== kind.ARTBOARD &&
        layer.kind !== kind.TEXT && ![PREFIX, OLD_PREFIX].some((p) => layer.name.indexOf(p) === 0);
    }

    /* Stretches the selected layer over the target, or adds a filled rectangle when nothing suitable is selected. */
    function fitBackground(target) {
      return modal(`${PREFIX}: ${t("Fit background")}`, target.docId, async () => {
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
        made.name = t("Grid background");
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
      try { await action.addNotificationListener(EVENTS, fn); } catch (e) { console.warn("Keyline: no notifications", e); }
    }

    return {
      ps, maskPathCount, fromTopLeft, artboardRect, getTarget, readGrids, drawGrid, removeGrid, setGridVisible, releaseGrid, toggleAll, createDocument, createArtboard, fitBackground,
      onChange, modal, play, activeDocument,
    };
  }

  LG.host = { createHost, pathClass, strokeStyle, rgb, boxOf, intoXmp, fromXmp, PREFIX };
})(typeof window !== "undefined" ? window : globalThis);
