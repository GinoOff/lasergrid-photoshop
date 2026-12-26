/* Packs plugin/ into dist/LaserGrid.ccx, which is a zip with manifest.json at its root. */
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const plugin = path.join(__dirname, "..", "plugin"), dist = path.join(__dirname, "..", "dist");

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap((f) => (f.name[0] === "." ? [] : f.isDirectory() ? walk(path.join(dir, f.name)) : [path.join(dir, f.name)]));

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/* A fixed date keeps the package identical when nothing changed. */
const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1, UTF8 = 0x0800;
const parts = [], index = [];
let offset = 0;

for (const file of walk(plugin)) {
  const name = Buffer.from(path.relative(plugin, file).split(path.sep).join("/")), data = fs.readFileSync(file), packed = zlib.deflateRawSync(data, { level: 9 });
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0); common.writeUInt16LE(UTF8, 2); common.writeUInt16LE(8, 4); common.writeUInt16LE(0, 6); common.writeUInt16LE(DATE, 8);
  common.writeUInt32LE(crc(data), 10); common.writeUInt32LE(packed.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(name.length, 22);
  const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name, packed]);
  const entry = Buffer.concat([Buffer.from("PK\x01\x02", "latin1"), Buffer.from([20, 0]), common, Buffer.alloc(14), name]);
  entry.writeUInt32LE(offset, 42);
  parts.push(local); index.push(entry); offset += local.length;
}

const directory = Buffer.concat(index), end = Buffer.alloc(22);
end.write("PK\x05\x06", 0, "latin1");
end.writeUInt16LE(index.length, 8); end.writeUInt16LE(index.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
fs.mkdirSync(dist, { recursive: true });
const out = path.join(dist, "LaserGrid.ccx");
fs.writeFileSync(out, Buffer.concat([...parts, directory, end]));
console.log(`${path.relative(process.cwd(), out)}: ${index.length} files, ${Math.round(fs.statSync(out).size / 1024)} KB`);
