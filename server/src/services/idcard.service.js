/**
 * ID cards as print-ready PDFs, built with PDFKit (no headless browser). Landscape (the default) or portrait, chosen per
 * institute on the ID card desk. One drawing of the front and back, placed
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
export const LAYOUTS = ['horizontal', 'vertical'];

// The signing officer under the signature line: the institute's signatory title (Principal, Registrar), else Principal
const signLabel = (institute) => String(institute.stamp?.signatoryTitle || institute.stamp?.signatory || 'Principal').slice(0, 24);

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
  doc.text(signLabel(institute), W - 70, H - 11, { width: 60, align: 'right' });
  doc.restore();
}

/* ------------------------------------------------------------------ vertical (portrait) cards: 2.125" x 3.375" */

const VW = H; // 153 pt wide
/** A pale tint of the brand colour (mixed with white) for the stripe under the band. */
export const tint = (hex, amount = 0.72) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return '#e5e7eb';
  const n = parseInt(m[1], 16); const mix = (v) => Math.round(v + (255 - v) * amount);
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map(mix).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const VH = W; // 242.6 pt tall

function frontV(doc, x, y, { institute, card: c, term, brand }) {
  const BRAND = brand.color || DEFAULT_BRAND;
  const staff = c.holderType === 'employee';
  doc.save();
  doc.translate(x, y);
  doc.rect(0, 0, VW, VH).fill('#ffffff');
  // Top band: a slot mark for the lanyard punch, the logo, the college name
  doc.rect(0, 0, VW, 62).fill(BRAND);
  doc.roundedRect(VW / 2 - 14, 5, 28, 4, 2).fill('#ffffff', 0.55);
  doc.fillOpacity(1);
  let ty = 13;
  if (brand.logo) {
    doc.circle(VW / 2, 25, 12.5).fill('#ffffff');
    if (drawLogo(doc, brand.logo, VW / 2 - 10.5, 14.5, 21)) ty = 40;
  }
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(6.4)
    .text(institute.name.toUpperCase(), 8, ty, { width: VW - 16, align: 'center', height: 16, ellipsis: true });
  doc.rect(0, 62, VW, 11).fill(tint(BRAND));
  doc.fillColor(BRAND).font('Helvetica-Bold').fontSize(6)
    .text(staff ? 'STAFF IDENTITY CARD' : `${(term?.student || 'Student').toUpperCase()} IDENTITY CARD`, 0, 65, { width: VW, align: 'center' });

  // Photo, centred
  const pw = 62; const ph = 74; const px = (VW - pw) / 2; const py = 80;
  doc.rect(px - 1.5, py - 1.5, pw + 3, ph + 3).lineWidth(1).stroke(BRAND);
  if (c.photo) {
    try { doc.image(c.photo, px, py, { fit: [pw, ph], align: 'center', valign: 'center' }); } catch { /* a broken picture is left out */ }
  } else { doc.fontSize(7).fillColor('#9ca3af').text('Photo', px, py + ph / 2 - 4, { width: pw, align: 'center' }); }

  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9.5).text(c.name, 6, 160, { width: VW - 12, align: 'center', height: 24, ellipsis: true });
  let ly = doc.y > 172 ? 184 : 174;
  doc.font('Helvetica').fontSize(6.6).fillColor('#374151');
  const line = (label, val) => {
    if (!val) return;
    doc.font('Helvetica').fontSize(6.6).fillColor('#6b7280').text(`${label}`, 12, ly, { width: 52, lineBreak: false });
    // A long value (a long PRN or class name) gets a slightly smaller font before it is ever cut short
    const v = String(val); const w = VW - 76;
    doc.font('Helvetica-Bold');
    let size = 6.6;
    while (size > 5 && doc.fontSize(size).widthOfString(v) > w) size -= 0.2;
    doc.fillColor('#111827').text(v, 64, ly + (6.6 - size) / 2, { width: w, height: 8, ellipsis: true, lineBreak: false });
    doc.fontSize(6.6);
    ly += 9.5;
  };
  if (staff) {
    line('Staff code', c.code);
    line('Designation', c.designation);
    line('Department', c.department);
  } else {
    line('PRN', c.code);
    line(term?.course || 'Class', [c.course, c.section].filter(Boolean).join(' - '));
    line('Roll no.', c.rollNo);
  }
  line('Blood group', c.bloodGroup);

  // Foot band: valid till and card number
  doc.rect(0, VH - 16, VW, 16).fill(BRAND);
  doc.fillColor('#ffffff').font('Helvetica').fontSize(5.8)
    .text([c.validTill ? `Valid till ${fmtDate(c.validTill)}` : null, c.version > 1 ? `Card ${c.cardNo}` : null].filter(Boolean).join('   ·   ') || ' ', 4, VH - 11, { width: VW - 8, align: 'center', lineBreak: false });
  doc.restore();
}

function backV(doc, x, y, { institute, card: c, brand, verifyUrl }) {
  const BRAND = brand.color || DEFAULT_BRAND;
  doc.save();
  doc.translate(x, y);
  doc.rect(0, 0, VW, VH).fill('#ffffff');
  doc.rect(0, 0, VW, 14).fill(BRAND);
  doc.roundedRect(VW / 2 - 14, 5, 28, 4, 2).fill('#ffffff', 0.55);
  doc.fillOpacity(1);
  const qr = 74;
  drawQr(doc, verifyUrl, (VW - qr) / 2, 22, qr);
  doc.fontSize(5.6).font('Helvetica').fillColor('#6b7280').text('Scan to check this card', 0, 22 + qr + 1, { width: VW, align: 'center' });
  let ly = 112;
  const line = (label, val) => {
    if (!val) return;
    doc.font('Helvetica').fillColor('#6b7280').fontSize(6).text(label, 10, ly, { width: VW - 20 });
    doc.font('Helvetica-Bold').fillColor('#111827').fontSize(6.6).text(String(val), 10, ly + 7.5, { width: VW - 20, height: 8, ellipsis: true, lineBreak: false });
    ly += 19;
  };
  if (c.holderType === 'student') {
    line('Date of birth', c.dob ? fmtDate(c.dob) : null);
    line('Emergency contact', c.emergency);
  } else {
    line('Joined', c.joinDate ? fmtDate(c.joinDate) : null);
  }
  ly = Math.max(ly, 150);
  doc.moveTo(10, ly).lineTo(VW - 10, ly).lineWidth(0.5).stroke('#d1d5db');
  doc.font('Helvetica-Bold').fontSize(6).fillColor('#111827').text('If found, please return to:', 10, ly + 5, { width: VW - 20 });
  doc.font('Helvetica').fontSize(5.8).fillColor('#374151');
  doc.text(institute.name, 10, ly + 13, { width: VW - 20, height: 14, ellipsis: true });
  doc.text([institute.address, institute.city].filter(Boolean).join(', ') || '-', 10, doc.y + 1, { width: VW - 20, height: 14, ellipsis: true });
  doc.text([institute.phone, institute.email].filter(Boolean).join('  ·  '), 10, doc.y + 1, { width: VW - 20, height: 8, ellipsis: true, lineBreak: false });
  doc.moveTo(VW - 70, VH - 30).lineTo(VW - 10, VH - 30).lineWidth(0.5).stroke('#9ca3af');
  doc.fontSize(5.6).fillColor('#6b7280').text(signLabel(institute), VW - 70, VH - 27, { width: 60, align: 'center' });
  doc.fontSize(5).text('Property of the institute. Return on leaving.', 10, VH - 13, { width: VW - 20, align: 'center' });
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
export async function streamCards(res, { institute, brand, term, cards, format = 'pvc', layout = 'horizontal', verifyBase, filename }) {
  if (!cards.length) throw new HttpError(404, 'No cards to print.');
  await loadPhotos(cards);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: `ID cards: ${institute.name}`, Author: institute.name } });
  doc.pipe(res);
  const ctx = (c) => ({ institute, card: c, term, brand, verifyUrl: `${verifyBase}/${c.token}` });
  const vertical = layout === 'vertical';
  const cw = vertical ? VW : W; const ch = vertical ? VH : H;
  const drawFront = vertical ? frontV : front; const drawBack = vertical ? backV : back;
  if (format === 'a4') {
    // Landscape cards: 2 x 5 = 10 a sheet. Portrait cards: 3 x 3 = 9 a sheet.
    const cols = vertical ? 3 : 2; const rows = vertical ? 3 : 5; const per = cols * rows;
    const PW = 595.28; const PH = 841.89; const gx = 14; const gy = vertical ? 12 : 8;
    const mx = (PW - (cols * cw + (cols - 1) * gx)) / 2; const my = (PH - (rows * ch + (rows - 1) * gy)) / 2;
    const pos = (i, mirror) => { const col = i % cols; const row = Math.floor(i / cols); return [mx + (mirror ? cols - 1 - col : col) * (cw + gx), my + row * (ch + gy)]; };
    const cut = (x, y) => doc.save().rect(x - 0.5, y - 0.5, cw + 1, ch + 1).lineWidth(0.3).dash(2, { space: 2 }).strokeColor('#9ca3af').stroke().undash().restore();
    for (let s = 0; s < cards.length; s += per) {
      const sheet = cards.slice(s, s + per);
      doc.addPage({ size: 'A4', margin: 0 });
      sheet.forEach((c, i) => { const [x, y] = pos(i, false); drawFront(doc, x, y, ctx(c)); cut(x, y); });
      doc.addPage({ size: 'A4', margin: 0 });
      sheet.forEach((c, i) => { const [x, y] = pos(i, true); drawBack(doc, x, y, ctx(c)); cut(x, y); });
    }
  } else {
    for (const c of cards) {
      doc.addPage({ size: [cw, ch], margin: 0 }); drawFront(doc, 0, 0, ctx(c));
      doc.addPage({ size: [cw, ch], margin: 0 }); drawBack(doc, 0, 0, ctx(c));
    }
  }
  doc.end();
}
