import qrcode from "qrcode-generator";

/**
 * A QR code's squares for a link (Dec 2026: a community's QR code), with the highest error correction, so a picture
 * over the middle still scans. `true` is a dark square. Drawn by the website and the phone app alike.
 */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, "H");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}
