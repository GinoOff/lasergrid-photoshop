/*
 * Checks the plugin inside the running copy of Photoshop, on a temporary document that is
 * closed without saving. The result is a plain text report that can be pasted into a message.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  async function selfTest(host, progress) {
    const { t } = LG.i18n;
    const { app, imaging, constants } = host.ps;
    const { grids: Grids } = LG;
    const lines = [];
    let failed = 0;

    const version = (() => { try { return require("uxp").host.version; } catch (e) { return app.version || "?"; } })();
    const system = (() => { try { return require("os").platform(); } catch (e) { return "?"; } })();
    lines.push(`Keyline self-test · Photoshop ${version} · ${system}`, "");

    async function check(name, fn) {
      progress(`${t("Self-test")}: ${name}…`);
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

    /* How far the drawn layer is from where its paths should be, in pixels. */
    function drift(layer, paths) {
      const b = layer.boundsNoEffects, w = LG.host.boxOf(paths);
      return Math.max(Math.abs(b.left + b.right - w.left - w.right), Math.abs(b.top + b.bottom - w.top - w.bottom)) / 2;
    }

    async function painted(doc, layer) {
      const b = layer.boundsNoEffects, w = b.right - b.left, h = b.bottom - b.top;
      const image = await host.modal("Keyline self-test", null, () => imaging.getPixels({ documentID: doc.id, layerID: layer.id, targetSize: w > h ? { width: Math.min(400, w) } : { height: Math.min(400, h) } }));
      const d = image.imageData, data = await d.getData();
      let n = 0;
      for (let i = 0; i < data.length; i += d.components) if (d.components < 4 || data[i + 3] > 0) n++;
      const share = n / (data.length / d.components);
      d.dispose();
      return share;
    }

    const own = host.activeDocument();
    let doc = null;

    await check("New document", async () => {
      await host.createDocument({ name: "Keyline self-test", w: 1000, h: 1250, ppi: 144 });
      const made = host.activeDocument();
      need(made && (!own || made.id !== own.id), "no document appeared");
      doc = made;
      const { rect, kind } = await host.getTarget();
      need(Math.abs(rect.w - 1000) < 1 && Math.abs(rect.h - 1250) < 1, `size is ${rect.w} × ${rect.h} instead of 1000 × 1250`);
      return kind;
    });

    if (doc) {
      let target = null;
      await check("New artboard", async () => {
        await host.createArtboard({ name: "Test", w: 800, h: 1000, ppi: doc.resolution });
        target = await host.getTarget();
        need(target.kind === "artboard", "the new artboard is not the active one");
        need(Math.abs(target.rect.w - 800) < 1 && Math.abs(target.rect.h - 1000) < 1, `size is ${target.rect.w} × ${target.rect.h} instead of 800 × 1000`);
        return `${target.name}, at ${Math.round(target.rect.x)}, ${Math.round(target.rect.y)}`;
      });
      target = target || await host.getTarget();

      const count = () => list(doc.guides).length;
      const total = (g) => g.v.length + g.h.length;

      async function draw(slot, id, strokes) {
        const params = Grids.defaults(id, target.rect, "px", target.ppi), plan = Grids.plan(id, target.rect, params, "px", target.ppi);
        const job = {
          slot, title: Grids.byId[id].name, paths: strokes ? plan.paths : plan.drawn, guides: strokes ? null : plan.guides, locked: !strokes,
          settings: { grid: id, unit: "px", params, strokes: !!strokes },
          style: { color: slot === 2 ? "#ff8a1f" : "#00e5ff", weight: 2, filled: !!(strokes && Grids.byId[id].dots) },
        };
        await host.drawGrid(target, job);
        const g = (await host.readGrids(target))[slot];
        need(g, "the grid was made but the panel cannot find it");
        need(JSON.stringify(g.data.settings) === JSON.stringify(job.settings), "the saved settings are different");
        return Object.assign({ job }, g);
      }

      async function checkLayer(g) {
        const { paths } = g.job, n = await host.maskPathCount(g.layer.id), d = drift(g.layer, paths), share = await painted(doc, g.layer);
        need(n === paths.length, `${n} of ${paths.length} paths`);
        need(d < 20, `${Math.round(d)} px out of place`);
        need(share > 0.002, "nothing is painted");
        need(share < 0.7, "it is filled instead of outlined");
        return `${n} lines on a layer`;
      }

      for (const grid of Grids.GRIDS) {
        await check(t(grid.name), async () => {
          const g = await draw(1, grid.id), wanted = total(g.job.guides), parts = [];
          need(count() === wanted, `${count()} guides instead of ${wanted}`);
          if (wanted) parts.push(`${wanted} guides`);
          if (g.job.paths.length) {
            parts.push(await checkLayer(g));
            need(g.layer.allLocked, "the layer is not locked");
          } else need(!g.layer, "there is a layer that should not be there");
          return parts.join(", ");
        });
      }

      await check("Guide positions", async () => {
        const { job } = await draw(1, "columns");
        const xs = list(doc.guides).filter((g) => g.direction === constants.Direction.VERTICAL).map((g) => g.coordinate).sort((a, b) => a - b);
        return `wanted ${Math.round(job.guides.v[0])} and ${Math.round(job.guides.v[1])}, read ${Math.round(xs[0])} and ${Math.round(xs[1])}`;
      });

      await check("Strokes", async () => {
        const g = await draw(1, "columns", true);
        need(count() === 0, "some guides are left");
        need(!g.layer.allLocked, "the layer is locked");
        return checkLayer(g);
      });

      await check("Filled dots", async () => {
        const g = await draw(1, "dots", true);
        need(await painted(doc, g.layer) > 0.002, "nothing is painted");
      });

      await check("Two grids at once", async () => {
        await draw(1, "columns");
        await draw(2, "goldenSpiral");
        const g = await host.readGrids(target);
        need(g[1] && g[2], "one is missing");
        need(g[1].data.settings.grid === "columns", "the first one was replaced");
      });

      await check("Hide and show", async () => {
        const before = count();
        await host.toggleAll();
        let g = await host.readGrids(target);
        need(g[1] && g[2] && !g[1].visible && !g[2].visible, "a grid stayed visible");
        need(count() === 0, `${count()} guides are left`);
        await host.toggleAll();
        g = await host.readGrids(target);
        need(g[1].visible && g[2].visible, "a grid stayed hidden");
        need(count() === before, `${count()} guides instead of ${before}`);
      });

      await check("The user's own guides", async () => {
        await host.modal("Keyline self-test", doc.id, async () => { doc.guides.add(constants.Direction.VERTICAL, 5); });
        await host.removeGrid(target, 1);
        await host.removeGrid(target, 2);
        need(count() === 1, `${count()} are left instead of 1`);
      });

      await check("Moved ruler origin", async () => {
        const at = (key, v) => ({ _obj: "set", _target: [{ _property: key }, { _ref: "document", _id: doc.id }], to: v * 65536 });
        await host.modal("Keyline self-test", doc.id, () => host.play(at("rulerOriginH", 150), at("rulerOriginV", 90)));
        const g = await draw(1, "concentric"), d = drift(g.layer, g.job.paths);
        await host.modal("Keyline self-test", doc.id, () => host.play(at("rulerOriginH", 0), at("rulerOriginV", 0)));
        need(d < 20, `grid ${Math.round(d)} px out of place`);
      });

      await check("Background", async () => {
        const how = await host.fitBackground(target), layer = list(doc.activeLayers)[0], b = layer.boundsNoEffects, r = target.rect;
        need(Math.abs(b.left - r.x) < 2 && Math.abs(b.top - r.y) < 2 && Math.abs(b.right - r.x - r.w) < 2 && Math.abs(b.bottom - r.y - r.h) < 2, "it does not cover the artboard");
        need((await host.readGrids(target))[1], "the grid is gone");
        return how;
      });

      await check("Settings in the document", async () => {
        const [r] = await host.play({ _obj: "get", _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "document", _id: doc.id }] });
        need(LG.host.fromXmp(r.XMPMetadataAsUTF8), "Photoshop did not keep them, so grids lose their link when the file is closed");
      });

      await check("Detach", async () => {
        await host.releaseGrid(target, 1, "Test");
        need(!(await host.readGrids(target))[1], "the grid is still linked to the panel");
      });

      try {
        await host.modal("Keyline self-test", null, async () => { await doc.closeWithoutSaving(); });
      } catch (e) {
        lines.push("", "Please close the test document yourself: " + e.message);
      }
    }

    lines.push("", failed ? `${failed} checks failed.` : "All checks passed.");
    return { text: lines.join("\n"), failed };
  }

  LG.selfTest = selfTest;
})(typeof window !== "undefined" ? window : globalThis);
