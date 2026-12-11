/**
 * Draws a QR code straight into a PDFKit page as small squares, so printed hall tickets and ID cards carry a code that a
 * phone camera opens. No image files and no network.
 */
import QRCode from 'qrcode';

export function drawQr(doc, text, x, y, size, { color = '#111827' } = {}) {
  const { modules } = QRCode.create(String(text), { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const quiet = 2; // white border in modules, so scanners find the edges
  const cell = size / (n + quiet * 2);
  doc.save();
  doc.rect(x, y, size, size).fill('#ffffff');
  doc.fillColor(color);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules.get(r, c)) doc.rect(x + (c + quiet) * cell, y + (r + quiet) * cell, cell + 0.05, cell + 0.05);
    }
  }
  doc.fill();
  doc.restore();
}
