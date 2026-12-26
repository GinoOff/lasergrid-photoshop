/*
 * Checks the plugin inside the running copy of Photoshop, on a temporary document that is
 * closed without saving. The result is a plain text report that can be pasted into a bug report.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  async function selfTest(host, progress) {
    const { app, imaging, constants } = host.ps;
    const { grids: Grids, geometry: G } = LG;
    const lines = [];
    let failed = 0;

    const version = (() => { try { return require("uxp").host.version; } catch (e) { return app.version || "unknown"; } })();
    const system = (() => { try { return require("os").platform(); } catch (e) { return "unknown"; } })();
    lines.push(`LaserGrid self-test · Photoshop ${version} · ${system}`, "");

    async function check(name, fn) {
      progress(`Self-test: ${name}…`);
      try {
        const detail = await fn();
        lines.push(`ok    ${name}${detail ? " (" + detail + ")" : ""}`);
      } catch (e) {
        failed++;
        lines.push(`FAIL  ${name}: ${(e && e.message) || e}`);
      }
    }
    const need = (ok, message) => { if (!ok) throw new Error(message); };
    const list = (c) => Array.from(c || []);

    function job(target, slot, id, extra) {
      const x = extra || {}, params = Object.assign(Grids.defaults(id, target.rect, "px", target.ppi), x.params);
      const paths = Grids.build(id, target.rect, params, "px", target.ppi);
      return {
        slot, title: Grids.byId[id].name, paths, locked: !x.strokes, guides: x.guides ? G.guidePositions(paths) : null,
        settings: { grid: id, unit: "px", params, strokes: !!x.strokes },
        style: { color: slot === 2 ? "#ff8a1f" : "#00e5ff", weight: 2, filled: !!x.filled },
      };
    }

    /* How far the drawn layer is from where its paths should be, in pixels. */
    function drift(layer, paths) {
      const b = layer.boundsNoEffects, w = LG.host.boxOf(paths);
      return Math.max(Math.abs(b.left + b.right - w.left - w.right), Math.abs(b.top + b.bottom - w.top - w.bottom)) / 2;
    }

    async function painted(doc, layer) {
      const b = layer.boundsNoEffects, w = b.right - b.left, h = b.bottom - b.top;
      const image = await host.modal("LaserGrid self-test", null, () => imaging.getPixels({ documentID: doc.id, layerID: layer.id, targetSize: w > h ? { width: Math.min(400, w) } : { height: Math.min(400, h) } }));
      const d = image.imageData, data = await d.getData();
      let n = 0;
      for (let i = 0; i < data.length; i += d.components) if (d.components < 4 || data[i + 3] > 0) n++;
      const share = n / (data.length / d.components);
      d.dispose();
      return share;
    }

    const own = host.activeDocument();
    let doc = null;

    await check("Create a document", async () => {
      await host.createDocument({ name: "LaserGrid self-test", w: 1000, h: 1250, ppi: 144 });
      const made = host.activeDocument();
      need(made && (!own || made.id !== own.id), "no new document appeared");
      doc = made;
      const t = await host.getTarget();
      need(Math.abs(t.rect.w - 1000) < 1 && Math.abs(t.rect.h - 1250) < 1, `size is ${t.rect.w} × ${t.rect.h}, not 1000 × 1250`);
      return t.kind;
    });

    if (doc) {
      let target = null;
      await check("Add an artboard", async () => {
        await host.createArtboard({ name: "Test", w: 800, h: 1000, ppi: doc.resolution });
        target = await host.getTarget();
        need(target.kind === "artboard", "the new artboard is not the target");
        need(Math.abs(target.rect.w - 800) < 1 && Math.abs(target.rect.h - 1000) < 1, `size is ${target.rect.w} × ${target.rect.h}, not 800 × 1000`);
        return `${target.name}, at ${Math.round(target.rect.x)}, ${Math.round(target.rect.y)}`;
      });
      target = target || await host.getTarget();

      const draw = async (slot, id, extra) => {
        const j = job(target, slot, id, extra);
        await host.drawGrid(target, j);
        const g = (await host.readGrids(target))[slot];
        need(g, "the grid was drawn but could not be found again");
        need(JSON.stringify(g.data.settings) === JSON.stringify(j.settings), "the saved settings came back different");
        return { layer: g.layer, job: j };
      };

      for (const grid of Grids.GRIDS) {
        await check(grid.name, async () => {
          const { layer, job: j } = await draw(1, grid.id);
          const n = await host.maskPathCount(layer.id), d = drift(layer, j.paths), share = await painted(doc, layer);
          need(n === j.paths.length, `${n} of ${j.paths.length} paths`);
          need(d < 20, `drawn ${Math.round(d)} px away from its place`);
          need(share > 0.002, "nothing is painted");
          need(share < 0.7, "it is filled instead of outlined");
          need(layer.allLocked, "the layer is not locked");
          return `${n} paths, ${(share * 100).toFixed(1)}% painted`;
        });
      }

      await check("Filled dots", async () => {
        const { layer, job: j } = await draw(1, "dots", { strokes: true, filled: true });
        need(await host.maskPathCount(layer.id) === j.paths.length, "paths are missing");
        need(await painted(doc, layer) > 0.002, "nothing is painted");
        need(!layer.allLocked, "the layer is locked");
      });

      await check("Two grids at once", async () => {
        await draw(1, "columns");
        await draw(2, "goldenSpiral");
        const g = await host.readGrids(target);
        need(g[1] && g[2], "one of the grids is missing");
        need(g[1].data.settings.grid === "columns", "the first grid was replaced");
      });

      await check("Hide and show", async () => {
        await host.setGridVisible(target, 1, false);
        need(!(await host.readGrids(target))[1].visible, "the grid stayed visible");
        await host.setGridVisible(target, 1, true);
        need((await host.readGrids(target))[1].visible, "the grid stayed hidden");
        await host.toggleAll();
        const g = await host.readGrids(target);
        need(!g[1].visible && !g[2].visible, "“Hide all” left a grid visible");
        await host.toggleAll();
      });

      await check("Photoshop guides", async () => {
        await host.modal("LaserGrid self-test", doc.id, async () => { doc.guides.add(constants.Direction.VERTICAL, 5); });
        const { job: j } = await draw(1, "columns", { guides: true });
        const wanted = j.guides.v.length + j.guides.h.length;
        need(list(doc.guides).length === wanted + 1, `${list(doc.guides).length} guides instead of ${wanted + 1}`);
        const xs = list(doc.guides).filter((g) => g.direction === constants.Direction.VERTICAL).map((g) => g.coordinate);
        await draw(1, "columns");
        need(list(doc.guides).length === 1, `${list(doc.guides).length} guides left instead of 1`);
        return `${wanted} guides, first at ${xs.slice(1, 3).map((x) => Math.round(x)).join(", ")}`;
      });

      await check("Moved ruler origin", async () => {
        const at = (key, v) => ({ _obj: "set", _target: [{ _property: key }, { _ref: "document", _id: doc.id }], to: v * 65536 });
        await host.modal("LaserGrid self-test", doc.id, () => host.play(at("rulerOriginH", 150), at("rulerOriginV", 90)));
        const { layer, job: j } = await draw(1, "columns");
        const d = drift(layer, j.paths);
        await host.modal("LaserGrid self-test", doc.id, () => host.play(at("rulerOriginH", 0), at("rulerOriginV", 0)));
        need(d < 20, `drawn ${Math.round(d)} px away from its place`);
      });

      await check("Background", async () => {
        const how = await host.fitBackground(target), layer = list(doc.activeLayers)[0], b = layer.boundsNoEffects, r = target.rect;
        need(Math.abs(b.left - r.x) < 2 && Math.abs(b.top - r.y) < 2 && Math.abs(b.right - r.x - r.w) < 2 && Math.abs(b.bottom - r.y - r.h) < 2, "it does not cover the artboard");
        need((await host.readGrids(target))[1], "the grid disappeared");
        return how;
      });

      await check("Detach and remove", async () => {
        await host.releaseGrid(target, 2, "Golden Spiral");
        await host.removeGrid(target, 1);
        const g = await host.readGrids(target);
        need(!g[1] && !g[2], "a grid is still linked to the panel");
      });

      try {
        await host.modal("LaserGrid self-test", null, async () => { await doc.closeWithoutSaving(); });
      } catch (e) {
        lines.push("", "Please close the test document yourself: " + e.message);
      }
    }

    lines.push("", failed ? `${failed} checks failed.` : "All checks passed.");
    return { text: lines.join("\n"), failed };
  }

  LG.selfTest = selfTest;
})(typeof window !== "undefined" ? window : globalThis);
