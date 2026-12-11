/**
 * Hall tickets: two per A4 page (cut along the dotted line), each with the photo, seat number, papers with dates and a QR
 * code that opens the check page. For college-run exams only; the HSC Board and the university print their own.
 */
import PDFDocument from 'pdfkit';
import { readBytes } from './files.service.js';
import { fmtDate } from '../utils/pdfDate.js';
import { drawLogo } from './pdfBrand.js';
import { drawQr } from './pdfQr.js';

const INK = '#111827';
const MUTED = '#6b7280';
const LINE = '#d1d5db';

function ticket(doc, top, { institute, brand, window: w, t, verifyUrl }) {
  const left = 36; const W = doc.page.width; const width = W - 72; const H = 384;
  doc.rect(left, top, width, H).lineWidth(1).strokeColor(brand.color).stroke();

  const hasLogo = drawLogo(doc, brand.logo, left + 12, top + 10, 40);
  const tx = hasLogo ? left + 60 : left + 12;
  doc.fillColor(brand.color).font('Helvetica-Bold').fontSize(13).text(institute.name, tx, top + 12, { width: width - (tx - left) - 12 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text([institute.address, institute.city].filter(Boolean).join(', '), tx, doc.y, { width: width - (tx - left) - 12 });
  doc.moveTo(left, top + 56).lineTo(left + width, top + 56).lineWidth(0.75).strokeColor(LINE).stroke();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(`HALL TICKET: ${w.name.toUpperCase()}`, left, top + 64, { width, align: 'center' });

  // Photo, details, QR
  const py = top + 88;
  doc.rect(left + 12, py, 72, 88).lineWidth(0.75).strokeColor(LINE).stroke();
  if (t.photo) { try { doc.image(t.photo, left + 12, py, { fit: [72, 88], align: 'center', valign: 'center' }); } catch { /* skip a broken photo */ } } else {
    doc.fillColor(MUTED).fontSize(7).text('Paste photo', left + 12, py + 40, { width: 72, align: 'center' });
  }
  const dx = left + 96; let dy = py;
  const row = (label, value, big) => {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(label, dx, dy, { width: 92 });
    doc.fillColor(INK).font(big ? 'Helvetica-Bold' : 'Helvetica').fontSize(big ? 14 : 10).text(value || '-', dx + 92, dy - (big ? 3 : 1), { width: width - 300 });
    dy += big ? 20 : 15;
  };
  row('Seat number', t.seatNo, true);
  row('Name', t.student);
  row('PRN', t.studentCode);
  row('Class', [t.course, t.groupName].filter(Boolean).join(', '));
  row('Roll number', t.rollNo);
  row('Type', t.kind === 'repeater' ? 'Repeater' : 'Regular');
  drawQr(doc, verifyUrl, left + width - 100, py - 4, 88);
  doc.fillColor(MUTED).fontSize(7).text('Scan to check', left + width - 100, py + 86, { width: 88, align: 'center' });

  // Papers
  let y = top + 192;
  doc.rect(left + 12, y, width - 24, 16).fill('#f3f4f6');
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5);
  doc.text('Subject', left + 18, y + 4, { width: 240 }); doc.text('Date', left + 270, y + 4, { width: 110 }); doc.text('Time', left + 380, y + 4, { width: 130 });
  y += 18; doc.font('Helvetica').fontSize(9);
  for (const p of t.papers.slice(0, 9)) {
    doc.fillColor(INK).text(p.subject, left + 18, y, { width: 245, height: 12, ellipsis: true });
    doc.text(p.date ? fmtDate(p.date) : 'As per timetable', left + 270, y, { width: 110 });
    doc.text(p.time || '-', left + 380, y, { width: 130 });
    y += 13;
  }
  if (t.papers.length > 9) doc.fillColor(MUTED).fontSize(8).text(`and ${t.papers.length - 9} more`, left + 18, y);

  if (w.instructions) doc.fillColor(MUTED).fontSize(7.5).text(w.instructions, left + 12, top + H - 56, { width: width - 24, height: 22, ellipsis: true });
  const sy = top + H - 22;
  doc.moveTo(left + 18, sy).lineTo(left + 168, sy).lineWidth(0.5).strokeColor('#9ca3af').stroke();
  doc.moveTo(left + width - 168, sy).lineTo(left + width - 18, sy).stroke();
  doc.fillColor(MUTED).fontSize(8).text("Student's signature", left + 18, sy + 3, { width: 150, align: 'center' });
  doc.text('Controller of Examinations / Principal', left + width - 188, sy + 3, { width: 190, align: 'center' });
}

/** Call after the transaction has committed: photos are read from storage here. */
export async function streamHallTickets(res, { institute, brand, data, verifyBase, filename }) {
  for (const t of data.tickets) {
    t.photo = null;
    if (t.photoKey) { try { t.photo = await readBytes({ storage_key: t.photoKey }); } catch { t.photo = null; } }
  }
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: `Hall tickets: ${data.window.name}`, Author: institute.name } });
  doc.pipe(res);
  data.tickets.forEach((t, i) => {
    const slot = i % 2;
    if (slot === 0) doc.addPage();
    if (slot === 1) {
      doc.save().moveTo(20, 421).lineTo(doc.page.width - 20, 421).dash(4, { space: 4 }).lineWidth(0.5).strokeColor('#9ca3af').stroke().undash().restore();
    }
    ticket(doc, slot === 0 ? 24 : 436, { institute, brand, window: data.window, t, verifyUrl: `${verifyBase}/${t.token}` });
  });
  doc.end();
}
