/* Bento layouts: tiles { c, r, cs, rs } (column, row, spans) that always cover the whole grid. */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const START = [
    { c: 0, r: 0, cs: 2, rs: 2 }, { c: 2, r: 0, cs: 2, rs: 1 }, { c: 2, r: 1, cs: 1, rs: 1 },
    { c: 3, r: 1, cs: 1, rs: 2 }, { c: 0, r: 2, cs: 1, rs: 2 }, { c: 1, r: 2, cs: 2, rs: 1 },
    { c: 1, r: 3, cs: 3, rs: 1 },
  ];

  const inOrder = (tiles) => tiles.sort((a, b) => a.r - b.r || a.c - b.c);

  /* Fits tiles to a grid size: cuts what sticks out, drops overlaps, fills holes with single cells. */
  function normalize(tiles, cols, rows) {
    const used = new Set();
    const out = [];
    for (const t of tiles || []) {
      const c = Math.max(0, t.c | 0), r = Math.max(0, t.r | 0);
      const cs = Math.min(Math.max(1, t.cs | 0), cols - c), rs = Math.min(Math.max(1, t.rs | 0), rows - r);
      if (c >= cols || r >= rows) continue;
      const keys = [];
      for (let y = r; y < r + rs; y++) for (let x = c; x < c + cs; x++) keys.push(x + "," + y);
      if (keys.some((k) => used.has(k))) continue;
      keys.forEach((k) => used.add(k));
      out.push({ c, r, cs, rs });
    }
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) if (!used.has(x + "," + y)) out.push({ c: x, r: y, cs: 1, rs: 1 });
    }
    return inOrder(out);
  }

  /* The block of cells between two corners. */
  function block(a, b) {
    const c = Math.min(a.c, b.c), r = Math.min(a.r, b.r);
    return { c, r, cs: Math.abs(a.c - b.c) + 1, rs: Math.abs(a.r - b.r) + 1 };
  }

  /* Joins exactly the cells between two corners; tiles it cuts through fall apart into single cells. */
  function merge(tiles, a, b, cols, rows) {
    const m = block(a, b);
    const apart = (t) => t.c >= m.c + m.cs || t.c + t.cs <= m.c || t.r >= m.r + m.rs || t.r + t.rs <= m.r;
    return normalize([m].concat(tiles.filter(apart)), cols, rows);
  }

  function split(tiles, cell) {
    const out = [];
    for (const t of tiles) {
      const hit = cell.c >= t.c && cell.c < t.c + t.cs && cell.r >= t.r && cell.r < t.r + t.rs;
      if (!hit) { out.push(t); continue; }
      for (let y = 0; y < t.rs; y++) for (let x = 0; x < t.cs; x++) out.push({ c: t.c + x, r: t.r + y, cs: 1, rs: 1 });
    }
    return inOrder(out);
  }

  /* A random layout. `random` can be replaced to get repeatable results in tests. */
  function shuffle(cols, rows, random) {
    const rnd = random || Math.random;
    const used = new Set();
    const free = (c, r, cs, rs) => {
      if (c + cs > cols || r + rs > rows) return false;
      for (let y = r; y < r + rs; y++) for (let x = c; x < c + cs; x++) if (used.has(x + "," + y)) return false;
      return true;
    };
    const sizes = [[2, 2], [2, 1], [1, 2], [2, 1], [1, 2], [3, 1], [1, 1], [2, 2]];
    const out = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (used.has(c + "," + r)) continue;
        const fits = sizes.filter(([cs, rs]) => free(c, r, cs, rs));
        const [cs, rs] = fits.length ? fits[Math.floor(rnd() * fits.length)] : [1, 1];
        for (let y = r; y < r + rs; y++) for (let x = c; x < c + cs; x++) used.add(x + "," + y);
        out.push({ c, r, cs, rs });
      }
    }
    return out;
  }

  LG.bento = { START, normalize, block, merge, split, shuffle };
})(typeof window !== "undefined" ? window : globalThis);
