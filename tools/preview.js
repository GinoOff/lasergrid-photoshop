/*
 * Opens the panel in Chromium with a simulated Photoshop beside it: `npm run preview`, then
 * visit the address it prints. Good for working on the panel; it does not replace Photoshop.
 */
const http = require("http"), fs = require("fs"), path = require("path");
const base = path.join(__dirname, "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png" };

const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>LaserGrid preview</title><style>
html, body { margin: 0; height: 100%; } body { display: flex; background: #535353; font: 12px sans-serif; }
#stage { flex: 1; min-width: 0; } #side { width: 300px; border: 0; height: 100%; }</style></head>
<body><canvas id="stage"></canvas><iframe id="side" src="/panel"></iframe>
<script src="/tests/mock-photoshop.js"></script><script src="/tools/preview-stage.js"></script></body></html>`;

function serve(port) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    const send = (type, body) => { res.writeHead(200, { "content-type": type }); res.end(body); };
    if (url === "/") return send(TYPES[".html"], page);
    if (url === "/panel") return send(TYPES[".html"], fs.readFileSync(path.join(base, "plugin/index.html"), "utf8").replace("<head>", '<head><base href="/plugin/"><script>window.require = (name) => window.parent.preview.modules[name];</script>' +
      /* Roughly how Photoshop draws text fields, which ignore most styling. */
      "<style>input { box-sizing: border-box; border: 1px solid #6e6e6e; border-radius: 4px; padding: 0 6px; background: #535353; color: #fff; outline: none; }</style>"));
    const file = path.normalize(path.join(base, url));
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    send(TYPES[path.extname(file)] || "application/octet-stream", fs.readFileSync(file));
  });
  return new Promise((done) => server.listen(port, "127.0.0.1", () => done(server)));
}

module.exports = serve;
if (require.main === module) serve(Number(process.env.PORT) || 8123).then((s) => console.log(`http://127.0.0.1:${s.address().port}/`));
