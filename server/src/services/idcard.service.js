/**
 * ID cards as print-ready PDFs, built with PDFKit (no headless browser). One drawing of the front and back, placed
 * either on its own CR80 page (3.375" x 2.125", for PVC card printers: front, back, front, back...) or ten to an A4
 * sheet (a sheet of fronts, then a sheet of backs with the columns swapped so they line up when printed both sides on
 * the long edge). The back carries a QR code that opens the public check page. Photo bytes come from the files
 * service; never trust a path from the client.
 */
import PDFDocument from 'pdfkit';
import { HttpError } from '../middleware/error.js';
import { readBytes } from './files.service.js';
import { fmtDate } from '../utils/pdfDate.js';
import { DEFAULT_BRAND, drawLogo } from './pdfBrand.js';
import { drawQr } from './pdfQr.js';

export const W = 242.6; // 3.375in at 72dpi
export const H = 153; // 2.125in
export const FORMATS = ['pvc', 'a4'];

function front(doc, x, y, { institute, card: c, term, brand }) {
  const BRAND = brand.color || DEFAULT_BRAND;
  const staff = c.holderType === 'employee';
  doc.save();
  doc.translate(x, y);
  doc.rect(0, 0, W, H).fill('#ffffff');
  doc.rect(0, 0, W, 34).fill(BRAND);
  // The logo sits on a small white tile so it reads on any band colour
  let hx = 10;
  if (brand.logo) {
    doc.roundedRect(6, 4, 26, 26, 3).fill('#ffffff');
    if (drawLogo(doc, brand.logo, 8, 6, 22)) hx = 38;
  }
  doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold').text(institute.name.toUpperCase(), hx, 8, { width: W - hx - 10, height: 12, ellipsis: true, lineBreak: false });
  doc.fontSize(6.5).font('Helvetica').text(staff ? 'STAFF IDENTITY CARD' : `${(term?.student || 'Student').toUpperCase()} IDENTITY CARD`, hx, 22, { width: W - hx - 10 });

  const photoW = 62; const photoH = 74; const photoX = 12; const photoY = 42;
  doc.rect(photoX, photoY, photoW, photoH).lineWidth(0.75).stroke('#d1d5db');
  if (c.photo) {
    try { doc.image(c.photo, photoX, photoY, { fit: [photoW, photoH], align: 'center', valign: 'center' }); } catch { /* a broken picture is left out */ }
  } else { doc.fontSize(7).fillColor('#9ca3af').text('Photo', photoX, photoY + photoH / 2 - 4, { width: photoW, align: 'center' }); }

  const tx = photoX + photoW + 10; const tw = W - tx - 10;
  doc.fillColor('#111827').fontSize(10).font('Helvetica-Bold').text(c.name, tx, photoY, { width: tw, height: 24, ellipsis: true });
  doc.fontSize(7).font('Helvetica').fillColor('#374151');
  let ly = photoY + (doc.y - photoY > 14 ? 26 : 15);
  const line = (label, val) => { if (!val) return; doc.text(`${label}: ${val}`, tx, ly, { width: tw, height: 9, ellipsis: true, lineBreak: false }); ly += 11; };
  if (staff) {
    line('Designation', c.designation);
    line('Department', c.department);
  } else {
    line(term?.course || 'Class', c.course);
    line('Division', c.section);
    line('Roll no.', c.rollNo);
  }
  line('Blood group', c.bloodGroup);

  doc.fontSize(9).font('Helvetica-Bold').fillColor(BRAND).text(c.code, photoX, photoY + photoH + 7, { width: 140 });
  doc.fontSize(6).font('Helvetica').fillColor('#6b7280').text(staff ? 'Staff code' : 'PRN / Student ID', photoX, photoY + photoH + 18);
  doc.fontSize(6).fillColor('#6b7280');
  if (c.version > 1) doc.text(`Card ${c.cardNo}`, W - 150, H - 21, { width: 140, align: 'right', lineBreak: false });
  if (c.validTill) doc.text(`Valid till ${fmtDate(c.validTill)}`, W - 150, H - 12, { width: 140, align: 'right', lineBreak: false });
  doc.restore();
}

function back(doc, x, y, { institute, card: c, verifyUrl }) {
  doc.save();
  doc.translate(x, y);
  doc.rect(0, 0, W, H).fill('#ffffff');
  const qr = 64;
  drawQr(doc, verifyUrl, W - qr - 8, 8, qr);
  doc.fontSize(5.5).font('Helvetica').fillColor('#6b7280').text('Scan to check this card', W - qr - 10, 8 + qr, { width: qr + 4, align: 'center' });
  const tw = W - qr - 26;
  doc.fontSize(7).font('Helvetica-Bold').fillColor('#111827').text('If found, please return to:', 10, 10, { width: tw });
  doc.font('Helvetica').fontSize(6.5).fillColor('#374151');
  doc.text(institute.name, 10, 21, { width: tw, height: 9, ellipsis: true, lineBreak: false });
  doc.text([institute.address, institute.city].filter(Boolean).join(', ') || '-', 10, 31, { width: tw, height: 18, ellipsis: true });
  doc.text([institute.phone, institute.email].filter(Boolean).join('  ·  '), 10, 50, { width: tw, height: 9, ellipsis: true, lineBreak: false });
  let ly = 66;
  const line = (label, val) => { if (!val) return; doc.fillColor('#111827').text(`${label}: ${val}`, 10, ly, { width: tw, height: 9, ellipsis: true, lineBreak: false }); ly += 10; };
  if (c.holderType === 'student') {
    line('Date of birth', c.dob ? fmtDate(c.dob) : null);
    line('Emergency contact', c.emergency);
  } else {
    line('Joined', c.joinDate ? fmtDate(c.joinDate) : null);
  }
  doc.moveTo(10, H - 34).lineTo(W - 10, H - 34).lineWidth(0.5).stroke('#d1d5db');
  doc.fontSize(5.5).fillColor('#6b7280').text('This card remains the property of the institute and must be returned on leaving or on request. Report a lost card to the office at once.', 10, H - 29, { width: W - 20 });
  doc.text('Principal', W - 70, H - 11, { width: 60, align: 'right' });
  doc.restore();
}

/** Reads photo bytes for each card. Call after the request's transaction has committed. */
async function loadPhotos(cards) {
  for (const c of cards) {
    c.photo = null;
    if (c.photoKey) { try { c.photo = await readBytes({ storage_key: c.photoKey }); } catch { c.photo = null; } }
  }
}

/**
 * Streams the cards. format 'pvc': one CR80 page per side (front then back) for card printers.
 * format 'a4': ten cards per sheet, fronts then backs (columns swapped), with thin cut lines.
 */
export async function streamCards(res, { institute, brand, term, cards, format = 'pvc', verifyBase, filename }) {
  if (!cards.length) throw new HttpError(404, 'No cards to print.');
  await loadPhotos(cards);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: `ID cards: ${institute.name}`, Author: institute.name } });
  doc.pipe(res);
  const ctx = (c) => ({ institute, card: c, term, brand, verifyUrl: `${verifyBase}/${c.token}` });
  if (format === 'a4') {
    const PW = 595.28; const PH = 841.89; const gx = 14; const gy = 8;
    const mx = (PW - (2 * W + gx)) / 2; const my = (PH - (5 * H + 4 * gy)) / 2;
    const pos = (i, mirror) => { const col = i % 2; const row = Math.floor(i / 2); return [mx + (mirror ? 1 - col : col) * (W + gx), my + row * (H + gy)]; };
    const cut = (x, y) => doc.save().rect(x - 0.5, y - 0.5, W + 1, H + 1).lineWidth(0.3).dash(2, { space: 2 }).strokeColor('#9ca3af').stroke().undash().restore();
    for (let s = 0; s < cards.length; s += 10) {
      const sheet = cards.slice(s, s + 10);
      doc.addPage({ size: 'A4', margin: 0 });
      sheet.forEach((c, i) => { const [x, y] = pos(i, false); front(doc, x, y, ctx(c)); cut(x, y); });
      doc.addPage({ size: 'A4', margin: 0 });
      sheet.forEach((c, i) => { const [x, y] = pos(i, true); back(doc, x, y, ctx(c)); cut(x, y); });
    }
  } else {
    for (const c of cards) {
      doc.addPage({ size: [W, H], margin: 0 }); front(doc, 0, 0, ctx(c));
      doc.addPage({ size: [W, H], margin: 0 }); back(doc, 0, 0, ctx(c));
    }
  }
  doc.end();
}
