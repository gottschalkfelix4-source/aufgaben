// Erzeugt das App-Icon (PNG) ohne externe Abhängigkeiten:
// blaues, abgerundetes Quadrat mit weißem Haken.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function render(size, fullBleed = false) {
  const S = 4; // Supersampling
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const r = fullBleed ? 0 : size * 0.22, pad = fullBleed ? 0 : size * 0.04;
  const c1 = [0x25, 0x64, 0xcf], c2 = [0x5b, 0x9b, 0xf0];
  const k = fullBleed ? 0.8 : 1;
  const sc = v => 0.5 + (v - 0.5) * k;
  const stroke = size * 0.085 * k;
  const p1 = [sc(0.28), sc(0.53)], p2 = [sc(0.44), sc(0.69)], p3 = [sc(0.73), sc(0.36)];
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let a = 0, w = 0, rr = 0, gg = 0, bb = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const px = x + (sx + 0.5) / S, py = y + (sy + 0.5) / S;
        // abgerundetes Quadrat
        const qx = Math.max(Math.abs(px - size / 2) - (size / 2 - pad - r), 0);
        const qy = Math.max(Math.abs(py - size / 2) - (size / 2 - pad - r), 0);
        if (Math.hypot(qx, qy) > r) continue;
        a++;
        const t = (px + py) / (2 * size);
        let col = c1.map((v, i) => v + (c2[i] - v) * t);
        const d = Math.min(
          distToSegment(px, py, p1[0] * size, p1[1] * size, p2[0] * size, p2[1] * size),
          distToSegment(px, py, p2[0] * size, p2[1] * size, p3[0] * size, p3[1] * size),
        );
        if (d < stroke / 2) { col = [255, 255, 255]; w++; }
        rr += col[0]; gg += col[1]; bb += col[2];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      if (a) { raw[o] = rr / a; raw[o + 1] = gg / a; raw[o + 2] = bb / a; }
      raw[o + 3] = Math.round(255 * a / (S * S));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const targets = [
  [path.join(root, 'app', 'icon.png'), 256, false],
  [path.join(root, 'app', 'icons', 'icon-192.png'), 192, false],
  [path.join(root, 'app', 'icons', 'icon-512.png'), 512, false],
  [path.join(root, 'app', 'icons', 'maskable-512.png'), 512, true],
  [path.join(root, 'app', 'icons', 'apple-touch-icon.png'), 180, true],
  [path.join(root, 'desktop', 'build', 'icon.png'), 512, false],
];
for (const [file, size, full] of targets) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, render(size, full));
  console.log('Icon geschrieben:', path.relative(root, file), `${size}x${size}`);
}
