/**
 * QR codes for "Share page" (local, no network).
 *
 * The previous implementation was not a QR encoder: it drew the three finder patterns
 * and a pseudo-random fill with no mode/length header, no Reed–Solomon error correction,
 * no format bits and no mask, so phones could never read it. It also had no quiet zone
 * and fractional module sizes.
 *
 * Now: a real ISO/IEC 18004 encoder (qrcode-generator, MIT), byte mode UTF-8, error
 * correction M, a 4-module white quiet zone, an integer number of pixels per module,
 * black modules on white — fixed colours, independent of the Vio theme.
 */
import qrcode from 'qrcode-generator';

// Byte mode must carry UTF-8 (the library default is Latin-1). The ESM build Vite loads has
// no `stringToBytesFuncs` table, so encode with TextEncoder in both builds.
const utf8 = new TextEncoder();
qrcode.stringToBytes = (s: string) => Array.from(utf8.encode(s));

/** Required white border, in modules. */
export const QR_QUIET_ZONE = 4;
/** Smallest rendered size we aim for (px). */
export const QR_MIN_PX = 180;

export const QR_DARK = '#000000';
export const QR_LIGHT = '#ffffff';

/** Module matrix (true = dark), without the quiet zone; null when the text is too long. */
export function qrMatrix(text: string, ecl: 'M' | 'H' = 'M'): boolean[][] | null {
  if (!text) return null;
  try {
    const qr = qrcode(0, ecl);
    qr.addData(text, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    const rows: boolean[][] = [];
    for (let r = 0; r < n; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
      rows.push(row);
    }
    return rows;
  } catch {
    // "code length overflow" — longer than version 40 can hold at this level
    return null;
  }
}

/** Whole pixels per module so the code is at least QR_MIN_PX and never blurred. */
export function qrScale(moduleCount: number): number {
  const total = moduleCount + QR_QUIET_ZONE * 2;
  return Math.max(2, Math.ceil(QR_MIN_PX / total));
}

export function canEncodeQr(text: string): boolean {
  return qrMatrix(text) !== null;
}

/**
 * SVG with a white background (quiet zone included) and one path of square black
 * modules. Size = integer px per module × (modules + 8).
 */
export function buildQrSvg(text: string): { svg: string; px: number } | null {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length;
  const total = n + QR_QUIET_ZONE * 2;
  const px = qrScale(n) * total;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m[y][x]) d += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`;
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img">` +
    `<rect width="${total}" height="${total}" fill="${QR_LIGHT}"/>` +
    `<path d="${d}" fill="${QR_DARK}"/></svg>`;
  return { svg, px };
}
