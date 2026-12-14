/**
 * PlanetU College, setup steps 2 and 3.
 *
 *   saveCollege()    what the college runs: level (junior, degree or both), the exam body for each level,
 *                    and its sections (aided, unaided or both). Kept with the other wizard settings in
 *                    institute_profiles.details._setup.college, so no column is needed for it.
 *   applyTemplate()  creates the classes, streams and subject groups from config/collegeTemplates.js.
 *                    Running it again never duplicates: a class whose code exists is left as it is.
 *   structure()      every class with its level, stream, section, seats and subject groups (the step 3 table).
 *   saveSeats()      edits the seats of classes and groups in one go.
 *   removeClass()    deletes a template class the college does not run (only while nothing else uses it).
 */
import { isUuid, q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { readSetup, writeSetup, SAMPLE_COURSE } from './setup.service.js';
import { usageOf } from './courses.service.js';
import {
  DEFAULT_SEATS, DEGREE_PROGRAMMES, EXAM_BODIES, JUNIOR_STANDARDS, JUNIOR_STREAMS, LEVELS, SECTIONS, yearsOf,
} from '../config/collegeTemplates.js';

/* ------------------------------------------------------------------ step 2: what the college runs */

export async function saveCollege(admin, body = {}) {
  const levels = [...new Set(Array.isArray(body.levels) ? body.levels : [])];
  if (!levels.length || levels.some((l) => !LEVELS.includes(l))) throw new HttpError(400, 'Choose junior college (XI and XII), degree college, or both.');
  const sections = [...new Set(Array.isArray(body.sections) ? body.sections : [])];
  if (!sections.length || sections.some((s) => !SECTIONS.includes(s))) throw new HttpError(400, 'Choose aided, unaided, or both.');
  const examBody = {};
  for (const l of levels) {
    const v = body.examBody?.[l] || EXAM_BODIES[l][0];
    if (!EXAM_BODIES[l].includes(v)) throw new HttpError(400, l === 'degree' ? 'For degree classes choose affiliated university or autonomous.' : 'Junior college exams are run by the HSC Board.');
    examBody[l] = v;
  }
  const university = String(body.university || '').trim().slice(0, 80);
  const college = { levels, sections, examBody, university: levels.includes('degree') && examBody.degree === 'affiliated' ? university || 'SPPU' : '' };
  await writeSetup({ college });
  await audit(admin, 'setup.college', 'institute', null, college);
  return { college };
}

/* ------------------------------------------------------------------ step 3: the template */

const SECTION_WORD = { aided: 'Aided', unaided: 'Unaided' };
const SECTION_CODE = { aided: 'A', unaided: 'U' };

/** The classes the template would create for these choices: [{ code, name, fullName, level, stream, section, seats, groups }]. */
export function planClasses({ levels, sections, streams = [], programmes = [] }) {
  const out = [];
  const split = sections.length > 1;
  if (levels.includes('junior')) {
    for (const key of streams) {
      const st = JUNIOR_STREAMS[key];
      if (!st) throw new HttpError(400, 'Choose Science, Commerce or Arts.');
      for (const std of JUNIOR_STANDARDS) {
        for (const sec of sections) {
          out.push({
            code: `${std.key}-${st.short}${split ? `-${SECTION_CODE[sec]}` : ''}`,
            name: `${std.name} ${st.name}${split ? ` (${SECTION_WORD[sec]})` : ''}`,
            fullName: `Standard ${std.name}, ${st.name} stream${split ? `, ${SECTION_WORD[sec].toLowerCase()} section` : ''}`,
            level: 'junior', stream: st.name, section: sec, seats: DEFAULT_SEATS.junior, years: 1,
            groups: st.groups.map((g, i) => ({ ...g, sort: i })),
          });
        }
      }
    }
  }
  if (levels.includes('degree')) {
    for (const key of programmes) {
      const p = DEGREE_PROGRAMMES[key];
      if (!p) throw new HttpError(400, 'Choose programmes from the list.');
      const secs = p.unaidedOnly ? ['unaided'] : sections;
      for (const yr of yearsOf(p)) {
        for (const sec of secs) {
          const tag = split && !p.unaidedOnly;
          out.push({
            code: `${yr.key ? `${yr.key}-` : ''}${p.short}${tag ? `-${SECTION_CODE[sec]}` : ''}`,
            name: `${yr.name ? `${yr.name} ` : ''}${p.name}${tag ? ` (${SECTION_WORD[sec]})` : ''}`,
            fullName: `${yr.name ? `${yr.name} ` : ''}${p.full}${tag ? `, ${SECTION_WORD[sec].toLowerCase()} section` : ''}`,
            level: 'degree', stream: p.name, section: sec, seats: p.seats || DEFAULT_SEATS.degree, years: 1,
            groups: [],
          });
        }
      }
    }
  }
  return out;
}

async function departmentFor(name) {
  const { rows: [d] } = await q('select id from departments where lower(name) = lower($1)', [name]);
  if (d) return d.id;
  return (await q('insert into departments (name, description) values ($1, $2) returning id', [name, `${name} classes`])).rows[0].id;
}

export async function applyTemplate(admin, body = {}) {
  const { college } = await readSetup();
  if (!college) throw new HttpError(400, 'First tell us what your college runs (step 2).');
  const streams = Array.isArray(body.streams) ? body.streams : [];
  const programmes = Array.isArray(body.programmes) ? body.programmes : [];
  if (!streams.length && !programmes.length) throw new HttpError(400, 'Tick at least one stream or programme.');
  const plan = planClasses({ levels: college.levels, sections: college.sections, streams, programmes });
  let created = 0; let kept = 0; let groups = 0;
  for (const c of plan) {
    const exists = (await q('select id from courses where lower(code) = lower($1)', [c.code])).rows[0];
    if (exists) { kept += 1; continue; }
    const deptId = await departmentFor(c.level === 'junior' ? `Junior College ${c.stream}` : c.stream);
    const { rows: [row] } = await q(
      `insert into courses (code, name, full_name, department_id, years, level, stream, section, seats)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [c.code, c.name, c.fullName, deptId, c.years, c.level, c.stream, c.section, c.seats],
    );
    created += 1;
    for (const g of c.groups) {
      await q(
        'insert into subject_groups (course_id, name, subjects, kind, seats, sort) values ($1, $2, $3, $4, $5, $6)',
        [row.id, g.name, g.subjects, g.kind, g.seats ?? null, g.sort],
      );
      groups += 1;
    }
  }
  await audit(admin, 'setup.template', 'institute', null, { streams, programmes, created, kept, groups });
  return { created, kept, groups, structure: await structure() };
}

/* ------------------------------------------------------------------ the step 3 table */

export async function structure() {
  const { rows: classes } = await q(
    `select c.id, c.code, c.name, c.level, c.stream, c.section, c.seats,
            (select count(*)::int from students s where s.course_id = c.id) as students
     from courses c where lower(c.code) <> lower($1)
     order by c.level nulls last,
              case c.stream when 'Science' then 1 when 'Commerce' then 2 when 'Arts' then 3 else 4 end, c.stream nulls last,
              case when c.code ilike 'XII-%' then 2 when c.code ilike 'XI-%' then 1 else 3 end, c.code`, [SAMPLE_COURSE],
  );
  const { rows: groups } = await q(
    'select id, course_id as "courseId", name, subjects, kind, seats, extra_fee::float as "extraFee" from subject_groups order by sort, lower(name)',
  );
  return classes.map((c) => ({ ...c, groups: groups.filter((g) => g.courseId === c.id) }));
}

const seatValue = (v, what) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 5000) throw new HttpError(400, `Seats for ${what} must be a whole number from 0 to 5000, or empty.`);
  return n;
};

/** body: { classes: [{ id, seats }], groups: [{ id, seats }] } */
export async function saveSeats(admin, body = {}) {
  const classes = Array.isArray(body.classes) ? body.classes : [];
  const groups = Array.isArray(body.groups) ? body.groups : [];
  if (classes.length + groups.length > 2000) throw new HttpError(400, 'Too many rows at once.');
  for (const c of classes) {
    if (!isUuid(c.id)) throw new HttpError(400, 'A class in the list was not found. Reload the page.');
    const n = seatValue(c.seats, 'a class');
    const r = await q('update courses set seats = $2 where id = $1', [c.id, n]);
    if (!r.rowCount) throw new HttpError(404, 'A class in the list was not found. Reload the page.');
  }
  for (const g of groups) {
    if (!isUuid(g.id)) throw new HttpError(400, 'A subject group in the list was not found. Reload the page.');
    const n = seatValue(g.seats, 'a subject group');
    // The group's extra fee (IT, bifocal) is optional here; leave it out to keep it as it is
    let fee = null;
    if (g.extraFee !== undefined && g.extraFee !== null && g.extraFee !== '') {
      fee = Number(g.extraFee);
      if (!Number.isFinite(fee) || fee < 0 || fee > 1000000) throw new HttpError(400, 'The extra fee of a subject group must be an amount from 0 upwards.');
    }
    const hasSeats = Object.prototype.hasOwnProperty.call(g, 'seats');
    const r = await q(
      `update subject_groups set seats = case when $4 then $2::int else seats end, extra_fee = coalesce($3, extra_fee) where id = $1`,
      [g.id, n, fee, hasSeats],
    );
    if (!r.rowCount) throw new HttpError(404, 'A subject group in the list was not found. Reload the page.');
  }
  await audit(admin, 'setup.seats', 'institute', null, { classes: classes.length, groups: groups.length });
  return { structure: await structure() };
}

/** Removes a class the college does not run, with its subject groups, while nothing else uses it. */
export async function removeClass(admin, courseId) {
  if (!isUuid(courseId)) throw new HttpError(404, 'That class was not found.');
  const { rows: [c] } = await q('select code from courses where id = $1', [courseId]);
  if (!c) throw new HttpError(404, 'That class was not found.');
  const used = (await usageOf(courseId)).filter((u) => u.one !== 'subject group');
  if (used.length) {
    throw new HttpError(409, `"${c.code}" is already in use (${used.map((u) => `${u.n} ${u.n === 1 ? u.one : u.many}`).join(', ')}), so it cannot be removed here.`);
  }
  await q('delete from subject_groups where course_id = $1', [courseId]);
  await q('delete from courses where id = $1', [courseId]);
  await audit(admin, 'setup.class.remove', 'course', courseId, { code: c.code });
  return { structure: await structure() };
}
