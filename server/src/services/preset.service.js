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

// Made-up names only. First names by gender so a student's name and gender agree.
const MALE = ['Aarav', 'Rohan', 'Kevin', 'Omkar', 'Joel', 'Aditya', 'Clinton', 'Sahil', 'Nikhil', 'Yash', 'Pranav', 'Siddharth', 'Aniket', 'Rahul', 'Vedant',
  'Tejas', 'Ryan', 'Harsh', 'Shubham', 'Kunal', 'Atharva', 'Gaurav', 'Dhruv', 'Melvin', 'Ishaan', 'Akash', 'Mayur', 'Ronit', 'Saurabh', 'Varun'];
const FEMALE = ['Sneha', 'Priya', 'Neha', 'Sana', 'Riya', 'Tanvi', 'Pooja', 'Ashwini', 'Fiona', 'Mrunal', 'Shruti', 'Anjali', 'Sakshi', 'Gauri', 'Rutuja',
  'Janhavi', 'Sharon', 'Isha', 'Prachi', 'Komal', 'Aishwarya', 'Vaishnavi', 'Nidhi', 'Diana', 'Pallavi', 'Megha', 'Ankita', 'Kajal', 'Aditi', 'Trisha'];
const LAST = ['Deshmukh', 'Kulkarni', "D'Souza", 'Pawar', 'Fernandes', 'Jadhav', 'Shinde', 'Shaikh', 'Pereira', 'Joshi', 'More', 'Gaikwad', 'Rodrigues',
  'Patil', 'Thomas', 'Bhosale', 'Kamble', 'Kadam', 'Mane', 'Salunkhe', 'Gomes', 'Wagh', 'Chavan', 'Nair', 'Lobo', 'Sawant', 'Khan', 'Rao', 'Dias', 'Mehta'];
const PARENT_M = ['Suresh', 'Prakash', 'Joseph', 'Rajesh', 'Anil', 'Francis', 'Vijay', 'Sunil', 'Mahesh', 'Peter'];
const CATS = ['Open', 'Open', 'OBC', 'Open', 'SC', 'Open', 'NT-B', 'OBC', 'Open', 'ST', 'Open', 'EWS', 'VJ/DT (NT-A)', 'Open', 'SBC'];
const BLOOD = ['B+', 'O+', 'A+', 'O+', 'AB+', 'B+', 'A-', 'O-'];
const PER_CLASS = 60;
const CLASSES = [['FY-BCOM', 'FYB', 2008], ['SY-BCOM', 'SYB', 2007], ['TY-BCOM', 'TYB', 2006], ['FY-MCOM', 'FYM', 2005], ['SY-MCOM', 'SYM', 2004], ['DBFI', 'DBF', 2005]];

// 15 teachers and 4 office staff. Office staff get the matching staff role, so their logins open their own desk.
const STAFF = [
  ['T01', 'Samuel Rao', 'Associate Professor', 'Commerce'], ['T02', 'Joyce Jacob', 'Assistant Professor', 'Commerce'],
  ['T03', 'Sumita David', 'Assistant Professor', 'Accountancy'], ['T04', 'Prashant Ghule', 'Associate Professor', 'Accountancy'],
  ['T05', 'Rekha Menon', 'Assistant Professor', 'Economics'], ['T06', 'Ajay Waghmare', 'Assistant Professor', 'Economics'],
  ['T07', 'Leena Castelino', 'Assistant Professor', 'Business Law'], ['T08', 'Manoj Kale', 'Assistant Professor', 'Business Law'],
  ['T09', 'Swati Apte', 'Assistant Professor', 'English'], ['T10', 'Gregory Pinto', 'Assistant Professor', 'Marketing'],
  ['T11', 'Kavita Raut', 'Assistant Professor', 'Banking and Finance'], ['T12', 'Imran Sayyed', 'Assistant Professor', 'Banking and Finance'],
  ['T13', 'Nandini Karve', 'Assistant Professor', 'Computer Applications'], ['T14', 'Vivek Shirke', 'Assistant Professor', 'Business Statistics'],
  ['T15', 'Agnes Mascarenhas', 'Librarian', 'Library'],
  ['O01', 'Lata Pillai', 'Accountant', 'Office', 'accountant'], ['O02', 'Dinesh Bhalerao', 'Exam Coordinator', 'Office', 'exam_cell'],
  ['O03', 'Rupali Ingale', 'Admission Clerk', 'Office', 'admission_officer'], ['O04', 'Anil Kamble', 'Office Superintendent', 'Office'],
];

/** The one-click sign-ins shown on the college's own sign-in page while its sample data is on. */
export const DEMO_LOGINS = [
  { role: 'admin', label: 'Admin (office)', id: 'SAMPLE-ADMIN', password: 'Admin@123' },
  { role: 'employee', label: 'Accountant', id: 'SAMPLE-VB-O01', password: 'Employee@123' },
  { role: 'employee', label: 'Exam cell', id: 'SAMPLE-VB-O02', password: 'Employee@123' },
  { role: 'employee', label: 'Admission desk', id: 'SAMPLE-VB-O03', password: 'Employee@123' },
  { role: 'employee', label: 'Teacher', id: 'SAMPLE-VB-T01', password: 'Employee@123' },
  { role: 'student', label: 'Student', id: 'SAMPLE-VB-FYB001', password: 'Student@123' },
  { role: 'parent', label: 'Parent', id: 'SAMPLE-PAR01', password: 'Parent@123' },
];

async function addSample(admin, p, plans, courseOf) {
  const hashes = {};
  const hash = async (pw) => { hashes[pw] ||= await bcrypt.hash(pw, 10); return hashes[pw]; };
  const login = async (role, loginId, name, email, pw, link = {}) => q(
    `insert into users (role, login_id, email, name, password_hash, student_id, employee_id)
     select $1, $2, $3, $4, $5, $6, $7 where not exists (select 1 from users where lower(login_id) = lower($2))`,
    [role, loginId, email, name, await hash(pw), link.studentId || null, link.employeeId || null],
  );

  // 60 students in each class: 360 in all
  let students = 0; let n = 0;
  for (const [code, short, born] of CLASSES) {
    const c = courseOf(code);
    if (!c) continue;
    for (let i = 1; i <= PER_CLASS; i += 1, n += 1) {
      const female = n % 2 === 1;
      const first = (female ? FEMALE : MALE)[Math.floor(n / 2) % 30];
      const last = LAST[(n * 7 + Math.floor(n / 30)) % LAST.length];
      const sc = `SAMPLE-VB-${short}${String(i).padStart(3, '0')}`;
      const { rowCount } = await q(
        `insert into students (student_code, roll_no, enrollment_no, name, email, gender, course_id, semester, section, status, category,
                               blood_group, dob, guardian)
         select $1, $2, $1, $3, $4, $5, $6, 1, $7, 'Active', $8, $9, $10, $11
         where not exists (select 1 from students where lower(student_code) = lower($1))`,
        [sc, String(i), `${first} ${last}`, `${sc.toLowerCase()}@example.invalid`, female ? 'Female' : 'Male', c.id, i <= 30 ? 'A' : 'B',
          CATS[n % CATS.length], BLOOD[n % BLOOD.length],
          `${born}-${String((n % 12) + 1).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`,
          JSON.stringify({ name: `${PARENT_M[n % PARENT_M.length]} ${last}`, relation: 'Father', phone: '90000 00000' })],
      );
      students += rowCount;
    }
  }

  // Staff, their logins, and the staff roles that open their desks
  let staff = 0;
  for (const [code, name, designation, dept, staffRole] of STAFF) {
    const { rows: [d] } = await q(
      `with x as (insert into departments (name) select $1 where not exists (select 1 from departments where lower(name) = lower($1)) returning id)
       select id from x union all select id from departments where lower(name) = lower($1) limit 1`, [dept],
    );
    const { rows: [g] } = await q(
      `with x as (insert into designations (name, department_id) select $1, $2 where not exists (select 1 from designations where lower(name) = lower($1)) returning id)
       select id from x union all select id from designations where lower(name) = lower($1) limit 1`, [designation, d.id],
    );
    const empCode = `SAMPLE-VB-${code}`;
    const email = `sample-${code.toLowerCase()}@example.invalid`;
    const { rowCount } = await q(
      `insert into employees (emp_code, name, email, department_id, designation_id, blood_group)
       select $1, $2, $3, $4, $5, $6 where not exists (select 1 from employees where lower(emp_code) = lower($1))`,
      [empCode, name, email, d.id, g.id, BLOOD[staff % BLOOD.length]],
    );
    staff += rowCount;
    const { rows: [e] } = await q('select id from employees where lower(emp_code) = lower($1)', [empCode]);
    await login('employee', empCode, name, email, 'Employee@123', { employeeId: e.id });
    if (staffRole) await q('insert into staff_roles (employee_id, role, granted_by) values ($1, $2, null) on conflict do nothing', [e.id, staffRole]);
  }

  // A demo office admin (the college's own admin login stays private), the demo student's login, and parents linked to their own child
  await login('admin', 'SAMPLE-ADMIN', 'Demo Office Admin', 'sample-admin@example.invalid', 'Admin@123');
  const { rows: kids } = await q(
    `select id, name, email, student_code from students where student_code ilike 'SAMPLE-VB-%' and right(student_code, 3) = '001' order by student_code`,
  );
  const order = CLASSES.map(([, short]) => `SAMPLE-VB-${short}001`);
  kids.sort((a, b) => order.indexOf(a.student_code.toUpperCase()) - order.indexOf(b.student_code.toUpperCase()));
  const fyb = kids.find((k) => k.student_code.toUpperCase() === 'SAMPLE-VB-FYB001');
  if (fyb) await login('student', fyb.student_code, fyb.name, fyb.email, 'Student@123', { studentId: fyb.id });
  for (const [i, k] of kids.entries()) {
    const pid = `SAMPLE-PAR${String(i + 1).padStart(2, '0')}`;
    const surname = k.name.split(' ').slice(1).join(' ');
    await login('parent', pid, `${PARENT_M[i % PARENT_M.length]} ${surname}`, `${pid.toLowerCase()}@example.invalid`, 'Parent@123');
    const { rows: [u] } = await q('select id from users where lower(login_id) = lower($1)', [pid]);
    await q("insert into parent_links (user_id, student_id, relation) values ($1, $2, 'Father') on conflict do nothing", [u.id, k.id]);
  }

  // Charge the fee plans (category rules split the government's share), then some payments so the fee screens have history
  let charged = 0;
  for (const plan of plans) charged += await bulkAssign(plan.id, admin);
  let paid = 0;
  // Payments are made once: a second run leaves the "not paid yet" students unpaid
  const { rows: [{ n: before }] } = await q("select count(*)::int as n from payments pm join students s on s.id = pm.student_id where s.student_code ilike 'SAMPLE-VB-%'");
  if (!before) {
    const { rows: owing } = await q(
      `select s.id, coalesce(sum(i.amount) filter (where i.status in ('unpaid', 'partial')), 0)::float8 as due
       from students s join student_fee_items i on i.student_id = s.id
       where s.student_code ilike 'SAMPLE-VB-%' group by s.id order by s.student_code`,
    );
    for (const [i, o] of owing.entries()) {
      if (o.due <= 0 || i % 3 === 2) continue; // every third student has paid nothing yet
      const amount = i % 3 === 0 ? o.due : Math.round(o.due / 2);
      await recordPayment({ studentId: o.id, amount, method: i % 2 ? 'upi' : 'cash', reference: i % 2 ? `UPI ${4100 + i}` : '' }, admin);
      paid += 1;
    }
  }
  await writeSetup({ sampleData: true });
  return { students, staff, charged, paid, parents: kids.length, logins: DEMO_LOGINS.length };
}
