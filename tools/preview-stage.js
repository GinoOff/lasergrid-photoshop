/* Draws the simulated document on a canvas. */
(function () {
  const mock = window.createMockPhotoshop({ artboardOrigin: true, emptyMask: /emptyMask/.test(location.search) });
  const preview = (window.preview = { mock, entry: null });
  preview.modules = { photoshop: mock.photoshop, uxp: { entrypoints: {
      setup: (e) => { preview.entry = e; },
      getPanel: (id) => ({ menuItems: { getItem: (item) => preview.entry.panels[id].menuItems.find((m) => m.id === item) } }),
    }, host: { version: "simulated" } }, os: { platform: () => "preview" } };
  /* Files live in local storage, so they survive a reload like the real plugin folder. */
  preview.modules.fs = {
    readFileSync(name) { const t = localStorage.getItem("file:" + name); if (t === null) throw new Error("No such file"); return t; },
    writeFileSync(name, text) { localStorage.setItem("file:" + name, text); },
  };

  const canvas = document.getElementById("stage"), ctx = canvas.getContext("2d");

  function trace(subs) {
    ctx.beginPath();
    for (const s of subs) {
      const p = s.points;
      ctx.moveTo(p[0].x, p[0].y);
      const n = s.closed ? p.length : p.length - 1;
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % p.length], c = a.out || a, d = b.in || b;
        ctx.bezierCurveTo(c.x, c.y, d.x, d.y, b.x, b.y);
      }
      if (s.closed) ctx.closePath();
    }
  }

  function paint(layer, k) {
    const _ = layer._;
    if (!_.visible) return;
    if (_.artboard) {
      const r = _.artboard;
      ctx.fillStyle = "#e4e4e4"; ctx.font = `${12 / k}px sans-serif`;
      ctx.fillText(_.name, r.left, r.top - 6 / k);
      ctx.save(); ctx.beginPath(); ctx.rect(r.left, r.top, r.right - r.left, r.bottom - r.top); ctx.clip();
      ctx.fillStyle = "#ffffff"; ctx.fillRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    }
    if (_.layers) _.layers.slice().reverse().forEach((l) => paint(l, k));
    if (_.artboard) ctx.restore();
    if (_.mask) {
      trace(_.mask);
      if (!_.stroke || _.stroke.fill) { ctx.fillStyle = _.fill; ctx.fill("evenodd"); }
      if (_.stroke && _.stroke.on) { ctx.strokeStyle = _.stroke.color; ctx.lineWidth = Math.max(_.stroke.width, 0.8 / k); ctx.stroke(); }
    } else if (_.box) { ctx.fillStyle = _.fill || "#999"; ctx.fillRect(_.box.left, _.box.top, _.box.right - _.box.left, _.box.bottom - _.box.top); }
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const doc = mock.photoshop.app.activeDocument;
    if (doc) {
      const k = Math.min((w - 60) / doc.width, (h - 70) / doc.height);
      ctx.setTransform(k * dpr, 0, 0, k * dpr, ((w - doc.width * k) / 2) * dpr, ((h - doc.height * k) / 2 + 8) * dpr);
      preview.view = { k, x: (w - doc.width * k) / 2, y: (h - doc.height * k) / 2 + 8 };
      doc.layers.slice().reverse().forEach((l) => paint(l, k));
      ctx.lineWidth = 1 / k;
      for (const g of doc._guides) {
        ctx.strokeStyle = g.color || "#4affff";
        ctx.beginPath();
        if (g.direction === "vertical") { ctx.moveTo(g.at, -200); ctx.lineTo(g.at, doc.height + 200); } else { ctx.moveTo(-200, g.at); ctx.lineTo(doc.width + 200, g.at); }
        ctx.stroke();
      }
    }
    requestAnimationFrame(draw);
  }
  draw();

  canvas.addEventListener("click", (e) => {
    const doc = mock.photoshop.app.activeDocument, v = preview.view;
    if (!doc) return;
    const x = (e.offsetX - v.x) / v.k, y = (e.offsetY - v.y) / v.k;
    const hit = doc.artboards.find((b) => { const r = b._.artboard; return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    if (hit) mock.select(hit);
  });
})();
