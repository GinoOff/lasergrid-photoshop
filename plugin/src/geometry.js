/*
 * Geometry primitives. No Photoshop code here, so all of it is unit-tested in Node.
 *
 * A path is { closed, pts: [{ x, y, in?, out?, smooth? }] }. "in"/"out" are the Bézier
 * handles arriving at and leaving the point; a point without them is a plain corner.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const EPS = 1e-6;
  const PHI = (1 + Math.sqrt(5)) / 2;

  const pt = (x, y) => ({ x, y });
  const line = (x1, y1, x2, y2) => ({ closed: false, pts: [pt(x1, y1), pt(x2, y2)] });
  const polyline = (points) => ({ closed: false, pts: points });
  const rect = (r) => ({
    closed: true,
    pts: [pt(r.x, r.y), pt(r.x + r.w, r.y), pt(r.x + r.w, r.y + r.h), pt(r.x, r.y + r.h)],
  });

  /* Elliptical arc as Béziers of at most 90 degrees each. Angles in radians, y down. */
  function arcPoints(cx, cy, r, a0, a1) {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9));
    const step = (a1 - a0) / n;
    const k = (4 / 3) * Math.tan(step / 4) * r;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + i * step;
      const c = Math.cos(a), s = Math.sin(a);
      const p = { x: cx + r * c, y: cy + r * s, smooth: true };
      if (i > 0) p.in = pt(p.x + k * s, p.y - k * c);
      if (i < n) p.out = pt(p.x - k * s, p.y + k * c);
      pts.push(p);
    }
    return pts;
  }

  const arc = (cx, cy, r, a0, a1) => polyline(arcPoints(cx, cy, r, a0, a1));

  function circle(cx, cy, r) {
    const pts = arcPoints(cx, cy, r, 0, Math.PI * 2);
    const last = pts.pop();
    pts[0].in = last.in;
    return { closed: true, pts };
  }

  function roundRect(r, radius) {
    const q = Math.min(radius, r.w / 2, r.h / 2);
    if (q <= EPS) return rect(r);
    const corners = [
      [r.x + r.w - q, r.y + q, -Math.PI / 2],
      [r.x + r.w - q, r.y + r.h - q, 0],
      [r.x + q, r.y + r.h - q, Math.PI / 2],
      [r.x + q, r.y + q, Math.PI],
    ];
    const pts = [];
    for (const [cx, cy, a] of corners) {
      for (const p of arcPoints(cx, cy, q, a, a + Math.PI / 2)) {
        p.smooth = false;
        pts.push(p);
      }
    }
    return { closed: true, pts };
  }

  /* Part of the segment inside r (Liang–Barsky), or null. */
  function clipSegment(x1, y1, x2, y2, r) {
    const dx = x2 - x1, dy = y2 - y1;
    let t0 = 0, t1 = 1;
    const edges = [
      [-dx, x1 - r.x], [dx, r.x + r.w - x1],
      [-dy, y1 - r.y], [dy, r.y + r.h - y1],
    ];
    for (const [p, q] of edges) {
      if (Math.abs(p) < 1e-12) {
        if (q < -EPS) return null;
        continue;
      }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
    if (t1 - t0 <= 1e-9) return null;
    const a = pt(x1 + t0 * dx, y1 + t0 * dy), b = pt(x1 + t1 * dx, y1 + t1 * dy);
    return Math.hypot(b.x - a.x, b.y - a.y) < 1e-4 ? null : [a, b];
  }

  /* The infinite line through (px, py) at `angle`, cut to r. */
  function lineAcross(px, py, angle, r) {
    const len = 2 * (Math.hypot(r.w, r.h) + Math.hypot(px - r.x - r.w / 2, py - r.y - r.h / 2));
    const c = Math.cos(angle) * len, s = Math.sin(angle) * len;
    const seg = clipSegment(px - c, py - s, px + c, py + s, r);
    return seg ? polyline(seg) : null;
  }

  /* A straight-sided polyline cut to r; may come back in several pieces. */
  function clipPolyline(points, r) {
    const out = [];
    let cur = null;
    for (let i = 1; i < points.length; i++) {
      const seg = clipSegment(points[i - 1].x, points[i - 1].y, points[i].x, points[i].y, r);
      if (!seg) { cur = null; continue; }
      const last = cur && cur[cur.length - 1];
      if (last && Math.hypot(last.x - seg[0].x, last.y - seg[0].y) < 1e-4) cur.push(seg[1]);
      else { cur = [seg[0], seg[1]]; out.push(cur); }
    }
    return out.map(polyline);
  }

  /*
   * Parallel lines across r at `angle`, `spacing` apart measured at right angles, with one
   * line through the centre of r. With `gutter`, every line becomes a pair that far apart.
   */
  function lineFamily(r, angle, spacing, gutter) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    const reach = (Math.abs(nx) * r.w + Math.abs(ny) * r.h) / 2;
    const n = Math.floor((reach + (gutter || 0) / 2) / spacing + 1e-9);
    const offsets = gutter > EPS ? [-gutter / 2, gutter / 2] : [0];
    const out = [];
    for (let i = -n; i <= n; i++) {
      for (const o of offsets) {
        const d = i * spacing + o;
        const l = lineAcross(cx + nx * d, cy + ny * d, angle, r);
        if (l) out.push(l);
      }
    }
    return out;
  }

  /* Sorted values without near-duplicates. */
  function unique(values) {
    const s = values.slice().sort((a, b) => a - b);
    return s.filter((v, i) => i === 0 || v - s[i - 1] > 1e-4);
  }

  /*
   * The outlines of touching rectangles as separate lines, each drawn once. Shared edges
   * must not be drawn twice: with "exclude overlapping shapes" they would cancel out.
   */
  function sharedOutlines(rects) {
    const h = new Map(), v = new Map();
    const add = (map, at, a, b) => {
      const key = Math.round(at * 1000);
      if (!map.has(key)) map.set(key, { at, spans: [] });
      map.get(key).spans.push([a, b]);
    };
    for (const r of rects) {
      add(h, r.y, r.x, r.x + r.w);
      add(h, r.y + r.h, r.x, r.x + r.w);
      add(v, r.x, r.y, r.y + r.h);
      add(v, r.x + r.w, r.y, r.y + r.h);
    }
    const merge = (map, make) => {
      const out = [];
      for (const { at, spans } of Array.from(map.values()).sort((a, b) => a.at - b.at)) {
        spans.sort((a, b) => a[0] - b[0]);
        let cur = null;
        for (const [a, b] of spans) {
          if (cur && a <= cur[1] + 1e-3) cur[1] = Math.max(cur[1], b);
          else { cur = [a, b]; out.push([at, cur]); }
        }
      }
      return out.map(([at, [a, b]]) => make(at, a, b));
    };
    return merge(v, (x, a, b) => line(x, a, x, b)).concat(merge(h, (y, a, b) => line(a, y, b, y)));
  }

  /* Rectangles as closed shapes, or as shared outlines when they touch each other. */
  function cells(rects, gap, radius) {
    return gap > EPS ? rects.map((r) => (radius > 0 ? roundRect(r, radius) : rect(r))) : sharedOutlines(rects);
  }

  /*
   * Divides a drawing into Photoshop guides and lines that have to be drawn. Guides are only ever
   * horizontal or vertical and cross the whole canvas. A drawing made of straight upright lines
   * becomes guides alone. One with curves or slanted lines is drawn whole, so it stays readable;
   * here only its longer upright lines become guides, and keyPoints finds the rest.
   */
  function toGuides(paths, area) {
    const v = [], h = [];
    let upright = true;
    for (const p of paths) {
      const n = p.closed ? p.pts.length : p.pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length], curved = a.out || b.in;
        if (!curved && Math.abs(a.x - b.x) < 1e-4) v.push([a.x, Math.abs(a.y - b.y) / area.h]);
        else if (!curved && Math.abs(a.y - b.y) < 1e-4) h.push([a.y, Math.abs(a.x - b.x) / area.w]);
        else upright = false;
      }
    }
    const positions = (list) => unique(list.filter((l) => upright || l[1] >= 0.6).map((l) => l[0]));
    return { v: positions(v), h: positions(h), drawn: upright ? [] : paths };
  }

  /*
   * Guides through the points that matter in a drawing, so that layers can snap to them even
   * where the lines themselves cannot be guides: { v, h }. `kind` says which points: the
   * "vertices" (ends, corners, and where circles touch their box), the "crossings", or "both".
   * Returns null when there are too many lines to compare.
   */
  const MAX_COMPARED = 800;

  function keyPoints(paths, kind) {
    const points = [], segments = [];
    for (const { closed, pts } of paths) {
      if (kind !== "crossings") points.push(...pts);
      const n = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (!a.out && !b.in) segments.push([a, b]);
      }
    }
    if (kind !== "vertices") {
      if (segments.length > MAX_COMPARED) return null;
      segments.forEach(([a, b], i) => {
        for (let j = i + 1; j < segments.length; j++) {
          const p = crossing(a, b, segments[j][0], segments[j][1]);
          if (p) points.push(p);
        }
      });
    }
    /* Guides closer than this would look like one thick line. */
    const apart = (values) => values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > 0.05);
    return { v: apart(points.map((p) => p.x)), h: apart(points.map((p) => p.y)) };
  }

  function crossing(a, b, c, d) {
    const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, k = rx * sy - ry * sx;
    if (Math.abs(k) < 1e-6) return null;
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / k, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / k;
    const within = (w) => w > -1e-6 && w < 1 + 1e-6;
    return within(t) && within(u) ? { x: a.x + t * rx, y: a.y + t * ry } : null;
  }

  LG.geometry = {
    EPS, PHI, pt, line, polyline, rect, arc, arcPoints, circle, roundRect, clipSegment, lineAcross,
    clipPolyline, lineFamily, unique, sharedOutlines, cells, toGuides, keyPoints,
  };
})(typeof window !== "undefined" ? window : globalThis);
