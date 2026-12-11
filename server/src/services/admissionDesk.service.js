/**
 * PlanetU College, Phase 3: the admission desk's Maharashtra jobs, on top of admissions.service.js.
 *
 *   capPreview() / capImport()  the allotment list from the state's online admission portal (CAP), or a quota
 *                               list, uploaded as CSV: checked row by row first, nothing written until the office
 *                               imports. Each student gets an application and a link to finish the form on a phone.
 *   setGroup() / allotGroups()  subject groups: the office gives one by hand, or allots a whole class by merit,
 *                               each student getting their highest choice that still has a seat.
 *   seatMatrix()                every class with seats, filled and left, its groups, and the categories admitted.
 *   letterData()                what the admission letter prints for an enrolled student.
 */
import crypto from 'node:crypto';
import { isUuid, q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { nextNumber } from '../db/series.js';
import { parseCsv } from '../utils/csvParse.js';
import { decode } from './studentImport.service.js';
import { studentFees } from './fees.service.js';
import {
  CATEGORIES, getApplication, groupOptions, inviteToApply, meritValue, savePrefs, sha,
} from './admissions.service.js';

export const ROUTES = ['direct', 'cap', 'in_house', 'management', 'minority'];
export const ROUTE_LABEL = { direct: 'College form', cap: 'CAP (government allotment)', in_house: 'In-house quota', management: 'Management quota', minority: 'Minority quota' };

/* ------------------------------------------------------------------ the CAP or quota list */

const CAP_COLUMNS = [
  { key: 'name', required: true, aliases: ['name', 'fullname', 'studentname', 'nameofstudent', 'candidatename', 'applicantname'] },
  { key: 'email', aliases: ['email', 'emailid', 'emailaddress', 'mail'] },
  { key: 'phone', aliases: ['phone', 'mobile', 'mobileno', 'mobilenumber', 'contact', 'contactno', 'phoneno'] },
  { key: 'capRef', aliases: ['capref', 'applicationid', 'applicationno', 'applicationnumber', 'formno', 'formnumber', 'capid', 'allotmentno', 'allotmentid', 'regno', 'registrationno', 'loginid'] },
  { key: 'marks', aliases: ['marks', 'percentage', 'percent', 'sscpercentage', 'sscmarks', 'merit', 'score', 'aggregate', 'total'] },
  { key: 'category', aliases: ['category', 'caste', 'castecategory', 'reservation', 'quota'] },
  { key: 'gender', aliases: ['gender', 'sex'] },
];
const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const LOOKUP = new Map(CAP_COLUMNS.flatMap((c) => c.aliases.map((a) => [a, c.key])));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CAT_LOOKUP = new Map(CATEGORIES.filter(Boolean).map((c) => [squash(c), c]));
// Spellings portals and offices use for the same category
for (const [k, v] of Object.entries({ general: 'Open', gen: 'Open', open: 'Open', obc: 'OBC', vjnt: 'VJ/DT (NT-A)', vj: 'VJ/DT (NT-A)', dtnta: 'VJ/DT (NT-A)', nta: 'VJ/DT (NT-A)', ntb: 'NT-B', ntc: 'NT-C', ntd: 'NT-D', ews: 'EWS', sebc: 'SEBC', sbc: 'SBC', sc: 'SC', st: 'ST' })) CAT_LOOKUP.set(k, v);
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Reads and checks the list; nothing is written. Each row: { line, values, errors, warnings }. */
async function analyseCap(buffer, courseId, route) {
  if (!buffer?.length) throw new HttpError(400, 'Choose the CSV file of the allotment list.');
  if (buffer.length > 2 * 1024 * 1024) throw new HttpError(400, 'The file is larger than 2 MB. Split it into smaller lists.');
  if (!isUuid(courseId)) throw new HttpError(400, 'Choose the class these students are allotted to.');
  const { rows: [course] } = await q('select id, code, name from courses where id = $1', [courseId]);
  if (!course) throw new HttpError(400, 'Choose the class these students are allotted to.');
  if (!ROUTES.includes(route) || route === 'direct') throw new HttpError(400, 'Choose the route: CAP, in-house, management or minority.');

  const { text } = decode(buffer);
  let parsed;
  try { ({ rows: parsed } = parseCsv(text)); } catch (err) { throw new HttpError(400, err.message); }
  if (parsed.length < 2) throw new HttpError(400, 'The file has no students in it. The first row must be the column names.');
  if (parsed.length > 2001) throw new HttpError(400, 'At most 2000 students in one list.');
  const header = new Map();
  parsed[0].cells.forEach((h, i) => { const k = LOOKUP.get(squash(h)); if (k && !header.has(k)) header.set(k, i); });
  if (!header.has('name')) throw new HttpError(400, 'The list needs a column with the student\'s name (for example "Name" or "Student Name").');
  if (!header.has('email') && !header.has('phone')) throw new HttpError(400, 'The list needs an email or a mobile number column, so each student can get the form link.');

  const { rows: existing } = await q(
    "select lower(cap_ref) as ref, lower(email) as email from applications where status <> 'rejected' and (cap_ref <> '' or course_id = $1)", [courseId],
  );
  const usedRefs = new Set(existing.map((r) => r.ref).filter(Boolean));
  const usedEmails = new Set(existing.map((r) => r.email));
  const seenRefs = new Map(); const seenEmails = new Map();

  const rows = parsed.slice(1).map(({ line, cells }) => {
    const get = (k) => (header.has(k) ? clean(cells[header.get(k)]) : '');
    const v = { name: get('name'), email: get('email').toLowerCase(), phone: get('phone'), capRef: get('capRef'), marks: get('marks'), category: get('category'), gender: get('gender') };
    const errors = []; const warnings = [];
    if (!v.name) errors.push('Name is missing.');
    if (v.name.length > 100) errors.push('Name is too long.');
    if (v.email && !EMAIL_RE.test(v.email)) errors.push(`"${v.email}" is not a valid email.`);
    if (!v.email && !v.phone) errors.push('Needs an email or a mobile number for the form link.');
    if (v.phone && !/^\+?[\d\s-]{10,16}$/.test(v.phone)) errors.push(`"${v.phone}" is not a mobile number.`);
    if (v.capRef.length > 40) errors.push('The allotment number is too long.');
    let marks = null;
    if (v.marks) {
      marks = Number.parseFloat(v.marks.replace('%', ''));
      if (!Number.isFinite(marks) || marks < 0 || marks > 1000) { errors.push(`Marks "${v.marks}" is not a number.`); marks = null; }
    } else warnings.push('No marks: the student will be ranked last until the office adds them.');
    let category = '';
    if (v.category) {
      category = CAT_LOOKUP.get(squash(v.category)) || '';
      if (!category) warnings.push(`Category "${v.category}" is not one we know; saved as Other.`);
      category ||= 'Other';
    }
    if (v.capRef) {
      const ref = v.capRef.toLowerCase();
      if (usedRefs.has(ref)) errors.push(`Allotment number ${v.capRef} is already on an application.`);
      else if (seenRefs.has(ref)) errors.push(`Allotment number ${v.capRef} is also on line ${seenRefs.get(ref)}.`);
      else seenRefs.set(ref, line);
    }
    if (v.email) {
      if (usedEmails.has(v.email)) errors.push(`${v.email} already has an application for ${course.code}.`);
      else if (seenEmails.has(v.email)) errors.push(`${v.email} is also on line ${seenEmails.get(v.email)}.`);
      else seenEmails.set(v.email, line);
    }
    return { line, values: { ...v, marks, category }, errors, warnings };
  });
  return { course, route, rows };
}

const summaryOf = (rows) => ({ rows: rows.length, ready: rows.filter((r) => !r.errors.length).length, withErrors: rows.filter((r) => r.errors.length).length });

export async function capPreview(buffer, { courseId, route }) {
  const a = await analyseCap(buffer, courseId, route);
  return { course: { id: a.course.id, code: a.course.code, name: a.course.name }, route, summary: summaryOf(a.rows), rows: a.rows };
}

/**
 * Creates one application per good row, already at step 2 of the form (class and contact are known), with no
 * application fee (the student is already allotted). Each gets a fresh access code and a form link by email,
 * plus a ready WhatsApp message the desk can send. With errors, nothing is written unless skipInvalid is set.
 */
export async function capImport(buffer, { courseId, route, skipInvalid = false }, admin) {
  const a = await analyseCap(buffer, courseId, route);
  const bad = a.rows.filter((r) => r.errors.length);
  if (bad.length && !skipInvalid) throw new HttpError(409, `${bad.length} row${bad.length === 1 ? ' has' : 's have'} problems. Fix the file, or import only the good rows.`);
  const created = [];
  for (const r of a.rows.filter((x) => !x.errors.length)) {
    const v = r.values;
    const applicationNo = await nextNumber('application', { prefix: `APP${new Date().getFullYear()}-`, padding: 5 });
    // A student with only a mobile number gets a placeholder address the office replaces; the form asks for a real one
    const email = v.email || `${applicationNo.toLowerCase()}@no-email.invalid`;
    const { rows: [app] } = await q(
      `insert into applications (application_no, course_id, name, email, phone, gender, personal, access_hash, source, step,
                                 fee_amount, fee_status, merit_score, route, cap_ref)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'walk_in', 2, 0, 'none', $9, $10, $11) returning *`,
      [applicationNo, a.course.id, v.name, email, v.phone, v.gender.slice(0, 20), { nationality: 'Indian', category: v.category, bloodGroup: '' },
        sha(crypto.randomBytes(12).toString('base64url')), v.marks, route, v.capRef],
    );
    const invite = await inviteToApply(app, a.course.name, { email: Boolean(v.email) });
    created.push({ id: app.id, applicationNo, name: v.name, capRef: v.capRef, hasEmail: Boolean(v.email), whatsapp: invite.whatsapp, message: invite.message });
  }
  await audit(admin, 'admission.cap_import', 'course', a.course.id, { route, created: created.length, skipped: bad.length });
  return { created: created.length, skipped: bad.length, students: created };
}

export const CAP_TEMPLATE = 'Name,Email,Mobile,Application ID,Percentage,Category,Gender\r\nAsha Patil,asha@example.com,9876543210,CAP2026-000123,91.40,Open,Female\r\n';

/* ------------------------------------------------------------------ subject groups */

const ALLOTTABLE = ['submitted', 'documents_pending', 'accepted', 'waitlisted'];

/** The office gives one application a group (or takes it away with null), within that group's seats. */
export async function setGroup(id, groupId, admin) {
  const { rows: [app] } = await q('select * from applications where id = $1 for update', [id]);
  if (!app || app.status === 'draft') throw new HttpError(404, 'Application not found.');
  if (app.status === 'enrolled' || app.status === 'rejected') throw new HttpError(409, `An application that is "${app.status}" cannot change its subject group here.`);
  if (groupId) {
    const options = await groupOptions(app.course_id);
    const g = options.find((x) => x.id === groupId);
    if (!g) throw new HttpError(400, 'Choose a subject group of this class.');
    if (g.left !== null && g.left <= 0 && app.subject_group_id !== g.id) throw new HttpError(409, `${g.name} is full (${g.seats} seats).`);
  }
  await q('update applications set subject_group_id = $2 where id = $1', [id, groupId || null]);
  await audit(admin, 'admission.group', 'application', id, { groupId: groupId || null });
  return getApplication(id);
}

/** The office sets the order of choice on the applicant's behalf (for a walk-in, or a student without a phone). */
export async function setPrefs(id, groupIds, admin) {
  const { rows: [app] } = await q('select * from applications where id = $1', [id]);
  if (!app || app.status === 'draft') throw new HttpError(404, 'Application not found.');
  await savePrefs(app, groupIds, { office: true });
  await audit(admin, 'admission.group_prefs', 'application', id, { count: (groupIds || []).length });
  return getApplication(id);
}

/**
 * Allots subject groups for one class: highest merit first (earlier application first among equals), each student
 * gets the highest choice that still has a seat. Students who already have a group keep it. Nobody is moved.
 */
export async function allotGroups(courseId, admin) {
  if (!isUuid(courseId)) throw new HttpError(400, 'Choose a class.');
  const { rows: [c] } = await q('select code from courses where id = $1', [courseId]);
  if (!c) throw new HttpError(404, 'Class not found.');
  const options = await groupOptions(courseId);
  if (!options.length) throw new HttpError(400, `${c.code} has no subject groups. Add them in Setup, step 3.`);
  const left = new Map(options.map((g) => [g.id, g.left]));
  const name = new Map(options.map((g) => [g.id, g.name]));
  const { rows } = await q(
    `select a.id, a.application_no as "applicationNo", a.name, a.merit_score as "meritScore", a.previous_education as "previousEducation",
            a.group_prefs as prefs, a.submitted_at
     from applications a where a.course_id = $1 and a.status = any($2) and a.subject_group_id is null
     for update`, [courseId, ALLOTTABLE],
  );
  const ranked = rows.map((r) => ({ ...r, merit: meritValue(r) }))
    .sort((x, y) => (y.merit ?? -1) - (x.merit ?? -1) || (x.submitted_at ?? 0) - (y.submitted_at ?? 0));
  const allotted = []; const notPlaced = [];
  for (const r of ranked) {
    if (!r.prefs?.length) { notPlaced.push({ applicationNo: r.applicationNo, name: r.name, reason: 'No choices given yet' }); continue; }
    const pick = r.prefs.find((g) => left.has(g) && (left.get(g) === null || left.get(g) > 0));
    if (!pick) { notPlaced.push({ applicationNo: r.applicationNo, name: r.name, reason: 'Every group chosen is full' }); continue; }
    if (left.get(pick) !== null) left.set(pick, left.get(pick) - 1);
    await q('update applications set subject_group_id = $2 where id = $1', [r.id, pick]);
    allotted.push({ applicationNo: r.applicationNo, name: r.name, group: name.get(pick), choice: r.prefs.indexOf(pick) + 1, merit: r.merit });
  }
  await audit(admin, 'admission.group_allot', 'course', courseId, { allotted: allotted.length, notPlaced: notPlaced.length });
  return { allotted, notPlaced, groups: await groupOptions(courseId) };
}

/* ------------------------------------------------------------------ the seat matrix */

/**
 * Every class: seats, students admitted (enrolled and active), applications accepted and waiting to enrol, and seats
 * left; its subject groups with seats taken; and how many admitted students are in each category.
 */
export async function seatMatrix() {
  const { rows: classes } = await q(
    `select c.id, c.code, c.name, c.level, c.stream, c.section, c.seats,
            (select count(*)::int from students s where s.course_id = c.id and s.status = 'Active') as admitted,
            (select count(*)::int from applications a where a.course_id = c.id and a.status = 'accepted') as accepted,
            (select count(*)::int from applications a where a.course_id = c.id and a.status in ('submitted', 'documents_pending', 'waitlisted')) as "inReview"
     from courses c where lower(c.code) <> 'sample'
     order by c.level nulls last,
              case c.stream when 'Science' then 1 when 'Commerce' then 2 when 'Arts' then 3 else 4 end, c.stream nulls last,
              case when c.code ilike 'XII-%' then 2 when c.code ilike 'XI-%' then 1 else 3 end, c.code`,
  );
  const { rows: cats } = await q(
    `select course_id as "courseId", coalesce(nullif(personal->>'category', ''), 'Not given') as category, count(*)::int as n
     from applications where status in ('accepted', 'enrolled') group by 1, 2`,
  );
  const out = [];
  for (const c of classes) {
    const groups = await groupOptions(c.id);
    out.push({
      ...c,
      left: c.seats === null ? null : Math.max(0, c.seats - c.admitted - c.accepted),
      groups: groups.map((g) => ({ id: g.id, name: g.name, kind: g.kind, seats: g.seats, taken: g.taken, left: g.left })),
      categories: Object.fromEntries(cats.filter((x) => x.courseId === c.id).map((x) => [x.category, x.n])),
    });
  }
  return { classes: out };
}

/* ------------------------------------------------------------------ the admission letter */

/** Everything the letter prints. Only for an enrolled application. */
export async function letterData(id) {
  const { rows: [a] } = await q(
    `select a.application_no as "applicationNo", a.route, a.cap_ref as "capRef", a.decided_at as "decidedAt", a.personal,
            s.name, s.student_code as prn, s.roll_no as "rollNo", s.section as division, s.admission_date as "admissionDate", s.guardian,
            c.code, c.name as course, c.full_name as "courseFull", c.section as "sectionKind", g.name as "group", g.subjects
     from applications a join students s on s.id = a.student_id join courses c on c.id = a.course_id
     left join subject_groups g on g.id = s.subject_group_id
     where a.id = $1 and a.status = 'enrolled'`, [id],
  );
  if (!a) throw new HttpError(404, 'The admission letter is ready once the student is enrolled.');
  const { rows: [{ student_id: studentId }] } = await q('select student_id from applications where id = $1', [id]);
  const { summary } = await studentFees(studentId);
  return { ...a, routeLabel: ROUTE_LABEL[a.route], fees: summary };
}
