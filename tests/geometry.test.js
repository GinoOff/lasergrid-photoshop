const test = require("node:test");
const assert = require("node:assert/strict");
const LG = require("./load").load("units", "geometry", "bento", "grids");
const { geometry: G, grids, units: U, bento: B } = LG;

const AREA = { x: 0, y: 0, w: 1080, h: 1350 };
const make = (id, params, area = AREA) => {
  const d = grids.defaults(id, area, "px", 72);
  return grids.build(id, area, grids.sanitize(id, Object.assign({}, d, params), d), "px", 72);
};
const both = (v) => ({ linked: true, a: v, b: v });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

const upright = (paths) => { const { v, h } = G.toGuides(paths, AREA); return { v, h }; };

test("there are 28 grid systems with distinct ids and names", () => {
  assert.equal(grids.GRIDS.length, 28);
  assert.equal(new Set(grids.GRIDS.map((g) => g.id)).size, 28);
  assert.equal(new Set(grids.GRIDS.map((g) => g.name)).size, 28);
});

/* Path counts read from the status line of the reference plugin on a 1080 × 1350 artboard. */
const REFERENCE = [
  ["columns", { columns: 6, gutter: 25, margin: both(20) }, 6],
  ["modular", { columns: 5, rows: 5, gutter: both(22), margin: both(30) }, 20],
  ["modular", { columns: 7, rows: 5, gutter: both(22), margin: both(30) }, 24],
  ["modular", { columns: 7, rows: 7, gutter: both(22), margin: both(30) }, 28],
  ["concentric", { circles: 8, margin: both(0) }, 8],
  ["armature", { margin: both(0) }, 10],
  ["baseline", { leading: 62, margin: both(22) }, 22],
  ["fifths", { margin: both(0) }, 9],
  ["ratioFrame", { ratio: "root2" }, 3],
  ["villard", { divisions: 4 }, 8],
  ["dots", { columns: 19, rows: 21, size: 10 }, 399],
  ["progressive", { growth: 1.3, divisions: 8 }, 14],
  ["dynamicSymmetry", { diagonal: "left" }, 3],
  ["triangular", { spacing: 74 }, 61],
];
for (const [id, params, count] of REFERENCE) {
  test(`${id} ${JSON.stringify(params)} gives ${count} paths, as in the reference`, () => {
    assert.equal(make(id, params).length, count);
  });
}

const AREAS = {
  portrait: AREA, landscape: { x: 300, y: -200, w: 1920, h: 1080 }, square: { x: 0, y: 0, w: 800, h: 800 },
  tiny: { x: 5, y: 5, w: 88, h: 31 }, strip: { x: 0, y: 0, w: 1584, h: 396 }, a0: { x: 0, y: 0, w: 9933, h: 14043 },
};
for (const g of grids.GRIDS) {
  test(`${g.id}: default values work on every shape of artboard and stay inside it`, () => {
    for (const [name, area] of Object.entries(AREAS)) {
      for (const [unit, ppi] of [["px", 72], ["mm", 300]]) {
        const d = grids.defaults(g.id, area, unit, ppi);
        const paths = grids.build(g.id, area, grids.sanitize(g.id, d, d), unit, ppi);
        assert.ok(paths.length > 0);
        for (const p of paths) {
          assert.ok(p.pts.length >= 2, `${name}: a path needs two points`);
          for (const q of p.pts) {
            for (const v of [q.x, q.y]) assert.ok(isFinite(v), `${name}: ${v}`);
            assert.ok(q.x > area.x - 0.01 && q.x < area.x + area.w + 0.01, `${name}: x ${q.x}`);
            assert.ok(q.y > area.y - 0.01 && q.y < area.y + area.h + 0.01, `${name}: y ${q.y}`);
          }
        }
      }
    }
  });

  test(`${g.id}: draws no line twice`, () => {
    const seen = new Set();
    for (const p of make(g.id)) {
      const n = p.closed ? p.pts.length : p.pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length];
        if (a.out || b.in) continue;
        const key = [a, b].map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).sort().join(" ");
        assert.ok(!seen.has(key), key);
        seen.add(key);
      }
    }
  });
}

test("columns are equal, separated by the gutter and set in by the margin", () => {
  const p = make("columns", { columns: 4, gutter: 20, margin: { linked: false, a: 50, b: 30 } });
  const w = p.map((q) => q.pts[1].x - q.pts[0].x);
  w.forEach((v) => near(v, (1080 - 60 - 60) / 4));
  near(p[0].pts[0].x, 30); near(p[3].pts[1].x, 1050); near(p[0].pts[0].y, 50); near(p[0].pts[2].y, 1300);
  near(p[1].pts[0].x - p[0].pts[1].x, 20);
});

test("touching cells become single shared lines", () => {
  assert.equal(make("columns", { columns: 6, gutter: 0, margin: both(0) }).length, 7 + 2);
  assert.equal(make("modular", { columns: 3, rows: 4, gutter: both(0), style: "modules" }).length, 4 + 5);
  assert.equal(make("modular", { columns: 3, rows: 4, gutter: both(0), style: "lines" }).length, 4 + 5);
});

test("compound columns overlay 3 and 4 columns", () => {
  const xs = upright(make("compound", { first: 3, second: 4, gutter: 0 })).v;
  [0, 270, 360, 540, 720, 810, 1080].forEach((x, i) => near(xs[i], x));
});

test("golden section, thirds and Fibonacci fall where they should", () => {
  near(upright(make("goldenSection")).v[0] / 1080, 0.381966, 1e-5);
  near(upright(make("thirds")).h[1], 450);
  const f = upright(make("fibonacci", { divisions: 6 })).v;
  [1, 2, 4, 7, 12].forEach((n, i) => near(f[i], (1080 * n) / 20));
});

test("the golden spiral is one smooth curve through golden cuts", () => {
  for (const area of [AREA, AREAS.landscape]) {
    const paths = make("goldenSpiral", { turns: 8 }, area), curve = paths[paths.length - 1];
    assert.equal(curve.pts.length, 9);
    const box = paths[0].pts, w = box[1].x - box[0].x, h = box[2].y - box[1].y;
    near(Math.max(w, h) / Math.min(w, h), G.PHI);
    for (const p of curve.pts.slice(1, -1)) {
      const cross = (p.out.x - p.x) * (p.y - p.in.y) - (p.out.y - p.y) * (p.x - p.in.x);
      near(cross / (Math.hypot(p.out.x - p.x, p.out.y - p.y) * Math.hypot(p.x - p.in.x, p.y - p.in.y)), 0, 1e-6);
    }
  }
});

test("arcs stay on their circle", () => {
  const c = G.circle(10, 20, 100), n = c.pts.length;
  assert.equal(n, 4);
  for (let i = 0; i < n; i++) {
    const a = c.pts[i], b = c.pts[(i + 1) % n];
    for (const t of [0.25, 0.5, 0.75]) {
      const u = 1 - t, at = (k) => u * u * u * a[k] + 3 * u * u * t * a.out[k] + 3 * u * t * t * b.in[k] + t * t * t * b[k];
      near(Math.hypot(at("x") - 10, at("y") - 20), 100, 0.03);
    }
  }
});

test("reciprocals of dynamic symmetry are perpendicular to the diagonal", () => {
  const [d, a, b] = make("dynamicSymmetry");
  const dir = (p) => ({ x: p.pts[1].x - p.pts[0].x, y: p.pts[1].y - p.pts[0].y });
  for (const r of [a, b]) near(dir(d).x * dir(r).x + dir(d).y * dir(r).y, 0, 1e-3);
});

test("three line families of a triangular grid meet in common points", () => {
  const lines = make("triangular", { spacing: 90 });
  const dist = (l, p) => {
    const [a, b] = l.pts, L = Math.hypot(b.x - a.x, b.y - a.y);
    return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L;
  };
  const p = { x: 540 + 90 / Math.sin(Math.PI / 3), y: 675 };
  assert.equal(lines.filter((l) => dist(l, p) < 1e-6).length, 3);
});

test("a honeycomb has sides of equal length", () => {
  const size = 100;
  const sides = make("hexagonal", { size }).flatMap((p) => p.pts.slice(1).map((q, i) => [p.pts[i], q]))
    .filter(([a, b]) => [a, b].every((q) => q.x > 1 && q.x < 1079 && q.y > 1 && q.y < 1349));
  assert.ok(sides.length > 100);
  sides.forEach(([a, b]) => near(Math.hypot(a.x - b.x, a.y - b.y), size / 2, 1e-3));
});

const planned = (id, opts, over) => grids.plan(id, AREA, Object.assign(grids.defaults(id, AREA, "px", 72), over), "px", 72, opts);
const rounded = (list) => list.map((x) => Math.round(x * 1000) / 1000);

test("guides pass through the key points of every grid that is not straight", () => {
  const share = (id, over) => rounded(planned(id, {}, over).guides.v.map((x) => x / AREA.w));
  assert.deepEqual(share("armature"), [0, 0.2, 0.25, 0.333, 0.4, 0.5, 0.6, 0.667, 0.75, 0.8, 1], "the known divisions of the armature");
  assert.deepEqual(share("villard"), [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(rounded(planned("concentric", {}, { circles: 2 }).guides.v), [0, 270, 540, 810, 1080], "both sides of each circle and the centre");
  const spiral = planned("goldenSpiral"), points = spiral.paths.flatMap((p) => p.pts);
  assert.ok(points.every((q) => spiral.guides.v.some((x) => Math.abs(x - q.x) < 0.1) && spiral.guides.h.some((y) => Math.abs(y - q.y) < 0.1)));
});

test("every vertex of a lattice lies where two guides cross", () => {
  const on = (list, v) => list.some((x) => Math.abs(x - v) < 0.1);
  const hex = planned("hexagonal");
  assert.ok(hex.paths.every((p) => p.pts.every((q) => on(hex.guides.v, q.x) && on(hex.guides.h, q.y))));
  /* Where a slanted line meets each upright one: verticals in the isometric grid, horizontals in the triangular. */
  for (const [id, along, across] of [["isometric", "x", "y"], ["triangular", "y", "x"]]) {
    const { guides, paths } = planned(id), list = { x: guides.v, y: guides.h };
    const flat = (p) => Math.abs(p.pts[0][along] - p.pts[1][along]) < 1e-6, upright = paths.filter(flat);
    let met = 0;
    for (const { pts: [a, b] } of paths.filter((p) => !flat(p))) {
      for (const { pts: [u] } of upright) {
        const t = (u[along] - a[along]) / (b[along] - a[along]);
        if (t < 0 || t > 1) continue;
        met++;
        assert.ok(on(list[along], u[along]) && on(list[across], a[across] + t * (b[across] - a[across])), id);
      }
    }
    assert.ok(met > 100, id);
  }
});

test("each dot is a crossing of two guides, so dots need no layer", () => {
  const p = planned("dots", {}, { columns: 4, rows: 3 });
  assert.deepEqual([p.guides.v, p.guides.h, p.drawn.length], [[135, 405, 675, 945], [225, 675, 1125], 0]);
  assert.equal(planned("dots", { draw: true }, { columns: 4, rows: 3 }).drawn.length, 12);
});

test("guides and drawing can be chosen, and too many points fall back to the main ones", () => {
  assert.deepEqual(planned("concentric", { guides: "main" }).guides, { v: [540], h: [675] });
  assert.equal(planned("concentric", { guides: "none" }).guides, null);
  assert.equal(planned("concentric", { draw: false }).drawn.length, 0);
  const dense = planned("triangular", {}, { spacing: 8 });
  assert.equal(dense.reduced, true);
  assert.ok(dense.guides.v.length + dense.guides.h.length <= grids.MAX_GUIDES);
  assert.equal(planned("columns", { guides: "none", draw: false }).guides.v.length, 12, "straight grids are always guides");
});

test("straight, upright grids become guides alone; the rest are drawn whole", () => {
  const plans = grids.GRIDS.map((g) => [g.id, grids.plan(g.id, AREA, grids.defaults(g.id, AREA, "px", 72), "px", 72)]);
  const upright = plans.filter(([, p]) => !p.drawn.length).map(([id]) => id);
  plans.forEach(([id, p]) => {
    if (p.drawn.length) assert.equal(p.drawn.length, p.paths.length, id);
    assert.ok(p.guides.v.length + p.guides.h.length > 0, id);
  });
  assert.deepEqual(upright, ["columns", "modular", "goldenFrames", "bento", "hierarchical", "asymmetrical", "compound", "manuscript",
    "headerFooter", "baseline", "spread", "thirds", "goldenSection", "fibonacci", "fifths", "dots", "progressive"]);
});

test("impossible settings give a readable message", () => {
  assert.throws(() => make("columns", { margin: both(600) }), /margini non lasciano spazio/);
  assert.throws(() => make("columns", { columns: 100, gutter: 50 }), /spazi non lasciano posto/);
  assert.throws(() => make("dots", { columns: 40, rows: 40 }), /il massimo è 1000/);
  assert.throws(() => make("triangular", { spacing: 0.1 }), /Troppo fitta/);
  assert.throws(() => make("hexagonal", { size: 0.5 }), /Troppo fitta/);
  assert.throws(() => make("baseline", { leading: 0.01 }), /Troppo fitta/);
  assert.throws(() => grids.plan("baseline", AREA, { leading: 2, margin: both(0) }, "px", 72), /guide, il massimo/);
});

test("damaged settings fall back to safe values", () => {
  const d = grids.defaults("modular", AREA, "px", 72);
  const s = grids.sanitize("modular", { columns: "abc", rows: 1e9, margin: null, gutter: { linked: false, a: -5, b: 7 }, style: "x" }, d);
  assert.equal(s.columns, 5); assert.equal(s.rows, 100); assert.deepEqual(s.margin, d.margin);
  assert.deepEqual(s.gutter, { linked: false, a: 0, b: 7 }); assert.equal(s.style, "lines");
});

test("units convert there and back", () => {
  near(U.toPx(25.4, "mm", 300), 300); near(U.fromPx(72, "pt", 72), 72);
  for (const u of U.UNITS) near(U.convert(U.convert(120, "px", u, 300), u, "px", 300), 120, 0.05);
  const mm = grids.convert("columns", { columns: 3, gutter: 118.11, margin: both(0) }, "px", "mm", 300);
  near(mm.gutter, 10, 0.001); assert.equal(mm.columns, 3);
});

test("bento tiles always cover the grid exactly once", () => {
  const covers = (tiles, c, r) => {
    const seen = new Set();
    tiles.forEach((t) => { for (let y = 0; y < t.rs; y++) for (let x = 0; x < t.cs; x++) seen.add(`${t.c + x},${t.r + y}`); });
    assert.equal(seen.size, c * r); assert.equal(tiles.reduce((n, t) => n + t.cs * t.rs, 0), c * r);
  };
  assert.deepEqual(B.normalize(B.START, 4, 4).length, B.START.length);
  covers(B.normalize(B.START, 4, 4), 4, 4); covers(B.normalize(B.START, 3, 2), 3, 2); covers(B.normalize(B.START, 6, 5), 6, 5);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 50; i++) covers(B.shuffle(5, 6, rnd), 5, 6);
  const merged = B.merge(B.START, { c: 3, r: 1 }, { c: 2, r: 0 }, 4, 4);
  covers(merged, 4, 4);
  assert.ok(merged.some((t) => t.c === 2 && t.r === 0 && t.cs === 2 && t.rs === 2));
  assert.ok(merged.some((t) => t.c === 3 && t.r === 2 && t.cs === 1 && t.rs === 1), "the rest of a cut tile stays as a cell");
  covers(B.split(B.START, { c: 0, r: 0 }), 4, 4);
});
