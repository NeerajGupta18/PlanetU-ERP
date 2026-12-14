/**
 * The ID card desk (Phase 6): cards for students and staff, a card register, and reissues.
 *
 *   Print      the office picks people and prints. Anyone without a card in use gets one now ("first issue").
 *   Reissue    a card is lost, damaged or its details changed: the old card is cancelled (its QR code then shows
 *              "not valid") and a new numbered card is issued. A reissue fee, if any, goes into the student's fees.
 *   Cancel     a card is withdrawn (the student left, the staff member resigned) with a reason.
 *   Check      the QR code on the back opens a public page that says whether the card is in use.
 */
import { isUuid, q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { readSetup, writeSetup } from './setup.service.js';
import { LAYOUTS } from './idcard.service.js';

export const REASONS = { first: 'First card', lost: 'Lost', damaged: 'Damaged', details_changed: 'Details changed', other: 'Other' };
const TYPES = ['student', 'employee'];
const today = () => new Date().toISOString().slice(0, 10);
const day = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);

const mustType = (t) => { if (!TYPES.includes(t)) throw new HttpError(400, 'Choose students or staff.'); return t; };
const col = (t) => (t === 'student' ? 'student_id' : 'employee_id');

const STUDENT_SQL = `
  select 'student' as "holderType", s.id, s.name, s.student_code as code, s.status, c.name as course, s.section, s.roll_no as "rollNo",
         s.blood_group as "bloodGroup", s.dob, s.guardian, s.card_valid_till as "cardValidTill", s.photo_file_id as "photoFileId", ph.storage_key as "photoKey",
         k.id as "cardId", k.card_no as "cardNo", k.version, k.token, k.issued_at as "issuedAt", k.valid_till as "validTill"
  from students s left join courses c on c.id = s.course_id left join files ph on ph.id = s.photo_file_id
  left join id_cards k on k.student_id = s.id and k.revoked_at is null`;

const EMPLOYEE_SQL = `
  select 'employee' as "holderType", e.id, e.name, e.emp_code as code, 'Active' as status, d.name as department, g.name as designation,
         e.blood_group as "bloodGroup", e.join_date as "joinDate", e.photo_file_id as "photoFileId", ph.storage_key as "photoKey",
         k.id as "cardId", k.card_no as "cardNo", k.version, k.token, k.issued_at as "issuedAt", k.valid_till as "validTill"
  from employees e left join departments d on d.id = e.department_id left join designations g on g.id = e.designation_id
  left join files ph on ph.id = e.photo_file_id
  left join id_cards k on k.employee_id = e.id and k.revoked_at is null`;

const publicRow = ({ photoKey, token, guardian, ...r }) => ({ ...r, hasPhoto: !!r.photoFileId, validTill: day(r.validTill), issuedAt: r.issuedAt });

/** The people at the desk with their photo and card state. */
export async function listHolders({ type = 'student', courseId, departmentId, search } = {}) {
  mustType(type);
  const params = []; const where = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (type === 'student') {
    where.push("s.status = 'Active'");
    if (isUuid(courseId)) add('s.course_id = ?', courseId);
    if (search) add('(s.name ilike ? or s.student_code ilike ?)'.replace('?', `$${params.length + 1}`), `%${String(search).slice(0, 60)}%`);
  } else {
    if (isUuid(departmentId)) add('e.department_id = ?', departmentId);
    if (search) add('(e.name ilike ? or e.emp_code ilike ?)'.replace('?', `$${params.length + 1}`), `%${String(search).slice(0, 60)}%`);
  }
  const sql = type === 'student' ? STUDENT_SQL : EMPLOYEE_SQL;
  const order = type === 'student' ? 'c.name, s.roll_no, s.name' : 'e.emp_code';
  const { rows } = await q(`${sql} ${where.length ? `where ${where.join(' and ')}` : ''} order by ${order} limit 2000`, params);
  const list = rows.map(publicRow);
  return {
    layout: await cardLayout(),
    people: list,
    counts: { total: list.length, withPhoto: list.filter((p) => p.hasPhoto).length, withCard: list.filter((p) => p.cardId).length },
  };
}

async function validTillFor(type, holder) {
  if (type !== 'student') return null;
  if (holder.cardValidTill) return day(holder.cardValidTill);
  const setup = await readSetup();
  return setup?.academicYear?.end || null;
}

async function holder(type, id) {
  if (!isUuid(id)) throw new HttpError(404, type === 'student' ? 'Student not found.' : 'Staff member not found.');
  const sql = type === 'student' ? `${STUDENT_SQL} where s.id = $1` : `${EMPLOYEE_SQL} where e.id = $1`;
  const r = (await q(sql, [id])).rows[0];
  if (!r) throw new HttpError(404, type === 'student' ? 'Student not found.' : 'Staff member not found.');
  return r;
}

async function insertCard(type, h, { version = 1, reason = 'first', note = '', fee = 0, feeItemId = null }, actor) {
  const cardNo = `${type === 'student' ? 'S' : 'E'}-${h.code}${version > 1 ? `-${version}` : ''}`.slice(0, 60);
  const { rows: [k] } = await q(
    `insert into id_cards (holder_type, ${col(type)}, version, card_no, reason, note, fee, fee_item_id, valid_till, issued_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [type, h.id, version, cardNo, reason, note, fee, feeItemId, await validTillFor(type, h), actor?.id || null],
  );
  return k.id;
}

/** Gives a first card to everyone in the list who has no card in use. Returns how many were issued. */
export async function ensureCards(type, ids, actor) {
  mustType(type);
  const list = [...new Set((ids || []).filter(isUuid))].slice(0, 500);
  let issued = 0;
  for (const id of list) {
    const h = await holder(type, id);
    if (type === 'student' && !['Active', 'Alumni'].includes(h.status)) throw new HttpError(409, `${h.name}: an ID card can only be issued for an active or alumni record.`);
    if (h.cardId) continue;
    const { rows: [v] } = await q(`select coalesce(max(version), 0)::int as v from id_cards where ${col(type)} = $1`, [id]);
    await insertCard(type, h, { version: v.v + 1, reason: v.v ? 'other' : 'first', note: v.v ? 'New card after the last one was cancelled' : '' }, actor);
    issued += 1;
  }
  if (issued) await audit(actor, 'idcard.issue', 'id_card', null, { type, issued });
  return { issued };
}

/** The cards in use for these people, ready to draw (photo keys and tokens included: server only). */
export async function cardsFor(type, ids) {
  mustType(type);
  const list = [...new Set((ids || []).filter(isUuid))].slice(0, 500);
  if (!list.length) return [];
  const sql = type === 'student' ? `${STUDENT_SQL} where s.id = any ($1) and k.id is not null order by c.name, s.roll_no, s.name` : `${EMPLOYEE_SQL} where e.id = any ($1) and k.id is not null order by e.emp_code`;
  const { rows } = await q(sql, [list]);
  return rows.map((r) => ({
    ...r,
    validTill: day(r.validTill),
    emergency: r.guardian ? [r.guardian.fatherName || r.guardian.name, r.guardian.phone].filter(Boolean).join(', ') : '',
  }));
}

/** Lost, damaged or changed: cancel the card in use and issue the next numbered one. A fee goes into a student's fees. */
export async function reissue(type, id, body = {}, actor) {
  mustType(type);
  const reason = body.reason;
  if (!['lost', 'damaged', 'details_changed', 'other'].includes(reason)) throw new HttpError(400, 'Choose why the card is reissued: lost, damaged, details changed or other.');
  const note = String(body.note || '').trim().slice(0, 200);
  if (reason === 'other' && note.length < 3) throw new HttpError(400, 'Write a short note for "Other".');
  const fee = body.fee === '' || body.fee == null ? 0 : Number(body.fee);
  if (!Number.isFinite(fee) || fee < 0 || fee > 10000) throw new HttpError(400, 'The reissue fee must be between 0 and 10,000.');
  if (fee > 0 && type !== 'student') throw new HttpError(400, 'A reissue fee can only be charged to a student.');
  const h = await holder(type, id);
  if (type === 'student' && !['Active', 'Alumni'].includes(h.status)) throw new HttpError(409, 'An ID card can only be issued for an active or alumni record.');
  await q(`select 1 from id_cards where ${col(type)} = $1 for update`, [id]);
  const { rows: [v] } = await q(`select coalesce(max(version), 0)::int as v from id_cards where ${col(type)} = $1`, [id]);
  if (h.cardId) await q("update id_cards set revoked_at = now(), revoked_reason = $2 where id = $1", [h.cardId, `Replaced: ${REASONS[reason].toLowerCase()}`]);
  let feeItemId = null;
  if (fee > 0) {
    const { rows: [i] } = await q(
      "insert into student_fee_items (student_id, label, amount, due_date, source) values ($1, $2, $3, $4, 'manual') returning id",
      [id, `ID card reissue (${REASONS[reason].toLowerCase()})`, fee, today()],
    );
    feeItemId = i.id;
  }
  const cardId = await insertCard(type, h, { version: v.v + 1, reason, note, fee, feeItemId }, actor);
  await audit(actor, 'idcard.reissue', 'id_card', cardId, { type, holderId: id, reason, fee });
  return { card: (await register({ cardId })).cards[0] };
}

/** Withdraws the card in use (student left, staff resigned). Its QR code then shows "not valid". */
export async function cancelCard(type, id, body = {}, actor) {
  mustType(type);
  const reason = String(body.reason || '').trim();
  if (reason.length < 3) throw new HttpError(400, 'Say why the card is cancelled.');
  const h = await holder(type, id);
  if (!h.cardId) throw new HttpError(409, `${h.name} has no card in use.`);
  await q('update id_cards set revoked_at = now(), revoked_reason = $2 where id = $1', [h.cardId, reason.slice(0, 200)]);
  await audit(actor, 'idcard.cancel', 'id_card', h.cardId, { type, holderId: id });
  return { cancelled: h.cardNo };
}

/** The card register: every card issued, newest first. */
export async function register({ type, search, cardId } = {}) {
  const params = []; const where = [];
  if (TYPES.includes(type)) { params.push(type); where.push(`k.holder_type = $${params.length}`); }
  if (isUuid(cardId)) { params.push(cardId); where.push(`k.id = $${params.length}`); }
  if (search) { params.push(`%${String(search).slice(0, 60)}%`); where.push(`(coalesce(s.name, e.name) ilike $${params.length} or k.card_no ilike $${params.length})`); }
  const { rows } = await q(
    `select k.id, k.holder_type as "holderType", coalesce(s.id, e.id) as "holderId", coalesce(s.name, e.name) as name, coalesce(s.student_code, e.emp_code) as code,
            k.card_no as "cardNo", k.version, k.reason, k.note, k.fee::float8 as fee, k.valid_till as "validTill", k.issued_at as "issuedAt",
            k.revoked_at as "revokedAt", k.revoked_reason as "revokedReason", u.name as "issuedBy"
     from id_cards k left join students s on s.id = k.student_id left join employees e on e.id = k.employee_id left join users u on u.id = k.issued_by
     ${where.length ? `where ${where.join(' and ')}` : ''} order by k.issued_at desc, k.version desc limit 500`, params,
  );
  return { cards: rows.map((r) => ({ ...r, validTill: day(r.validTill), reasonLabel: REASONS[r.reason] })) };
}

export async function setEmployeePhoto(id, body = {}, actor) {
  if (!isUuid(id)) throw new HttpError(404, 'Staff member not found.');
  const sets = []; const params = [id];
  if ('fileId' in body) {
    const fileId = body.fileId || null;
    if (fileId && !(await q("select 1 from files where id = $1 and purpose = 'profile'", [fileId])).rowCount) throw new HttpError(400, 'Upload the photo first.');
    params.push(fileId); sets.push(`photo_file_id = $${params.length}`);
  }
  if ('bloodGroup' in body) {
    const bg = String(body.bloodGroup || '').trim().toUpperCase();
    if (bg && !/^(A|B|AB|O)[+-]$/.test(bg)) throw new HttpError(400, 'Blood group should look like B+ or O-.');
    params.push(bg); sets.push(`blood_group = $${params.length}`);
  }
  if (!sets.length) throw new HttpError(400, 'Nothing to change.');
  const { rowCount } = await q(`update employees set ${sets.join(', ')} where id = $1`, params);
  if (!rowCount) throw new HttpError(404, 'Staff member not found.');
  await audit(actor, 'idcard.staff_details', 'employee', id, { photo: 'fileId' in body, bloodGroup: 'bloodGroup' in body });
  return publicRow(await holder('employee', id));
}

/** What the QR on a card shows to anyone who scans it: whether it is in use, with a first name and initials. */
export async function verifyCard(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) return null;
  const { rows: [k] } = await q(
    `select k.holder_type, k.card_no, k.valid_till, k.revoked_at, s.name as s_name, s.student_code, s.status, c.name as course, e.name as e_name, e.emp_code, g.name as designation
     from id_cards k left join students s on s.id = k.student_id left join courses c on c.id = s.course_id
     left join employees e on e.id = k.employee_id left join designations g on g.id = e.designation_id where k.token = $1`, [token],
  );
  if (!k) return null;
  const full = k.s_name || k.e_name;
  const parts = String(full).split(/\s+/);
  const name = `${parts[0]}${parts.length > 1 ? ` ${parts.slice(1).map((x) => `${x[0]}.`).join(' ')}` : ''}`;
  const validTill = day(k.valid_till);
  let reason = '';
  if (k.revoked_at) reason = 'This card was cancelled or replaced by a newer card.';
  else if (k.holder_type === 'student' && k.status !== 'Active') reason = 'This student is no longer active at the institute.';
  else if (validTill && validTill < today()) reason = 'This card has expired.';
  return {
    valid: !reason, reason, name, cardNo: k.card_no, validTill,
    ...(k.holder_type === 'student' ? { studentCode: k.student_code, course: k.course } : { employeeCode: k.emp_code, course: k.designation }),
  };
}

/** Landscape (default) or portrait cards, chosen once per institute on the ID card desk. */
export async function cardLayout() {
  const s = await readSetup();
  return LAYOUTS.includes(s.idCardLayout) ? s.idCardLayout : 'horizontal';
}

export async function setCardLayout(layout, actor) {
  if (!LAYOUTS.includes(layout)) throw new HttpError(400, 'Choose horizontal or vertical cards.');
  await writeSetup({ idCardLayout: layout });
  await audit(actor, 'idcard.layout', 'institute', null, { layout });
  return { layout };
}
