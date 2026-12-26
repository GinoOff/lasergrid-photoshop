/*
 * Checks the plugin inside the running copy of Photoshop, on a temporary document that is
 * closed without saving. The result is a plain text report that can be pasted into a message.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});

  async function selfTest(host, progress) {
    const { app, imaging, constants } = host.ps;
    const { grids: Grids } = LG;
    const lines = [];
    let failed = 0;

    const version = (() => { try { return require("uxp").host.version; } catch (e) { return app.version || "?"; } })();
    const system = (() => { try { return require("os").platform(); } catch (e) { return "?"; } })();
    lines.push(`Verifica LaserGrid · Photoshop ${version} · ${system}`, "");

    async function check(name, fn) {
      progress(`Verifica: ${name}…`);
      try {
        const detail = await fn();
        lines.push(`ok      ${name}${detail ? " (" + detail + ")" : ""}`);
      } catch (e) {
        failed++;
        lines.push(`ERRORE  ${name}: ${(e && e.message) || e}`);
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
      const image = await host.modal("Verifica LaserGrid", null, () => imaging.getPixels({ documentID: doc.id, layerID: layer.id, targetSize: w > h ? { width: Math.min(400, w) } : { height: Math.min(400, h) } }));
      const d = image.imageData, data = await d.getData();
      let n = 0;
      for (let i = 0; i < data.length; i += d.components) if (d.components < 4 || data[i + 3] > 0) n++;
      const share = n / (data.length / d.components);
      d.dispose();
      return share;
    }

    const own = host.activeDocument();
    let doc = null;

    await check("Nuovo documento", async () => {
      await host.createDocument({ name: "Verifica LaserGrid", w: 1000, h: 1250, ppi: 144 });
      const made = host.activeDocument();
      need(made && (!own || made.id !== own.id), "non è comparso nessun documento");
      doc = made;
      const t = await host.getTarget();
      need(Math.abs(t.rect.w - 1000) < 1 && Math.abs(t.rect.h - 1250) < 1, `misura ${t.rect.w} × ${t.rect.h} invece di 1000 × 1250`);
      return t.kind;
    });

    if (doc) {
      let target = null;
      await check("Nuova tavola da disegno", async () => {
        await host.createArtboard({ name: "Prova", w: 800, h: 1000, ppi: doc.resolution });
        target = await host.getTarget();
        need(target.kind === "artboard", "la tavola nuova non è quella attiva");
        need(Math.abs(target.rect.w - 800) < 1 && Math.abs(target.rect.h - 1000) < 1, `misura ${target.rect.w} × ${target.rect.h} invece di 800 × 1000`);
        return `${target.name}, a ${Math.round(target.rect.x)}, ${Math.round(target.rect.y)}`;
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
        need(g, "la griglia è stata creata ma il pannello non la ritrova");
        need(JSON.stringify(g.data.settings) === JSON.stringify(job.settings), "le impostazioni salvate sono diverse");
        return Object.assign({ job }, g);
      }

      async function checkLayer(g) {
        const { paths } = g.job, n = await host.maskPathCount(g.layer.id), d = drift(g.layer, paths), share = await painted(doc, g.layer);
        need(n === paths.length, `${n} tracciati su ${paths.length}`);
        need(d < 20, `spostata di ${Math.round(d)} px`);
        need(share > 0.002, "non si vede niente");
        need(share < 0.7, "è piena invece che a contorno");
        return `${n} linee su livello`;
      }

      for (const grid of Grids.GRIDS) {
        await check(grid.name, async () => {
          const g = await draw(1, grid.id), wanted = total(g.job.guides), parts = [];
          need(count() === wanted, `${count()} guide invece di ${wanted}`);
          if (wanted) parts.push(`${wanted} guide`);
          if (g.job.paths.length) {
            parts.push(await checkLayer(g));
            need(g.layer.allLocked, "il livello non è bloccato");
          } else need(!g.layer, "c'è un livello di troppo");
          return parts.join(", ");
        });
      }

      await check("Posizione delle guide", async () => {
        const { job } = await draw(1, "columns");
        const xs = list(doc.guides).filter((g) => g.direction === constants.Direction.VERTICAL).map((g) => g.coordinate).sort((a, b) => a - b);
        return `volute ${Math.round(job.guides.v[0])} e ${Math.round(job.guides.v[1])}, lette ${Math.round(xs[0])} e ${Math.round(xs[1])}`;
      });

      await check("Tracciati", async () => {
        const g = await draw(1, "columns", true);
        need(count() === 0, "sono rimaste delle guide");
        need(!g.layer.allLocked, "il livello è bloccato");
        return checkLayer(g);
      });

      await check("Punti pieni", async () => {
        const g = await draw(1, "dots", true);
        need(await painted(doc, g.layer) > 0.002, "non si vede niente");
      });

      await check("Due griglie insieme", async () => {
        await draw(1, "columns");
        await draw(2, "goldenSpiral");
        const g = await host.readGrids(target);
        need(g[1] && g[2], "ne manca una");
        need(g[1].data.settings.grid === "columns", "la prima è stata sostituita");
      });

      await check("Nascondi e mostra", async () => {
        const before = count();
        await host.toggleAll();
        let g = await host.readGrids(target);
        need(g[1] && g[2] && !g[1].visible && !g[2].visible, "una griglia è rimasta visibile");
        need(count() === 0, `${count()} guide sono rimaste`);
        await host.toggleAll();
        g = await host.readGrids(target);
        need(g[1].visible && g[2].visible, "una griglia è rimasta nascosta");
        need(count() === before, `${count()} guide invece di ${before}`);
      });

      await check("Guide dell’utente", async () => {
        await host.modal("Verifica LaserGrid", doc.id, async () => { doc.guides.add(constants.Direction.VERTICAL, 5); });
        await host.removeGrid(target, 1);
        await host.removeGrid(target, 2);
        need(count() === 1, `ne restano ${count()} invece di 1`);
      });

      await check("Origine dei righelli spostata", async () => {
        const at = (key, v) => ({ _obj: "set", _target: [{ _property: key }, { _ref: "document", _id: doc.id }], to: v * 65536 });
        await host.modal("Verifica LaserGrid", doc.id, () => host.play(at("rulerOriginH", 150), at("rulerOriginV", 90)));
        const g = await draw(1, "concentric"), d = drift(g.layer, g.job.paths);
        await host.modal("Verifica LaserGrid", doc.id, () => host.play(at("rulerOriginH", 0), at("rulerOriginV", 0)));
        need(d < 20, `griglia spostata di ${Math.round(d)} px`);
      });

      await check("Sfondo", async () => {
        const how = await host.fitBackground(target), layer = list(doc.activeLayers)[0], b = layer.boundsNoEffects, r = target.rect;
        need(Math.abs(b.left - r.x) < 2 && Math.abs(b.top - r.y) < 2 && Math.abs(b.right - r.x - r.w) < 2 && Math.abs(b.bottom - r.y - r.h) < 2, "non copre la tavola");
        need((await host.readGrids(target))[1], "la griglia è sparita");
        return how;
      });

      await check("Impostazioni nel documento", async () => {
        const [r] = await host.play({ _obj: "get", _target: [{ _property: "XMPMetadataAsUTF8" }, { _ref: "document", _id: doc.id }] });
        need(LG.host.fromXmp(r.XMPMetadataAsUTF8), "Photoshop non le ha conservate: le griglie si scollegano quando chiudi il file");
      });

      await check("Stacca", async () => {
        await host.releaseGrid(target, 1, "Prova");
        need(!(await host.readGrids(target))[1], "la griglia è ancora collegata al pannello");
      });

      try {
        await host.modal("Verifica LaserGrid", null, async () => { await doc.closeWithoutSaving(); });
      } catch (e) {
        lines.push("", "Chiudi tu il documento di prova: " + e.message);
      }
    }

    lines.push("", failed ? `Controlli falliti: ${failed}.` : "Tutti i controlli superati.");
    return { text: lines.join("\n"), failed };
  }

  LG.selfTest = selfTest;
})(typeof window !== "undefined" ? window : globalThis);
