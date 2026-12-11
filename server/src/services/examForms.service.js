/**
 * Exam forms and hall tickets (Phase 5).
 *
 * The office opens a "round" of exam forms for some classes. Students fill the form on their phone (or the office fills it
 * for the whole class in one click). Eligibility is checked from the database: active student, attendance at least the
 * minimum, and other fees paid when the round asks for it. The exam fee goes into the student's fees, so it is paid at
 * the fee counter or online like any other fee. The office approves forms once the fee is paid.
 *
 * What happens next depends on who runs the exam (the round's mode):
 *   board       HSC Board. The college exports the list for the board portal. The board issues the hall ticket.
 *   university  affiliated university (SPPU). Same as the board: export the list.
 *   autonomous  the college runs it (autonomous colleges, internal exams). Seat numbers and hall tickets with a QR code.
 */
import { isUuid, q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { isISO } from '../utils/dates.js';
import { csvCell } from '../utils/csv.js';
import { readSetup } from './setup.service.js';
import { studentOverview } from './attendance.service.js';
import { studentFees } from './fees.service.js';
import { JUNIOR_STREAMS } from '../config/collegeTemplates.js';

export const MODES = ['board', 'university', 'autonomous'];
export const MODE_LABEL = { board: 'HSC Board', university: 'Affiliated university', autonomous: 'College (autonomous or internal)' };

const today = () => new Date().toISOString().slice(0, 10);
const day = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
const money = (v, label) => {
  const n = v === '' || v == null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new HttpError(400, `${label} must be an amount between 0 and 10,00,000.`);
  return Math.round(n * 100) / 100;
};

const WINDOW_SQL = `
  select w.id, w.name, w.mode, w.course_ids as "courseIds", w.exam_id as "examId", e.name as "examName",
         w.opens_on as "opensOn", w.closes_on as "closesOn", w.late_until as "lateUntil",
         w.fee::float8 as fee, w.late_fee::float8 as "lateFee", w.min_attendance::float8 as "minAttendance",
         w.require_no_dues as "requireNoDues", w.seat_prefix as "seatPrefix", w.instructions, w.status, w.created_at as "createdAt",
         (select coalesce(array_agg(c.name order by c.name), '{}') from courses c where c.id = any (w.course_ids)) as courses
  from exam_form_windows w left join exams e on e.id = w.exam_id`;

const tidy = (w) => w && ({ ...w, opensOn: day(w.opensOn), closesOn: day(w.closesOn), lateUntil: day(w.lateUntil) });

async function mustWindow(id, { lock = false } = {}) {
  if (!isUuid(id)) throw new HttpError(404, 'Exam form round not found.');
  if (lock) await q('select 1 from exam_form_windows where id = $1 for update', [id]);
  const w = tidy((await q(`${WINDOW_SQL} where w.id = $1`, [id])).rows[0]);
  if (!w) throw new HttpError(404, 'Exam form round not found.');
  return w;
}

/** Whether forms can be filled today, and whether today's forms pay the late fee. */
export function windowState(w, on = today()) {
  if (w.status !== 'open') return { open: false, late: false, label: 'Closed' };
  if (on < w.opensOn) return { open: false, late: false, label: `Opens ${w.opensOn}` };
  if (on <= w.closesOn) return { open: true, late: false, label: 'Open' };
  if (w.lateUntil && on <= w.lateUntil) return { open: true, late: true, label: 'Open with late fee' };
  return { open: false, late: false, label: 'Last date passed' };
}

/** The mode the college's own setup suggests for a class: junior college = HSC Board, degree = university or autonomous. */
export async function suggestMode(courseIds = []) {
  const setup = await readSetup();
  const body = setup?.college?.examBody || {};
  const ids = courseIds.filter(isUuid);
  const { rows } = ids.length ? await q('select level from courses where id = any ($1)', [ids]) : { rows: [] };
  const level = rows.find((r) => r.level)?.level || (setup?.college?.levels || [])[0];
  if (level === 'junior') return 'board';
  if (body.degree === 'autonomous') return 'autonomous';
  if (body.degree === 'affiliated') return 'university';
  return 'autonomous';
}

/* ------------------------------------------------------------------ rounds (windows) */

function cleanWindow(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 120) throw new HttpError(400, 'Give the exam a name, for example "HSC February 2027".');
  if (!MODES.includes(b.mode)) throw new HttpError(400, 'Choose who runs the exam: HSC Board, the university, or the college.');
  const courseIds = [...new Set(Array.isArray(b.courseIds) ? b.courseIds : [])];
  if (!courseIds.length || courseIds.some((c) => !isUuid(c))) throw new HttpError(400, 'Choose at least one class.');
  for (const [k, l] of [['opensOn', 'opening date'], ['closesOn', 'last date']]) if (!isISO(b[k])) throw new HttpError(400, `Give the ${l}.`);
  if (b.closesOn < b.opensOn) throw new HttpError(400, 'The last date cannot be before the opening date.');
  const lateUntil = b.lateUntil ? String(b.lateUntil) : null;
  if (lateUntil && (!isISO(lateUntil) || lateUntil < b.closesOn)) throw new HttpError(400, 'The late-fee date must be after the last date.');
  let minAttendance = null;
  if (b.minAttendance !== '' && b.minAttendance != null) {
    minAttendance = Number(b.minAttendance);
    if (!Number.isFinite(minAttendance) || minAttendance < 0 || minAttendance > 100) throw new HttpError(400, 'Minimum attendance must be between 0 and 100.');
  }
  return {
    name, mode: b.mode, courseIds, examId: isUuid(b.examId) ? b.examId : null,
    opensOn: b.opensOn, closesOn: b.closesOn, lateUntil,
    fee: money(b.fee, 'Exam fee'), lateFee: lateUntil ? money(b.lateFee, 'Late fee') : 0,
    minAttendance, requireNoDues: b.requireNoDues === true,
    seatPrefix: String(b.seatPrefix || '').trim().toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, 12),
    instructions: String(b.instructions || '').trim().slice(0, 1000),
  };
}

export async function listWindows() {
  const { rows } = await q(`
    select x.*, coalesce(f.total, 0)::int as forms, coalesce(f.approved, 0)::int as approved,
           coalesce(f.waiting, 0)::int as waiting, coalesce(f.unpaid, 0)::int as unpaid
    from (${WINDOW_SQL}) x
    left join lateral (
      select count(*) as total, count(*) filter (where ef.status = 'approved') as approved,
             count(*) filter (where ef.status = 'submitted') as waiting,
             count(*) filter (where ef.status = 'submitted' and i.status in ('unpaid', 'partial')) as unpaid
      from exam_forms ef left join student_fee_items i on i.id = ef.fee_item_id where ef.window_id = x.id
    ) f on true
    order by x."createdAt" desc`);
  return rows.map((w) => ({ ...tidy(w), state: windowState(tidy(w)) }));
}

export async function createWindow(body = {}, admin) {
  const w = cleanWindow(body);
  const { rows: courses } = await q('select id from courses where id = any ($1)', [w.courseIds]);
  if (courses.length !== w.courseIds.length) throw new HttpError(400, 'One of the classes was not found.');
  if (w.examId && !(await q('select 1 from exams where id = $1', [w.examId])).rowCount) throw new HttpError(400, 'The linked exam was not found.');
  const { rows: [r] } = await q(
    `insert into exam_form_windows (name, mode, course_ids, exam_id, opens_on, closes_on, late_until, fee, late_fee, min_attendance, require_no_dues, seat_prefix, instructions, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
    [w.name, w.mode, w.courseIds, w.examId, w.opensOn, w.closesOn, w.lateUntil, w.fee, w.lateFee, w.minAttendance, w.requireNoDues, w.seatPrefix, w.instructions, admin?.id || null],
  );
  await audit(admin, 'examform.window_create', 'exam_form_window', r.id, { name: w.name, mode: w.mode });
  return mustWindow(r.id);
}

/** Dates, rules and open/closed can change; the classes, mode and fee are fixed once forms exist. */
export async function updateWindow(id, body = {}, admin) {
  const cur = await mustWindow(id, { lock: true });
  const forms = (await q('select count(*)::int as n from exam_forms where window_id = $1', [id])).rows[0].n;
  if (body.status && Object.keys(body).length === 1) {
    if (!['open', 'closed'].includes(body.status)) throw new HttpError(400, 'Status must be open or closed.');
    await q('update exam_form_windows set status = $1 where id = $2', [body.status, id]);
  } else {
    const w = cleanWindow({ ...cur, ...body });
    if (forms && (w.mode !== cur.mode || w.fee !== cur.fee || w.lateFee !== cur.lateFee || w.courseIds.slice().sort().join() !== cur.courseIds.slice().sort().join())) {
      throw new HttpError(409, 'Forms have already been filled, so the classes, who runs the exam and the fees cannot change. Close this round and open a new one.');
    }
    await q(
      `update exam_form_windows set name = $2, mode = $3, course_ids = $4, exam_id = $5, opens_on = $6, closes_on = $7, late_until = $8,
              fee = $9, late_fee = $10, min_attendance = $11, require_no_dues = $12, seat_prefix = $13, instructions = $14 where id = $1`,
      [id, w.name, w.mode, w.courseIds, w.examId, w.opensOn, w.closesOn, w.lateUntil, w.fee, w.lateFee, w.minAttendance, w.requireNoDues, w.seatPrefix, w.instructions],
    );
  }
  await audit(admin, 'examform.window_update', 'exam_form_window', id, body.status ? { status: body.status } : {});
  return mustWindow(id);
}

export async function deleteWindow(id, admin) {
  await mustWindow(id);
  const { rows: [f] } = await q('select count(*)::int as n from exam_forms where window_id = $1', [id]);
  if (f.n) throw new HttpError(409, `${f.n} form${f.n === 1 ? ' has' : 's have'} been filled. Close the round instead of deleting it.`);
  await q('delete from exam_form_windows where id = $1', [id]);
  await audit(admin, 'examform.window_delete', 'exam_form_window', id, {});
}

/* ------------------------------------------------------------------ eligibility and subjects */

async function studentRow(id) {
  const { rows: [s] } = await q(
    `select s.id, s.name, s.student_code as code, s.roll_no as "rollNo", s.enrollment_no as "enrollmentNo", s.status, s.course_id as "courseId",
            s.semester, s.attendance, s.category, s.gender, s.dob, s.subject_group_id as "subjectGroupId", c.name as course, c.level, c.stream, g.name as "groupName", g.subjects as "groupSubjects"
     from students s left join courses c on c.id = s.course_id left join subject_groups g on g.id = s.subject_group_id where s.id = $1`, [id],
  );
  return s;
}

/**
 * The subjects a student can put on the form ({ options, defaults }): the linked exam's papers; else, in junior
 * college, the stream's compulsory subjects and their subject group (ticked) plus the second languages to pick from;
 * else their subject group; else nothing to choose.
 */
export async function subjectOptions(w, s) {
  if (w.examId) {
    const { rows } = await q('select subject from exam_papers where exam_id = $1 order by lower(subject)', [w.examId]);
    if (rows.length) { const all = rows.map((r) => r.subject); return { options: all, defaults: all }; }
  }
  const group = Array.isArray(s.groupSubjects) ? s.groupSubjects : [];
  const stream = s.level === 'junior' ? Object.values(JUNIOR_STREAMS).find((x) => x.name.toLowerCase() === String(s.stream || '').toLowerCase()) : null;
  if (stream) {
    const defaults = [...new Set([...stream.compulsory, ...group])];
    return { options: [...new Set([...stream.compulsory, ...(stream.languages || []), ...group])], defaults };
  }
  return { options: group, defaults: group };
}

/** Every reason the student cannot fill this form, worked out from the records. An empty list means eligible. */
export async function eligibility(w, s, { feeItemId = null } = {}) {
  const reasons = [];
  if (!w.courseIds.includes(s.courseId)) reasons.push('This exam is not for your class.');
  if (s.status !== 'Active') reasons.push('Only active students can fill the exam form.');
  const out = { reasons, attendance: null, otherDues: 0 };
  if (w.minAttendance != null) {
    const o = await studentOverview(s.id, s.attendance || []);
    out.attendance = o.total > 0 ? o.overall : null;
    if (o.total > 0 && Number(o.overall) < w.minAttendance) reasons.push(`Needs ${w.minAttendance}% attendance (now ${o.overall}%).`);
  }
  if (w.requireNoDues) {
    const f = await studentFees(s.id);
    const examFee = f.items.find((i) => i.id === feeItemId);
    const owed = Math.round((f.summary.outstanding - (examFee ? Number(examFee.amount) - Number(examFee.paid) : 0)) * 100) / 100;
    out.otherDues = Math.max(owed, 0);
    if (owed > 0) reasons.push(`Pay the other fees due first (Rs. ${owed.toLocaleString('en-IN')}).`);
  }
  return out;
}

/* ------------------------------------------------------------------ filling forms */

const FORM_SQL = `
  select f.id, f.window_id as "windowId", f.student_id as "studentId", f.kind, f.subjects, f.status, f.late, f.seat_no as "seatNo",
         f.reason, f.submitted_at as "submittedAt", f.decided_at as "decidedAt", f.token,
         s.name as student, s.student_code as "studentCode", s.roll_no as "rollNo", s.category, c.name as course,
         i.id as "feeItemId", i.amount::float8 as "feeAmount", i.status as "feeStatus",
         coalesce((select sum(a.amount) from payment_allocations a where a.fee_item_id = i.id), 0)::float8 as "feePaid"
  from exam_forms f join students s on s.id = f.student_id left join courses c on c.id = s.course_id
  left join student_fee_items i on i.id = f.fee_item_id`;

const feeSettled = (f) => !f.feeItemId || ['paid', 'waived'].includes(f.feeStatus);
const shape = (f) => ({ ...f, feePaidUp: feeSettled(f) });

/**
 * Files one student's form and puts the exam fee into their fees. `byOffice` lets the office fill it outside the dates
 * (while the round is open) and, for the institute admin only, past an eligibility rule with a written reason.
 */
export async function submitForm(windowId, studentId, body = {}, actor, { byOffice = false, canOverride = false } = {}) {
  const w = await mustWindow(windowId);
  const st = windowState(w);
  if (w.status !== 'open') throw new HttpError(409, 'This exam form round is closed.');
  if (!byOffice && !st.open) throw new HttpError(409, st.label === 'Last date passed' ? 'The last date for this exam form has passed. Please contact the exam cell.' : `The exam form is not open yet (${st.label}).`);
  const s = await studentRow(studentId);
  if (!s) throw new HttpError(404, 'Student not found.');
  if (!w.courseIds.includes(s.courseId)) throw new HttpError(404, 'This exam is not for this class.');
  if ((await q('select 1 from exam_forms where window_id = $1 and student_id = $2', [windowId, studentId])).rowCount) {
    throw new HttpError(409, `${byOffice ? `${s.name} has` : 'You have'} already filled this exam form.`);
  }
  const el = await eligibility(w, s);
  let reason = '';
  if (el.reasons.length) {
    const override = String(body.overrideReason || '').trim();
    if (!(canOverride && override.length >= 5)) throw new HttpError(409, `Not eligible: ${el.reasons.join(' ')}`);
    reason = `Allowed by the office: ${override}`.slice(0, 300);
  }
  const { options: all, defaults } = await subjectOptions(w, s);
  let subjects = Array.isArray(body.subjects) ? [...new Set(body.subjects.map((x) => String(x).trim()).filter(Boolean))] : defaults;
  if (all.length) {
    if (subjects.some((x) => !all.includes(x))) throw new HttpError(400, 'Choose subjects from the list.');
    if (!subjects.length) throw new HttpError(400, 'Choose at least one subject.');
  } else subjects = subjects.slice(0, 12).map((x) => x.slice(0, 60));
  const kind = body.kind === 'repeater' ? 'repeater' : 'regular';
  const late = st.late || (st.label === 'Last date passed' && w.lateFee > 0);
  const amount = Math.round((w.fee + (late ? w.lateFee : 0)) * 100) / 100;
  let feeItemId = null;
  if (amount > 0) {
    const { rows: [i] } = await q(
      "insert into student_fee_items (student_id, label, amount, due_date, source) values ($1, $2, $3, $4, 'manual') returning id",
      [studentId, `Exam form fee: ${w.name}${late ? ' (with late fee)' : ''}`.slice(0, 200), amount, w.lateUntil || w.closesOn],
    );
    feeItemId = i.id;
  }
  const { rows: [f] } = await q(
    `insert into exam_forms (window_id, student_id, kind, subjects, fee_item_id, late, reason, filled_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [windowId, studentId, kind, subjects, feeItemId, late, reason, actor?.id || null],
  );
  await audit(actor, 'examform.submit', 'exam_form', f.id, { windowId, studentId, byOffice, override: !!reason });
  return shape((await q(`${FORM_SQL} where f.id = $1`, [f.id])).rows[0]);
}

/** The office fills the form for every eligible student of the round's classes who has not filled it yet. */
export async function fillForAll(windowId, actor) {
  const w = await mustWindow(windowId);
  if (w.status !== 'open') throw new HttpError(409, 'This exam form round is closed.');
  const { rows } = await q(
    `select s.id, s.name from students s where s.course_id = any ($1) and s.status = 'Active'
       and not exists (select 1 from exam_forms f where f.window_id = $2 and f.student_id = s.id) order by s.name`,
    [w.courseIds, windowId],
  );
  let created = 0; const skipped = [];
  for (const s of rows) {
    await q('savepoint fill_one');
    try { await submitForm(windowId, s.id, {}, actor, { byOffice: true }); await q('release savepoint fill_one'); created += 1; } catch (err) {
      await q('rollback to savepoint fill_one');
      if (!(err instanceof HttpError)) throw err;
      skipped.push({ studentId: s.id, name: s.name, reason: err.message.replace(/^Not eligible: /, '') });
    }
  }
  return { created, skipped };
}

export async function listForms(windowId, { status, search } = {}) {
  const w = await mustWindow(windowId);
  const params = [windowId]; const where = ['f.window_id = $1'];
  if (['submitted', 'approved', 'rejected'].includes(status)) { params.push(status); where.push(`f.status = $${params.length}`); }
  if (search) { params.push(`%${String(search).slice(0, 60)}%`); where.push(`(s.name ilike $${params.length} or s.student_code ilike $${params.length} or f.seat_no ilike $${params.length})`); }
  const { rows } = await q(`${FORM_SQL} where ${where.join(' and ')} order by c.name, nullif(regexp_replace(s.roll_no, '\\D', '', 'g'), '')::numeric nulls last, s.name`, params);
  const { rows: [m] } = await q(
    `select count(*)::int as "notFilled" from students s where s.course_id = any ($1) and s.status = 'Active'
       and not exists (select 1 from exam_forms f where f.window_id = $2 and f.student_id = s.id)`, [w.courseIds, windowId],
  );
  return { window: { ...w, state: windowState(w) }, forms: rows.map(shape), notFilled: m.notFilled };
}

/* ------------------------------------------------------------------ approving */

async function nextSeat(w) {
  const { rows: [r] } = await q(
    `select coalesce(max(nullif(regexp_replace(seat_no, '\\D', '', 'g'), '')::int), 0) + 1 as n
     from exam_forms where window_id = $1 and seat_no is not null`, [w.id],
  );
  return `${w.seatPrefix}${String(r.n).padStart(4, '0')}`;
}

/**
 * Approves or rejects forms. An approval needs the exam fee paid; in a college-run exam it also gives the seat number.
 * A rejection needs a reason, and an unpaid exam fee is let off so the student is not asked for it.
 */
export async function decide(windowId, body = {}, admin) {
  const w = await mustWindow(windowId, { lock: true });
  const action = body.action;
  if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'Choose approve or reject.');
  const reason = String(body.reason || '').trim();
  if (action === 'reject' && reason.length < 3) throw new HttpError(400, 'Say why the form is rejected. The student sees this.');
  let ids = Array.isArray(body.ids) ? body.ids.filter(isUuid) : [];
  if (body.allReady === true) {
    ids = (await q(`${FORM_SQL} where f.window_id = $1 and f.status = 'submitted'`, [windowId])).rows.filter(feeSettled).map((f) => f.id);
  }
  if (!ids.length) throw new HttpError(400, body.allReady ? 'No form is ready: every waiting form still has its exam fee unpaid.' : 'Choose at least one form.');
  const { rows } = await q(`${FORM_SQL} where f.window_id = $1 and f.id = any ($2) order by c.name, s.roll_no, s.name`, [windowId, ids]);
  let done = 0; const skipped = [];
  for (const f of rows) {
    if (f.status !== 'submitted') { skipped.push({ name: f.student, reason: `Already ${f.status}.` }); continue; }
    if (action === 'approve') {
      if (!feeSettled(f)) { skipped.push({ name: f.student, reason: 'Exam fee not paid yet.' }); continue; }
      const seat = w.mode === 'autonomous' ? await nextSeat(w) : null;
      await q("update exam_forms set status = 'approved', seat_no = $2, decided_by = $3, decided_at = now() where id = $1", [f.id, seat, admin?.id || null]);
    } else {
      await q("update exam_forms set status = 'rejected', reason = $2, decided_by = $3, decided_at = now() where id = $1", [f.id, reason.slice(0, 300), admin?.id || null]);
      if (f.feeItemId && f.feeStatus === 'unpaid') await q("update student_fee_items set status = 'waived', waived_reason = 'Exam form rejected' where id = $1", [f.feeItemId]);
    }
    done += 1;
  }
  await audit(admin, `examform.${action}`, 'exam_form_window', windowId, { done, skipped: skipped.length });
  return { done, skipped };
}

/* ------------------------------------------------------------------ the student's side */

export async function myExamForms(studentId) {
  const s = await studentRow(studentId);
  if (!s) throw new HttpError(404, 'Student not found.');
  const { rows: ws } = await q(`${WINDOW_SQL} where $1 = any (w.course_ids) order by w.closes_on desc limit 10`, [s.courseId]);
  const out = [];
  for (const raw of ws) {
    const w = tidy(raw);
    const form = (await q(`${FORM_SQL} where f.window_id = $1 and f.student_id = $2`, [w.id, studentId])).rows[0];
    const state = windowState(w);
    if (!form && !state.open) continue; // closed rounds the student never filled are noise
    const el = form ? null : await eligibility(w, s);
    out.push({
      id: w.id, name: w.name, mode: w.mode, modeLabel: MODE_LABEL[w.mode], examName: w.examName, opensOn: w.opensOn, closesOn: w.closesOn, lateUntil: w.lateUntil,
      fee: w.fee, lateFee: w.lateFee, instructions: w.instructions, state,
      ...(form ? { subjects: form.subjects, defaults: form.subjects } : await (async () => { const o = await subjectOptions(w, s); return { subjects: o.options, defaults: o.defaults }; })()),
      eligible: el ? el.reasons.length === 0 : true, reasons: el ? el.reasons : [],
      form: form ? (({ token, ...rest }) => shape(rest))(form) : null,
      hallTicket: !!form && form.status === 'approved' && w.mode === 'autonomous',
    });
  }
  return { windows: out };
}

/* ------------------------------------------------------------------ hall tickets */

/** Data for hall tickets: one form (a student's own) or every approved form of a round. College-run exams only. */
export async function hallTicketData(windowId, { formId, studentId } = {}) {
  const w = await mustWindow(windowId);
  if (w.mode !== 'autonomous') {
    throw new HttpError(409, `The ${w.mode === 'board' ? 'HSC Board' : 'university'} issues the hall ticket for this exam. Download the list for their portal instead.`);
  }
  const params = [windowId]; const where = ["f.window_id = $1", "f.status = 'approved'"];
  if (formId) { params.push(formId); where.push(`f.id = $${params.length}`); }
  if (studentId) { params.push(studentId); where.push(`f.student_id = $${params.length}`); }
  const { rows } = await q(
    `${FORM_SQL.replace('from exam_forms f', ', s.photo_file_id as "photoFileId", s.enrollment_no as "enrollmentNo", g.name as "groupName", ph.storage_key as "photoKey" from exam_forms f')}
     left join subject_groups g on g.id = s.subject_group_id left join files ph on ph.id = s.photo_file_id
     where ${where.join(' and ')} order by f.seat_no`, params,
  );
  if (!rows.length) throw new HttpError(studentId ? 409 : 404, studentId ? 'Your hall ticket is ready once the exam cell approves your form.' : 'No approved forms yet.');
  const papers = w.examId ? (await q(
    `select subject, paper_date as "date", paper_time as "time" from exam_papers where exam_id = $1 order by paper_date nulls last, lower(subject)`, [w.examId],
  )).rows.map((p) => ({ ...p, date: day(p.date) })) : [];
  return { window: w, tickets: rows.map((f) => ({ ...f, papers: papers.length ? papers.filter((p) => f.subjects.includes(p.subject)) : f.subjects.map((x) => ({ subject: x })) })) };
}

/** Paper dates and times printed on the hall ticket. They can be set even after the exam is published. */
export async function setPaperSchedule(windowId, list = [], admin) {
  const w = await mustWindow(windowId);
  if (!w.examId) throw new HttpError(400, 'Link an exam to this round first; its papers become the timetable.');
  let n = 0;
  for (const p of Array.isArray(list) ? list : []) {
    if (!isUuid(p.id)) continue;
    const date = p.date ? String(p.date) : null;
    if (date && !isISO(date)) throw new HttpError(400, 'A paper date is not a valid date.');
    const time = String(p.time || '').trim().slice(0, 40) || null;
    n += (await q('update exam_papers set paper_date = $1, paper_time = $2 where id = $3 and exam_id = $4', [date, time, p.id, w.examId])).rowCount;
  }
  await audit(admin, 'examform.timetable', 'exam_form_window', windowId, { papers: n });
  return paperSchedule(windowId);
}

export async function paperSchedule(windowId) {
  const w = await mustWindow(windowId);
  if (!w.examId) return { papers: [] };
  const { rows } = await q('select id, subject, paper_date as "date", paper_time as "time" from exam_papers where exam_id = $1 order by paper_date nulls last, lower(subject)', [w.examId]);
  return { papers: rows.map((p) => ({ ...p, date: day(p.date) })) };
}

/** What the QR code on a hall ticket shows to anyone who scans it: enough to check the ticket is real, nothing more. */
export async function verifyHallTicket(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) return null;
  const { rows: [r] } = await q(
    `select f.status, f.seat_no as "seatNo", s.name, s.student_code as "studentCode", c.name as course, w.name as exam, w.mode
     from exam_forms f join exam_form_windows w on w.id = f.window_id join students s on s.id = f.student_id left join courses c on c.id = s.course_id
     where f.token = $1`, [token],
  );
  if (!r || r.mode !== 'autonomous') return null;
  const first = String(r.name).split(/\s+/)[0];
  const rest = String(r.name).split(/\s+/).slice(1).map((x) => `${x[0]}.`).join(' ');
  return { valid: r.status === 'approved', name: `${first}${rest ? ` ${rest}` : ''}`, studentCode: r.studentCode, course: r.course, exam: r.exam, seatNo: r.seatNo };
}

/* ------------------------------------------------------------------ the list for the board or university portal */

export async function exportCsv(windowId, { status = 'approved' } = {}) {
  const w = await mustWindow(windowId);
  const where = status === 'all' ? '' : "and f.status = 'approved'";
  const { rows } = await q(
    `select s.student_code, s.enrollment_no, s.roll_no, s.name, s.gender, s.dob, s.category, c.name as course, g.name as grp,
            f.kind, f.subjects, f.status, f.seat_no, i.status as fee_status, i.amount::float8 as fee
     from exam_forms f join students s on s.id = f.student_id left join courses c on c.id = s.course_id
     left join subject_groups g on g.id = s.subject_group_id left join student_fee_items i on i.id = f.fee_item_id
     where f.window_id = $1 ${where} order by c.name, nullif(regexp_replace(s.roll_no, '\\D', '', 'g'), '')::numeric nulls last, s.name`, [windowId],
  );
  const head = ['Sr', 'PRN', 'Enrolment no', 'Roll no', 'Name', 'Gender', 'Date of birth', 'Category', 'Class', 'Subject group', 'Regular or repeater', 'Subjects', 'Exam fee', 'Fee status', 'Form status', 'Seat no'];
  const lines = rows.map((r, i) => [i + 1, r.student_code, r.enrollment_no, r.roll_no, r.name, r.gender, day(r.dob), r.category, r.course, r.grp,
    r.kind, (r.subjects || []).join('; '), r.fee ?? 0, r.fee_status || 'no fee', r.status, r.seat_no].map(csvCell).join(','));
  return { filename: `${w.name.replace(/[^A-Za-z0-9]+/g, '-')}-exam-forms.csv`, csv: `${[head.map(csvCell).join(','), ...lines].join('\r\n')}\r\n` };
}
