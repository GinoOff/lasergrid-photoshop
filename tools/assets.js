/* Draws the panel's thumbnails and icons with the plugin's own geometry. Run: npm run assets */
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const LG = require("../tests/load.js").load("units", "geometry", "bento", "grids");
const out = path.join(__dirname, "..", "plugin");

/* Fewer lines than the real defaults, so the picture reads at 72 × 48. */
const THUMB = {
  columns: { columns: 5, gutter: 2.4 }, modular: { columns: 5, rows: 4 }, concentric: { circles: 6 }, radial: { rays: 12 },
  asymmetrical: { gutter: 2.4 }, hierarchical: { gutter: 2.4 }, compound: { gutter: 0 }, baseline: { leading: 5 }, dots: { columns: 9, rows: 6, size: 2.4 },
  isometric: { spacing: 8 }, triangular: { spacing: 12 }, hexagonal: { size: 8 }, diagonal: { spacing: 9, gutter: 0 }, headerFooter: { columns: 4, header: 7, footer: 7, gutter: 2.4 },
  manuscript: { top: 6, bottom: 9, left: 14, right: 14 }, spread: { columns: 3, gutter: 1.6, inner: 4, outer: 5 }, bento: { gutter: { linked: true, a: 2.4, b: 2.4 } },
};

const n = (v) => Math.round(v * 100) / 100;
function toD(p) {
  const at = (q) => `${n(q.x)} ${n(q.y)}`;
  let d = "M" + at(p.pts[0]);
  const pts = p.closed ? p.pts.concat([p.pts[0]]) : p.pts;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    d += a.out || b.in ? `C${at(a.out || a)} ${at(b.in || b)} ${at(b)}` : "L" + at(b);
  }
  return d + (p.closed ? "Z" : "");
}

function thumbnail(id) {
  const area = { x: 1.5, y: 1.5, w: 69, h: 45 }, given = THUMB[id] || {};
  const params = Object.assign(LG.grids.defaults(id, area, "px", 72), { margin: { linked: true, a: 0, b: 0 } }, given);
  const paths = LG.grids.build(id, area, params, "px", 72), filled = LG.grids.byId[id].dots;
  return `<g fill="${filled ? "#ececee" : "none"}" stroke="#ececee" stroke-width="${filled ? 0 : 0.9}">${paths.map((p) => `<path d="${toD(p)}"/>`).join("")}</g>`;
}

const S = (d, extra) => `<g fill="none" stroke="#ececee" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" ${extra || ""}>${d}</g>`;
const MARK = (c, accent) => `<g fill="none" stroke="${c}" stroke-width="1.4"><path d="M3.5 3.5H19.5V19.5H3.5Z M8.8 3.5V19.5 M14.2 3.5V19.5 M3.5 8.8H19.5 M3.5 14.2H19.5"/></g><path d="M1 22L22 1" stroke="${accent}" stroke-width="2.4"/>`;
const ICONS = {
  up: [14, S('<path d="M4 8.5L7 5.5L10 8.5"/>')], down: [14, S('<path d="M4 5.5L7 8.5L10 5.5"/>')],
  open: [14, S('<path d="M3 5L7 9.5L11 5"/>')], closed: [14, S('<path d="M5 3L9.5 7L5 11"/>')],
  linked: [14, S('<path d="M6 4.2H4.2a2.8 2.8 0 0 0 0 5.6H6M8 4.2h1.8a2.8 2.8 0 0 1 0 5.6H8M5 7h4"/>').replace("#ececee", "#ff5a6c")],
  unlinked: [14, S('<path d="M5 4.2H4.2a2.8 2.8 0 0 0 0 5.6H5M9 4.2h.8a2.8 2.8 0 0 1 0 5.6H9"/>').replace("#ececee", "#a0a0a8")],
  eye: [14, S('<path d="M1.2 7C3 4.2 4.9 3 7 3s4 1.2 5.8 4C11 9.800 9.100 11 7 11S3 9.800 1.200 7Z"/><circle cx="7" cy="7" r="1.700"/>')],
  hidden: [14, S('<path d="M1.2 7C3 4.2 4.9 3 7 3s4 1.2 5.8 4C11 9.800 9.100 11 7 11S3 9.800 1.200 7Z M2 12L12 2"/>').replace("#ececee", "#a0a0a8")],
  swap: [14, S('<path d="M2 5H11.500M9 2.500L11.500 5M12 9H2.500M5 11.500L2.500 9"/>')],
  close: [14, S('<path d="M3.500 3.500L10.500 10.500M10.500 3.500L3.500 10.500"/>').replace("#ececee", "#a0a0a8")],
  fit: [14, S('<path d="M1.500 4.500V1.500H4.500M9.500 1.500H12.500V4.500M12.500 9.500V12.500H9.500M4.500 12.500H1.500V9.500"/><rect x="4" y="4" width="6" height="6" fill="#ececee"/>')],
  mark: [23, MARK("#8a8a92", "#ff3d52")],
};

(async () => {
  const browser = await chromium.launch();
  const pages = { 1: await browser.newPage({ deviceScaleFactor: 1 }), 2: await browser.newPage({ deviceScaleFactor: 2 }) };
  const shoot = async (file, w, h, view, body, scale) => {
    const page = pages[scale];
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view}">${body}</svg>`);
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    await page.screenshot({ path: path.join(out, file), omitBackground: true });
  };
  for (const g of LG.grids.GRIDS) await shoot(`thumbs/${g.id}.png`, 72, 48, "0 0 72 48", thumbnail(g.id), 2);
  for (const id of Object.keys(ICONS)) await shoot(`icons/${id}.png`, id === "mark" ? 28 : 14, id === "mark" ? 28 : 14, `0 0 ${ICONS[id][0]} ${ICONS[id][0]}`, ICONS[id][1], 2);
  for (const s of [1, 2]) {
    await shoot(`icons/panel-dark@${s}x.png`, 23, 23, "0 0 23 23", MARK("#d8d8dc", "#ff5a6c"), s);
    await shoot(`icons/panel-light@${s}x.png`, 23, 23, "0 0 23 23", MARK("#3c3c42", "#d61f36"), s);
    await shoot(`icons/plugin@${s}x.png`, 48, 48, "0 0 23 23", `<rect width="23" height="23" rx="4" fill="#141416"/><g transform="translate(2.900 2.900) scale(.75)">${MARK("#ececee", "#ff3d52")}</g>`, s);
  }
  await browser.close();
})();
