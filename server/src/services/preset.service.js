/**
 * Applies a ready-made college profile (config/collegePresets.js) in one step, through the same functions the setup
 * wizard uses, so the result is exactly what the college would get by filling the five steps by hand:
 *   details and principal, logo and colour, academic year, what the college runs, classes and seats, fee plans,
 *   category rules (freeship), card shape. Safe to run again: nothing is duplicated.
 * With `sample: true` it also adds made-up students and staff for a demo, all under codes starting "SAMPLE-", so the
 * existing "Sample data: off" switch removes every one of them.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { presetFor } from '../config/collegePresets.js';
import { readSetup, saveBrand, saveLogo, saveYear, writeSetup } from './setup.service.js';
import { applyTemplate, saveCollege } from './college.service.js';
import { bulkAssign, createStructure, recordPayment } from './fees.service.js';
import { saveRule } from './feeRules.service.js';
import { setCardLayout } from './idCards.service.js';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/presets');

/** What the setup page shows: the profile offered to this institute, if any. */
export async function presetInfo(tenantCode) {
  const p = presetFor(tenantCode);
  if (!p) return { preset: null };
  const s = await readSetup();
  return {
    preset: {
      key: p.key, title: p.title, appliedAt: s.preset?.key === p.key ? s.preset.appliedAt : null,
      classes: p.plans.length + 1, plans: p.plans.map((x) => ({ course: x.course, name: x.name, total: x.total })),
      layout: p.idCardLayout, color: p.brandColor,
    },
  };
}

export async function applyPreset(admin, tenantCode, { sample = false } = {}) {
  const p = presetFor(tenantCode);
  if (!p) throw new HttpError(404, 'There is no ready-made profile for this institute.');
  const done = [];

  // 1. Details, principal, logo and colour
  const pr = p.profile;
  await q(
    `update institute_profiles set name = $1, short_name = $2, tagline = $3, address = $4, city = $5, state = $6, pincode = $7,
       phone = $8, email = $9, website = $10, stamp = $11::jsonb`,
    [pr.name, pr.shortName, pr.tagline, pr.address, pr.city, pr.state, pr.pincode, pr.phone, pr.email, pr.website, JSON.stringify(p.stamp)],
  );
  await writeSetup({ affiliation: p.affiliation });
  await saveBrand(admin, { brandColor: p.brandColor });
  await saveLogo(admin, readFileSync(path.join(ASSETS, p.logoFile)));
  done.push('College details, principal, logo and colour');

  // 2. Academic year and what the college runs
  const s = await readSetup();
  if (!s.academicYear) await saveYear(admin, p.academicYear);
  await saveCollege(admin, p.college);
  done.push(`Academic year ${(s.academicYear || p.academicYear).name}; ${p.affiliation.university}`);

  // 3. Classes and seats (the template step is idempotent by class code)
  await applyTemplate(admin, { programmes: p.programmes });
  for (const [code, seats] of Object.entries(p.seats)) await q('update courses set seats = $2 where lower(code) = lower($1)', [code, seats]);
  const { rows: courses } = await q('select id, code, name from courses');
  const courseOf = (code) => courses.find((c) => c.code.toLowerCase() === code.toLowerCase());
  done.push(`${Object.keys(p.seats).length} classes with seats`);

  // 4. Category rules first, so fee plans charged later already split the government's share
  for (const r of p.categoryRules) await saveRule(r, admin);
  done.push(`${p.categoryRules.length} freeship rules`);

  // 5. Fee plans (skipped if a plan of the same name is already there)
  const year = (s.academicYear || p.academicYear).name;
  const plans = [];
  for (const plan of p.plans) {
    const c = courseOf(plan.course);
    if (!c) continue;
    const { rows: [have] } = await q('select id from fee_structures where course_id = $1 and lower(name) = lower($2)', [c.id, plan.name]);
    const id = have?.id || (await createStructure({
      name: plan.name, courseId: c.id, academicYear: year, items: plan.items.map(([label, amount]) => ({ label, amount, dueDate: p.feeDue })),
    })).id;
    plans.push({ id, courseId: c.id });
  }
  done.push(`${plans.length} fee plans from the college's own fee structure`);

  // 6. Card shape
  await setCardLayout(p.idCardLayout, admin);
  done.push(`${p.idCardLayout === 'vertical' ? 'Vertical' : 'Horizontal'} ID cards`);

  let sampleSummary = null;
  if (sample) sampleSummary = await addSample(admin, p, plans, courseOf);

  await writeSetup({ preset: { key: p.key, appliedAt: new Date().toISOString() } });
  await audit(admin, 'setup.preset', 'institute', null, { preset: p.key, sample: Boolean(sample) });
  return { done, sample: sampleSummary };
}

/* ------------------------------------------------------------------ demo data, clearly made up */

const FIRST = ['Aarav', 'Sneha', 'Rohan', 'Priya', 'Kevin', 'Neha', 'Omkar', 'Sana', 'Joel', 'Riya', 'Aditya', 'Tanvi', 'Clinton', 'Pooja', 'Sahil', 'Ashwini', 'Nikhil', 'Fiona', 'Yash', 'Mrunal'];
const LAST = ['Deshmukh', 'Kulkarni', "D'Souza", 'Pawar', 'Fernandes', 'Jadhav', 'Shinde', 'Shaikh', 'Pereira', 'Joshi', 'More', 'Gaikwad', 'Rodrigues', 'Patil', 'Thomas'];
const CATS = ['Open', 'Open', 'OBC', 'Open', 'SC', 'Open', 'NT-B', 'OBC', 'Open', 'ST'];
const BLOOD = ['B+', 'O+', 'A+', 'O+', 'AB+', 'B+', 'A-', 'O-'];
const STAFF = [
  ['T01', 'Samuel Rao', 'Vice Principal', 'Commerce'], ['T02', 'Joyce Jacob', 'Assistant Professor', 'Commerce'],
  ['T03', 'Sumita David', 'Assistant Professor', 'Commerce'], ['O01', 'Anil Kamble', 'Office Superintendent', 'Office'],
  ['O02', 'Lata Pillai', 'Accountant', 'Office'],
];

async function addSample(admin, p, plans, courseOf) {
  let students = 0;
  let n = 0;
  const per = { 'FY-BCOM': 12, 'SY-BCOM': 10, 'TY-BCOM': 10, 'FY-MCOM': 6, 'SY-MCOM': 6, DBFI: 4 };
  for (const [code, count] of Object.entries(per)) {
    const c = courseOf(code);
    if (!c) continue;
    for (let i = 1; i <= count; i += 1) {
      const first = FIRST[n % FIRST.length]; const last = LAST[(n * 7) % LAST.length];
      const sc = `SAMPLE-VB-${code.replace('-', '')}-${String(i).padStart(3, '0')}`;
      const { rowCount } = await q(
        `insert into students (student_code, roll_no, enrollment_no, name, email, gender, course_id, semester, section, status, category,
                               blood_group, dob, guardian)
         select $1, $2, $1, $3, $4, $5, $6, 1, 'A', 'Active', $7, $8, $9, $10
         where not exists (select 1 from students where lower(student_code) = lower($1))`,
        [sc, String(i), `${first} ${last}`, `${sc.toLowerCase()}@example.invalid`, n % 2 ? 'Female' : 'Male', c.id, CATS[n % CATS.length],
          BLOOD[n % BLOOD.length], `${2005 + (n % 4)}-${String((n % 12) + 1).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`,
          JSON.stringify({ name: `${['Suresh', 'Maria', 'Prakash', 'Anita', 'Joseph'][n % 5]} ${last}`, relation: 'Parent', phone: '90000 00000' })],
      );
      students += rowCount; n += 1;
    }
  }
  // One demo login so the student screens can be shown: the first FY B.Com student (removed with the sample data)
  const demoCode = 'SAMPLE-VB-FYBCOM-001';
  const { rows: [demo] } = await q('select id, name, email from students where lower(student_code) = lower($1)', [demoCode]);
  if (demo) {
    await q(
      `insert into users (role, login_id, email, name, password_hash, student_id)
       select 'student', $1, $2, $3, $4, $5 where not exists (select 1 from users where student_id = $5)`,
      [demoCode, demo.email, demo.name, await bcrypt.hash('Student@123', 10), demo.id],
    );
  }
  // Staff, also under "SAMPLE-" codes
  let staff = 0;
  for (const [code, name, designation, dept] of STAFF) {
    const { rows: [d] } = await q(
      `with x as (insert into departments (name) select $1 where not exists (select 1 from departments where lower(name) = lower($1)) returning id)
       select id from x union all select id from departments where lower(name) = lower($1) limit 1`, [dept],
    );
    const { rows: [g] } = await q(
      `with x as (insert into designations (name, department_id) select $1, $2 where not exists (select 1 from designations where lower(name) = lower($1)) returning id)
       select id from x union all select id from designations where lower(name) = lower($1) limit 1`, [designation, d.id],
    );
    const { rowCount } = await q(
      `insert into employees (emp_code, name, email, department_id, designation_id, blood_group)
       select $1, $2, $3, $4, $5, $6 where not exists (select 1 from employees where lower(emp_code) = lower($1))`,
      [`SAMPLE-VB-${code}`, name, `sample-${code.toLowerCase()}@example.invalid`, d.id, g.id, BLOOD[staff % BLOOD.length]],
    );
    staff += rowCount;
  }
  // Charge the fee plans (category rules split the government's share), then some payments so the fee screens have history
  let charged = 0;
  for (const plan of plans) charged += await bulkAssign(plan.id, admin);
  const { rows: owing } = await q(
    `select s.id, s.student_code as code, coalesce(sum(i.amount) filter (where i.status in ('unpaid', 'partial')), 0)::float8 as due
     from students s join student_fee_items i on i.student_id = s.id
     where s.student_code ilike 'SAMPLE-VB-%' and not exists (select 1 from payments pm where pm.student_id = s.id)
     group by s.id order by s.student_code`,
  );
  let paid = 0;
  // Payments are made once: a second run leaves the "not paid yet" students unpaid
  const { rows: [{ n: before }] } = await q("select count(*)::int as n from payments pm join students s on s.id = pm.student_id where s.student_code ilike 'SAMPLE-VB-%'");
  for (const [i, o] of (before ? [] : owing).entries()) {
    if (o.due <= 0 || i % 3 === 2) continue; // every third student has paid nothing yet
    const amount = i % 3 === 0 ? o.due : Math.round(o.due / 2);
    await recordPayment({ studentId: o.id, amount, method: i % 2 ? 'upi' : 'cash', reference: i % 2 ? `UPI ${4100 + i}` : '' }, admin);
    paid += 1;
  }
  await writeSetup({ sampleData: true });
  return { students, staff, charged, paid };
}
