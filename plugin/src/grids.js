/*
 * The 28 grid systems: the fields each one shows, its starting values and how it is drawn.
 *
 * Field types:
 *   int, num   a number
 *   len        a length in the panel's unit
 *   pair       a length that can be split in two: { linked, a, b }
 *   select     one of `options` [[value, label], ...]
 *   list       proportions typed as "1, 2, 1"
 *   bento      the tile editor
 *
 * Grids with curves or slanted lines also say where their guides go: `keys` names the points
 * they pass through (see keyPoints), `keyParams` changes the settings used to find them.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const G = LG.geometry, B = LG.bento, U = LG.units;
  const { EPS, PHI, line, rect } = G;

  const MAX_PATHS = 1500;
  const MAX_DOTS = 1000;
  const MAX_GUIDES = 400;

  const int = (key, label, min, max) => ({ type: "int", key, label, min, max, step: 1 });
  const num = (key, label, min, max, step) => ({ type: "num", key, label, min, max, step });
  const len = (key, label, min) => ({ type: "len", key, label, min: min || 0 });
  const select = (key, label, options) => ({ type: "select", key, label, options });
  const list = (key, label) => ({ type: "list", key, label });
  const MARGIN = { type: "pair", key: "margin", label: "Margine", a: "Sopra e sotto", b: "Ai lati", min: 0 };
  const GUTTERS = { type: "pair", key: "gutter", label: "Spazio", a: "Tra colonne", b: "Tra righe", min: 0 };

  /* Starting lengths are given for a 1080 px wide artboard and scaled to the real one. */
  const L = (px) => ({ px });
  const P = (px) => ({ px, pair: true });

  /* The area left inside the margins. */
  function inside(area, margin) {
    const r = { x: area.x + margin.b, y: area.y + margin.a, w: area.w - 2 * margin.b, h: area.h - 2 * margin.a };
    if (r.w <= 1 || r.h <= 1) throw new Error("I margini non lasciano spazio alla griglia.");
    return r;
  }

  /* Splits a length into parts of the given weights with gaps between: [{ at, size }]. */
  function divide(start, length, weights, gap) {
    const free = length - gap * (weights.length - 1);
    const sum = weights.reduce((a, b) => a + b, 0);
    if (free / length <= 0.001 || !(sum > 0)) throw new Error("Gli spazi non lasciano posto alla griglia.");
    let at = start;
    return weights.map((w) => {
      const part = { at, size: (free * w) / sum };
      at += part.size + gap;
      return part;
    });
  }

  const equal = (n) => Array.from({ length: n }, () => 1);
  const edges = (parts) => G.unique(parts.reduce((o, p) => o.concat([p.at, p.at + p.size]), []));
  const verticals = (r, xs) => xs.map((x) => line(x, r.y, x, r.y + r.h));
  const horizontals = (r, ys) => ys.map((y) => line(r.x, y, r.x + r.w, y));
  const columnCells = (r, parts) => parts.map((c) => ({ x: c.at, y: r.y, w: c.size, h: r.h }));

  /* Positions strictly between the ends when a length is split by weights. */
  function between(start, length, weights) {
    return divide(start, length, weights, 0).slice(1).map((p) => p.at);
  }

  function ratioRect(r, ratio) {
    const w = Math.min(r.w, r.h * ratio), h = w / ratio;
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
  }

  const diagonals = (r) => [line(r.x, r.y, r.x + r.w, r.y + r.h), line(r.x, r.y + r.h, r.x + r.w, r.y)];

  const RATIOS = {
    root2: ["Radice di 2", Math.SQRT2], root3: ["Radice di 3", Math.sqrt(3)], root4: ["Radice di 4", 2], root5: ["Radice di 5", Math.sqrt(5)],
    golden: ["Aurea", PHI], "1:1": ["1:1", 1], "5:4": ["5:4", 5 / 4], "4:3": ["4:3", 4 / 3], "3:2": ["3:2", 3 / 2],
    "16:9": ["16:9", 16 / 9], "2:1": ["2:1", 2], "21:9": ["21:9", 21 / 9],
  };

  const GRIDS = [
    {
      id: "columns", name: "Colonne",
      fields: [int("columns", "Colonne", 1, 100), len("gutter", "Spazio"), MARGIN],
      start: () => ({ columns: 6, gutter: L(25), margin: P(20) }),
      build(area, p) {
        const r = inside(area, p.margin);
        return G.cells(columnCells(r, divide(r.x, r.w, equal(p.columns), p.gutter)), p.gutter);
      },
    },
    {
      id: "modular", name: "Modulare",
      fields: [int("columns", "Colonne", 1, 100), int("rows", "Righe", 1, 100), MARGIN, GUTTERS,
        select("style", "Stile", [["lines", "Linee"], ["modules", "Moduli"]])],
      start: () => ({ columns: 5, rows: 5, margin: P(30), gutter: P(22), style: "lines" }),
      build(area, p) {
        const r = inside(area, p.margin);
        const cols = divide(r.x, r.w, equal(p.columns), p.gutter.a), rows = divide(r.y, r.h, equal(p.rows), p.gutter.b);
        if (p.style === "lines") return verticals(r, edges(cols)).concat(horizontals(r, edges(rows)));
        const rects = [];
        for (const y of rows) for (const x of cols) rects.push({ x: x.at, y: y.at, w: x.size, h: y.size });
        return G.cells(rects, Math.min(p.gutter.a, p.gutter.b));
      },
    },
    {
      id: "concentric", keys: "vertices", center: (p) => p.origin === "center", name: "Concentrica",
      fields: [int("circles", "Cerchi", 1, 200), MARGIN, select("origin", "Origine", [
        ["center", "Centro"], ["top", "In alto"], ["right", "A destra"], ["bottom", "In basso"], ["left", "A sinistra"],
        ["tl", "Alto sinistra"], ["tr", "Alto destra"], ["br", "Basso destra"], ["bl", "Basso sinistra"]])],
      start: () => ({ circles: 8, margin: P(0), origin: "center" }),
      build(area, p) {
        const r = inside(area, p.margin), q = Math.PI / 2;
        const x0 = r.x, x1 = r.x + r.w, y0 = r.y, y1 = r.y + r.h, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        const corner = Math.min(r.w, r.h), flat = Math.min(r.w / 2, r.h), side = Math.min(r.w, r.h / 2);
        const [cx, cy, R, a0, a1] = {
          center: [mx, my, Math.min(r.w, r.h) / 2, 0, 4 * q],
          top: [mx, y0, flat, 0, 2 * q], bottom: [mx, y1, flat, 2 * q, 4 * q],
          left: [x0, my, side, -q, q], right: [x1, my, side, q, 3 * q],
          tl: [x0, y0, corner, 0, q], tr: [x1, y0, corner, q, 2 * q],
          br: [x1, y1, corner, 2 * q, 3 * q], bl: [x0, y1, corner, 3 * q, 4 * q],
        }[p.origin];
        return equal(p.circles).map((_, i) => {
          const rad = (R * (i + 1)) / p.circles;
          return p.origin === "center" ? G.circle(cx, cy, rad) : G.arc(cx, cy, rad, a0, a1);
        });
      },
    },
    {
      id: "radial", keys: "both", center: () => true, name: "Radiale",
      fields: [int("rays", "Raggi", 2, 360), num("angle", "Angolo (°)", -360, 360, 1), MARGIN],
      start: () => ({ rays: 12, angle: 0, margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin), cx = r.x + r.w / 2, cy = r.y + r.h / 2, a0 = (p.angle * Math.PI) / 180;
        const reach = Math.hypot(r.w, r.h);
        const ray = (a) => G.polyline(G.clipSegment(cx, cy, cx + reach * Math.cos(a), cy + reach * Math.sin(a), r));
        /* Opposite rays are one straight line through the centre. */
        if (p.rays % 2 === 0) return equal(p.rays / 2).map((_, i) => G.lineAcross(cx, cy, a0 + (i * 2 * Math.PI) / p.rays, r));
        return equal(p.rays).map((_, i) => ray(a0 + (i * 2 * Math.PI) / p.rays));
      },
    },
    {
      id: "armature", keys: "both", center: () => true, name: "Armatura del rettangolo",
      fields: [MARGIN],
      start: () => ({ margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        const x0 = r.x, x1 = r.x + r.w, y0 = r.y, y1 = r.y + r.h, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        return diagonals(r).concat([
          line(x0, y0, x1, my), line(x0, y0, mx, y1), line(x1, y0, x0, my), line(x1, y0, mx, y1),
          line(x0, y1, mx, y0), line(x0, y1, x1, my), line(x1, y1, mx, y0), line(x1, y1, x0, my),
        ]);
      },
    },
    {
      id: "goldenFrames", name: "Cornici auree",
      fields: [int("frames", "Cornici", 1, 20), MARGIN],
      start: () => ({ frames: 6, margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        return equal(p.frames).map((_, i) => {
          const k = Math.pow(PHI, -i), w = r.w * k, h = r.h * k;
          return rect({ x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h });
        });
      },
    },
    {
      id: "bento", name: "Bento",
      fields: [int("columns", "Colonne", 1, 16), int("rows", "Righe", 1, 16), MARGIN, GUTTERS, len("radius", "Raggio"),
        { type: "bento", key: "tiles", label: "Disposizione" }],
      start: () => ({ columns: 4, rows: 4, margin: P(40), gutter: P(24), radius: 0, tiles: B.START.map((t) => Object.assign({}, t)) }),
      build(area, p) {
        const r = inside(area, p.margin);
        const cols = divide(r.x, r.w, equal(p.columns), p.gutter.a), rows = divide(r.y, r.h, equal(p.rows), p.gutter.b);
        const rects = B.normalize(p.tiles, p.columns, p.rows).map((t) => {
          const a = cols[t.c], b = cols[t.c + t.cs - 1], c = rows[t.r], d = rows[t.r + t.rs - 1];
          return { x: a.at, y: c.at, w: b.at + b.size - a.at, h: d.at + d.size - c.at };
        });
        return G.cells(rects, Math.min(p.gutter.a, p.gutter.b), p.radius);
      },
    },
    {
      id: "hierarchical", name: "Gerarchica",
      fields: [list("rows", "Proporzioni righe"), len("gutter", "Spazio"), MARGIN],
      start: () => ({ rows: [1, 6, 1, 2], gutter: L(25), margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        return G.cells(divide(r.y, r.h, p.rows, p.gutter).map((b) => ({ x: r.x, y: b.at, w: r.w, h: b.size })), p.gutter);
      },
    },
    {
      id: "asymmetrical", name: "Colonne asimmetriche",
      fields: [list("columns", "Proporzioni colonne"), len("gutter", "Spazio"), MARGIN],
      start: () => ({ columns: [1, 2, 1], gutter: L(25), margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        return G.cells(columnCells(r, divide(r.x, r.w, p.columns, p.gutter)), p.gutter);
      },
    },
    {
      id: "compound", name: "Colonne composte",
      fields: [int("first", "Colonne 1", 1, 60), int("second", "Colonne 2", 1, 60), len("gutter", "Spazio"), MARGIN],
      start: () => ({ first: 3, second: 4, gutter: 0, margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        const xs = edges(divide(r.x, r.w, equal(p.first), p.gutter).concat(divide(r.x, r.w, equal(p.second), p.gutter)));
        return verticals(r, xs).concat(horizontals(r, [r.y, r.y + r.h]));
      },
    },
    {
      id: "manuscript", name: "Manoscritto",
      fields: [len("top", "Sopra"), len("bottom", "Sotto"), len("left", "Sinistra"), len("right", "Destra")],
      start: () => ({ top: L(60), bottom: L(60), left: L(60), right: L(60) }),
      build(area, p) {
        const r = { x: area.x + p.left, y: area.y + p.top, w: area.w - p.left - p.right, h: area.h - p.top - p.bottom };
        if (r.w <= 1 || r.h <= 1) throw new Error("I margini non lasciano spazio alla griglia.");
        return [rect(r)];
      },
    },
    {
      id: "headerFooter", name: "Testata e piede",
      fields: [int("columns", "Colonne", 1, 60), len("header", "Testata"), len("footer", "Piede"), len("gutter", "Spazio"), MARGIN],
      start: () => ({ columns: 6, header: L(160), footer: L(110), gutter: L(25), margin: P(20) }),
      build(area, p) {
        const r = inside(area, p.margin), g = p.gutter;
        const top = p.header > 0 ? p.header + g : 0, bottom = p.footer > 0 ? p.footer + g : 0;
        const body = { x: r.x, y: r.y + top, w: r.w, h: r.h - top - bottom };
        if (body.h <= 1) throw new Error("Testata e piede non lasciano spazio alle colonne.");
        const rects = columnCells(body, divide(body.x, body.w, equal(p.columns), g));
        if (p.header > 0) rects.unshift({ x: r.x, y: r.y, w: r.w, h: p.header });
        if (p.footer > 0) rects.push({ x: r.x, y: r.y + r.h - p.footer, w: r.w, h: p.footer });
        return G.cells(rects, g);
      },
    },
    {
      id: "baseline", name: "Linee di base",
      fields: [len("leading", "Interlinea", 0.01), MARGIN],
      start: () => ({ leading: L(62), margin: P(22) }),
      build(area, p) {
        const r = inside(area, p.margin), n = Math.floor(r.h / p.leading + 1e-6) + 1;
        limit(n);
        return horizontals(r, equal(n).map((_, i) => r.y + i * p.leading));
      },
    },
    {
      id: "spread", name: "Doppia pagina",
      fields: [int("columns", "Colonne/pag.", 1, 40), len("gutter", "Spazio"), len("inner", "Interno"),
        { type: "pair", key: "margin", label: "Esterno", a: "Sopra e sotto", b: "Esterno", min: 0 }],
      start: () => ({ columns: 6, gutter: L(20), inner: L(40), margin: P(50) }),
      build(area, p) {
        const half = area.w / 2, m = p.margin, w = half - m.b - p.inner, h = area.h - 2 * m.a;
        if (w <= 1 || h <= 1) throw new Error("I margini non lasciano spazio alla griglia.");
        const page = (x) => columnCells({ x, y: area.y + m.a, w, h }, divide(x, w, equal(p.columns), p.gutter));
        const left = page(area.x + m.b), right = page(area.x + half + p.inner);
        const spine = line(area.x + half, area.y, area.x + half, area.y + area.h);
        return G.cells(left, p.gutter).concat([spine], G.cells(right, p.gutter));
      },
    },
    {
      id: "thirds", name: "Regola dei terzi",
      fields: [MARGIN],
      start: () => ({ margin: P(0) }),
      build: (area, p) => evenSplit(inside(area, p.margin), 3),
    },
    {
      id: "goldenSection", name: "Sezione aurea",
      fields: [MARGIN],
      start: () => ({ margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin), k = 1 / PHI;
        return verticals(r, [r.x + r.w * (1 - k), r.x + r.w * k]).concat(horizontals(r, [r.y + r.h * (1 - k), r.y + r.h * k]));
      },
    },
    {
      id: "goldenSpiral", keys: "vertices", name: "Spirale aurea",
      fields: [int("turns", "Quadrati", 2, 16), select("orientation", "Orientamento", [["auto", "Automatico"], ["landscape", "Orizzontale"], ["portrait", "Verticale"]]),
        select("flip", "Rifletti", [["none", "No"], ["h", "Orizzontale"], ["v", "Verticale"], ["both", "Entrambi"]]), MARGIN],
      start: () => ({ turns: 8, orientation: "auto", flip: "none", margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        const portrait = p.orientation === "portrait" || (p.orientation === "auto" && r.h > r.w);
        const box = ratioRect(r, portrait ? 1 / PHI : PHI);
        return goldenSpiral(box, p.turns, portrait, p.flip);
      },
    },
    {
      id: "fibonacci", name: "Fibonacci",
      fields: [int("divisions", "Divisioni", 2, 16), select("direction", "Direzione", [["v", "Colonne"], ["h", "Righe"], ["both", "Entrambe"]]),
        select("from", "Inizio", [["start", "Sinistra / alto"], ["end", "Destra / basso"]]), MARGIN],
      start: () => ({ divisions: 6, direction: "v", from: "start", margin: P(0) }),
      build(area, p) {
        const f = [1, 1];
        while (f.length < p.divisions) f.push(f[f.length - 1] + f[f.length - 2]);
        return weightedSplit(inside(area, p.margin), p.from === "end" ? f.slice().reverse() : f, p.direction);
      },
    },
    {
      id: "fifths", name: "Regola dei quinti",
      fields: [MARGIN],
      start: () => ({ margin: P(0) }),
      build: (area, p) => evenSplit(inside(area, p.margin), 5),
    },
    {
      id: "ratioFrame", keys: "both", name: "Cornice in proporzione",
      fields: [select("ratio", "Proporzione", Object.keys(RATIOS).map((k) => [k, RATIOS[k][0]])),
        select("orientation", "Orientamento", [["landscape", "Orizzontale"], ["portrait", "Verticale"]]), MARGIN],
      start: () => ({ ratio: "root2", orientation: "landscape", margin: P(0) }),
      build(area, p) {
        const k = RATIOS[p.ratio][1], box = ratioRect(inside(area, p.margin), p.orientation === "portrait" ? 1 / k : k);
        return [rect(box)].concat(diagonals(box));
      },
    },
    {
      id: "villard", keys: "both", name: "Diagramma di Villard",
      fields: [int("divisions", "Divisioni", 2, 40), MARGIN],
      start: () => ({ divisions: 4, margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin), w = equal(p.divisions);
        return verticals(r, between(r.x, r.w, w)).concat(horizontals(r, between(r.y, r.h, w)), diagonals(r));
      },
    },
    {
      id: "dots", name: "Griglia di punti", dots: true, keys: "centers",
      fields: [int("columns", "Colonne", 1, 200), int("rows", "Righe", 1, 200), len("size", "Punto", 0.1), MARGIN],
      start(area) {
        /* About 400 dots, spaced as evenly as whole rows and columns allow. */
        const columns = Math.min(40, Math.max(4, Math.round(Math.sqrt((400 * area.w) / area.h))));
        return { columns, rows: Math.min(100, Math.max(4, Math.round(400 / columns))), size: L(10), margin: P(0) };
      },
      note: (p) => `${p.columns * p.rows} punti · Massimo ${MAX_DOTS}.`,
      build(area, p) {
        if (p.columns * p.rows > MAX_DOTS) throw new Error(`Troppi punti: ${p.columns * p.rows}, il massimo è ${MAX_DOTS}.`);
        const r = inside(area, p.margin), dx = r.w / p.columns, dy = r.h / p.rows;
        if (p.size >= Math.min(dx, dy)) throw new Error("I punti sono più grandi della distanza tra loro.");
        const out = [];
        for (let j = 0; j < p.rows; j++) {
          for (let i = 0; i < p.columns; i++) out.push(G.circle(r.x + (i + 0.5) * dx, r.y + (j + 0.5) * dy, p.size / 2));
        }
        return out;
      },
    },
    {
      id: "isometric", keys: "crossings", name: "Isometrica",
      fields: [len("spacing", "Distanza", 0.1), MARGIN],
      start: () => ({ spacing: L(74), margin: P(0) }),
      build: (area, p) => families(inside(area, p.margin), [90, 30, -30], p.spacing),
    },
    {
      id: "triangular", keys: "crossings", name: "Triangolare",
      fields: [len("spacing", "Distanza", 0.1), MARGIN],
      start: () => ({ spacing: L(74), margin: P(0) }),
      build: (area, p) => families(inside(area, p.margin), [0, 60, -60], p.spacing),
    },
    {
      id: "hexagonal", keys: "vertices", name: "Esagonale",
      fields: [len("size", "Misura", 0.1), select("direction", "Direzione", [["flat", "Lato in alto"], ["pointy", "Punta in alto"]]), MARGIN],
      start: () => ({ size: L(120), direction: "flat", margin: P(0) }),
      build: (area, p) => hexagons(inside(area, p.margin), p.size / 2, p.direction === "pointy"),
    },
    {
      id: "diagonal", keys: "crossings", keyParams: (p) => (p.direction === "both" ? { gutter: 0 } : null), name: "Diagonale",
      fields: [num("angle", "Angolo (°)", 1, 89, 1), len("spacing", "Distanza", 0.1), len("gutter", "Spazio"),
        select("direction", "Direzione", [["both", "Entrambe"], ["right", "Salente /"], ["left", "Discendente \\"]]), MARGIN],
      start: () => ({ angle: 45, spacing: L(240), gutter: L(24), direction: "both", margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin);
        if (p.gutter >= p.spacing) throw new Error("Lo spazio deve essere minore della distanza.");
        const angles = { both: [-p.angle, p.angle], right: [-p.angle], left: [p.angle] }[p.direction];
        return families(r, angles, p.spacing, p.gutter);
      },
    },
    {
      id: "progressive", name: "Progressiva",
      fields: [int("divisions", "Divisioni", 2, 40), num("growth", "Crescita", 1, 3, 0.05), select("direction", "Direzione", [["both", "Entrambe"], ["v", "Colonne"], ["h", "Righe"]]), MARGIN],
      start: () => ({ divisions: 8, growth: 1.3, direction: "both", margin: P(0) }),
      build: (area, p) => weightedSplit(inside(area, p.margin), equal(p.divisions).map((_, i) => Math.pow(p.growth, i)), p.direction),
    },
    {
      id: "dynamicSymmetry", keys: "both", name: "Simmetria dinamica",
      fields: [select("diagonal", "Diagonale", [["left", "Sinistra"], ["right", "Destra"], ["both", "Entrambe"]]), MARGIN],
      start: () => ({ diagonal: "left", margin: P(0) }),
      build(area, p) {
        const r = inside(area, p.margin), a = Math.atan2(r.h, r.w), q = Math.PI / 2;
        const x1 = r.x + r.w, y1 = r.y + r.h, [down, up] = diagonals(r);
        /* Each diagonal with its reciprocals: the lines from the other two corners that meet it at 90°. */
        const left = [up, G.lineAcross(r.x, r.y, q - a, r), G.lineAcross(x1, y1, q - a, r)];
        const right = [down, G.lineAcross(x1, r.y, a - q, r), G.lineAcross(r.x, y1, a - q, r)];
        return p.diagonal === "left" ? left : p.diagonal === "right" ? right : left.concat(right);
      },
    },
  ];

  function limit(count) {
    if (count > MAX_PATHS) throw new Error(`Troppo fitta: ${Math.round(count)} tracciati, il massimo è ${MAX_PATHS}.`);
  }

  function evenSplit(r, n) {
    return [rect(r)].concat(weightedSplit(r, equal(n), "both"));
  }

  function weightedSplit(r, weights, direction) {
    const v = direction === "h" ? [] : verticals(r, between(r.x, r.w, weights));
    const h = direction === "v" ? [] : horizontals(r, between(r.y, r.h, weights));
    return v.concat(h);
  }

  function families(r, degrees, spacing, gutter) {
    limit((degrees.length * Math.hypot(r.w, r.h)) / spacing);
    return degrees.reduce((out, d) => out.concat(G.lineFamily(r, (d * Math.PI) / 180, spacing, gutter || 0)), []);
  }

  /*
   * Honeycomb with one cell centred in r and `a` the side length. The slanted sides between
   * two columns join into one zigzag, so each side is drawn once.
   */
  function hexagons(r, a, pointy) {
    const turn = (q) => (pointy ? { x: q.y, y: q.x } : q);
    const box = pointy ? { x: r.y, y: r.x, w: r.h, h: r.w } : r;
    const h = Math.sqrt(3) * a, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const cols = Math.ceil(box.w / 2 / (1.5 * a)) + 1, rows = Math.ceil(box.h / 2 / h) + 1;
    limit(((box.w / (1.5 * a)) * box.h) / h);
    const out = [];
    for (let i = -cols; i <= cols; i++) {
      const x = cx + i * 1.5 * a, y = cy + (Math.abs(i) % 2 ? h / 2 : 0);
      const zigzag = [];
      for (let k = -2 * rows - 2; k <= 2 * rows + 2; k++) zigzag.push({ x: x + (k % 2 === 0 ? a : a / 2), y: y + (k * h) / 2 });
      out.push(...G.clipPolyline(zigzag, box));
      for (let k = -rows - 1; k <= rows + 1; k++) {
        const s = G.clipSegment(x - a / 2, y + (k + 0.5) * h, x + a / 2, y + (k + 0.5) * h, box);
        if (s) out.push(G.polyline(s));
      }
    }
    limit(out.length);
    return out.map((path) => ({ closed: false, pts: path.pts.map(turn) }));
  }

  /* Squares cut from a golden rectangle, left, top, right, bottom in turn, with the spiral as one path. */
  function goldenSpiral(box, squares, portrait, flip) {
    /* Worked out in a landscape box, then turned and mirrored into place. */
    const W = portrait ? box.h : box.w, H = portrait ? box.w : box.h, q = Math.PI / 2;
    const cuts = [], curve = [];
    let x = 0, y = 0, w = W, h = H;
    for (let i = 0; i < squares; i++) {
      const s = Math.min(w, h), side = i % 4;
      const [cx, cy, a0] = [
        [x + s, y + s, 2 * q], [x, y + s, 3 * q], [x + w - s, y, 0], [x + s, y + h - s, q],
      ][side];
      const arc = G.arcPoints(cx, cy, s, a0, a0 + q);
      if (curve.length) {
        curve[curve.length - 1].out = arc[0].out;
        curve.push(arc[1]);
      } else curve.push(...arc);
      if (side === 0) { x += s; w -= s; cuts.push(line(x, y, x, y + h)); }
      else if (side === 1) { y += s; h -= s; cuts.push(line(x, y, x + w, y)); }
      else if (side === 2) { w -= s; cuts.push(line(x + w, y, x + w, y + h)); }
      else { h -= s; cuts.push(line(x, y + h, x + w, y + h)); }
    }
    cuts.pop();
    const mx = flip === "h" || flip === "both", my = flip === "v" || flip === "both";
    const place = (o) => {
      const u = portrait ? o.y : o.x, v = portrait ? o.x : o.y;
      return { x: box.x + (mx ? box.w - u : u), y: box.y + (my ? box.h - v : v) };
    };
    const move = (path) => ({
      closed: path.closed,
      pts: path.pts.map((o) => {
        const n = place(o);
        if (o.in) n.in = place(o.in);
        if (o.out) n.out = place(o.out);
        if (o.smooth) n.smooth = true;
        return n;
      }),
    });
    return [rect(box)].concat(cuts.map(move), [move(G.polyline(curve))]);
  }

  const byId = {};
  GRIDS.forEach((g) => { byId[g.id] = g; });

  /* ---------- parameters ---------- */

  /* Starting values for a grid on this area, in the given unit. */
  function defaults(id, area, unit, ppi) {
    const start = byId[id].start(area), scale = Math.min(area.w, area.h) / 1080, out = {};
    for (const key of Object.keys(start)) {
      const v = start[key];
      if (v && v.px !== undefined) {
        const n = v.px > 0 ? U.tidy(v.px * scale, unit, ppi) : 0;
        out[key] = v.pair ? { linked: true, a: n, b: n } : n;
      } else out[key] = v;
    }
    return out;
  }

  function parseList(text) {
    const n = String(text).split(/[\s,;:]+/).filter(Boolean).map(Number);
    return n.length && n.length <= 60 && n.every((v) => isFinite(v) && v > 0) ? n : null;
  }

  /* Returns safe values for every field, falling back to the defaults where something is missing or wrong. */
  function sanitize(id, params, fallback) {
    const out = {}, p = params || {};
    const number = (v, f, d) => {
      const n = typeof v === "number" ? v : parseFloat(v);
      if (!isFinite(n)) return d;
      const c = Math.min(f.max === undefined ? 1e6 : f.max, Math.max(f.min, n));
      return f.type === "int" ? Math.round(c) : c;
    };
    for (const f of byId[id].fields) {
      const v = p[f.key], d = fallback[f.key];
      if (f.type === "pair") {
        const q = v && typeof v === "object" ? v : d, linked = q.linked !== false;
        const a = number(q.a, f, d.a);
        out[f.key] = { linked, a, b: linked ? a : number(q.b, f, d.b) };
      } else if (f.type === "select") out[f.key] = f.options.some((o) => o[0] === v) ? v : d;
      else if (f.type === "list") out[f.key] = (Array.isArray(v) && parseList(v.join(","))) || d;
      else if (f.type === "bento") out[f.key] = Array.isArray(v) ? v : d;
      else out[f.key] = number(v, f, d);
    }
    if (out.tiles) out.tiles = B.normalize(out.tiles, out.columns, out.rows);
    return out;
  }

  /* Runs fn over every length in params; the rest is copied as it is. */
  function mapLengths(id, params, fn) {
    const out = Object.assign({}, params);
    for (const f of byId[id].fields) {
      const v = params[f.key];
      if (f.type === "len") out[f.key] = fn(v);
      else if (f.type === "pair") out[f.key] = { linked: v.linked, a: fn(v.a), b: fn(v.b) };
    }
    return out;
  }

  const convert = (id, params, from, to, ppi) => mapLengths(id, params, (v) => U.convert(v, from, to, ppi));

  /* Draws a grid into area (pixels). Lengths in params are in `unit`. */
  function build(id, area, params, unit, ppi) {
    const paths = byId[id].build(area, mapLengths(id, params, (v) => U.toPx(v, unit, ppi))).filter(Boolean);
    limit(paths.length);
    if (!paths.length) throw new Error("Con questi valori la griglia è vuota.");
    return paths;
  }

  /*
   * What to put in the document: Photoshop guides { v, h } and the paths that must be drawn.
   *
   * `mixed` grids have curves or slanted lines, which cannot be guides. For those, opts.guides
   * chooses "all" (through every key point), "main" (centre and long upright lines) or "none",
   * and opts.draw whether the lines are drawn as well. `reduced` tells that "all" was too many.
   */
  function plan(id, area, params, unit, ppi, opts) {
    const grid = byId[id], paths = build(id, area, params, unit, ppi), { v, h, drawn } = G.toGuides(paths, area);
    const tooMany = (g) => g.v.length + g.h.length > MAX_GUIDES;
    if (!drawn.length) {
      if (tooMany({ v, h })) throw new Error(`Troppo fitta: ${v.length + h.length} guide, il massimo è ${MAX_GUIDES}.`);
      return { guides: { v, h }, paths, drawn, mixed: false, reduced: false };
    }
    const choice = Object.assign({ guides: "all", draw: !grid.dots }, opts), out = { guides: null, paths, drawn: choice.draw ? drawn : [], mixed: true, reduced: false };
    if (choice.guides === "all") {
      const other = grid.keyParams && grid.keyParams(params);
      const found = grid.keys === "centers" ? centers(paths) : G.keyPoints(other ? build(id, area, Object.assign({}, params, other), unit, ppi) : paths, keysOf(grid, params));
      if (found && !tooMany(found)) out.guides = found; else out.reduced = true;
    }
    if (choice.guides !== "none" && !out.guides) out.guides = { v, h };
    if (out.guides && grid.center && grid.center(params)) {
      const add = (list, at) => (list.some((x) => Math.abs(x - at) < 0.05) ? list : list.concat([at]));
      out.guides = { v: add(out.guides.v, area.x + area.w / 2), h: add(out.guides.h, area.y + area.h / 2) };
    }
    return out;
  }

  /* Lines in one direction never cross; their ends are all there is to snap to. */
  const keysOf = (grid, params) => (grid.id === "diagonal" && params.direction !== "both" ? "vertices" : grid.keys);

  /* The middle of each dot. */
  function centers(paths) {
    const boxes = paths.map((p) => [p.pts.map((q) => q.x), p.pts.map((q) => q.y)]), middle = (l) => (Math.min(...l) + Math.max(...l)) / 2;
    const apart = (values) => values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > 0.05);
    return { v: apart(boxes.map((b) => middle(b[0]))), h: apart(boxes.map((b) => middle(b[1]))) };
  }

  LG.grids = { GRIDS, byId, MAX_DOTS, MAX_PATHS, MAX_GUIDES, defaults, sanitize, convert, build, plan, parseList, EPS };
})(typeof window !== "undefined" ? window : globalThis);
