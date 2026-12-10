// QR share codes must be scannable: decode the real SVG output with jsQR.
// The SVG is rasterised from its own path data (one unit = one module) at the
// integer scale the dialog uses, then placed on a light and a dark "card"
// background — the decoded text must equal the URL in both themes.
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { buildQrSvg, qrMatrix, QR_QUIET_ZONE, QR_MIN_PX } from '../src/lib/miniQr.ts';

const LONG_URL =
  'https://www.example.com/sciezka/do/artykulu/bardzo-dlugi-adres-z-polskimi-znakami-zolw?' +
  'utm_source=vio&utm_medium=share&q=za%C5%BC%C3%B3%C5%82%C4%87+g%C4%99%C5%9Bl%C4%85+ja%C5%BA%C5%84' +
  '&ref=0123456789abcdef0123456789abcdef&page=42#sekcja-komentarze';

function rasterise(svg, cardRgb) {
  const size = Number(/width="(\d+)"/.exec(svg)[1]);
  const total = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)[1]);
  const scale = size / total;
  assert.ok(Number.isInteger(scale), 'integer pixel scale');
  const pad = 24; // themed card around the code
  const W = size + pad * 2;
  const data = new Uint8ClampedArray(W * W * 4);
  for (let i = 0; i < W * W; i++) {
    data.set([...cardRgb, 255], i * 4);
  }
  const paint = (x0, y0, w, h, v) => {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) data.set([v, v, v, 255], (y * W + x) * 4);
  };
  paint(pad, pad, size, size, 255); // white background incl. quiet zone
  const d = /<path d="([^"]+)"/.exec(svg)[1];
  for (const m of d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    paint(pad + Number(m[1]) * scale, pad + Number(m[2]) * scale, scale, scale, 0);
  }
  return { data, W };
}

const qr = buildQrSvg(LONG_URL);
assert.ok(qr, 'long URL encodes');
assert.ok(qr.px >= QR_MIN_PX, `size ${qr.px} >= ${QR_MIN_PX}`);
assert.ok(!/opacity|filter|currentColor|var\(/.test(qr.svg), 'no theme-dependent styling');
assert.deepEqual([...new Set(qr.svg.match(/#[0-9a-f]{6}/gi))].sort(), ['#000000', '#ffffff']);

// Quiet zone: first QR_QUIET_ZONE module rows/cols are empty.
const n = qrMatrix(LONG_URL).length;
const total = Number(/viewBox="0 0 (\d+)/.exec(qr.svg)[1]);
assert.equal(total, n + QR_QUIET_ZONE * 2);
for (const m of qr.svg.matchAll(/M(\d+) (\d+)h/g)) {
  const x = Number(m[1]);
  const y = Number(m[2]);
  assert.ok(x >= QR_QUIET_ZONE && y >= QR_QUIET_ZONE && x < n + QR_QUIET_ZONE && y < n + QR_QUIET_ZONE);
}

for (const [theme, card] of [
  ['light', [246, 246, 248]],
  ['dark', [28, 28, 30]],
]) {
  const { data, W } = rasterise(qr.svg, card);
  const res = jsQR(data, W, W, { inversionAttempts: 'dontInvert' });
  assert.ok(res, `${theme}: decodes`);
  assert.equal(res.data, LONG_URL, `${theme}: identical text`);
}

assert.equal(buildQrSvg('x'.repeat(5000)), null, 'too long → null, no crash');
console.log('qr.test.mjs: ok');
