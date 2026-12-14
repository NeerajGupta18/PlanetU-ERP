/**
 * PlanetU College, Phase 8: the ready-made Vidya Bhavan profile - run with `npm test` (needs `npm run db:setup` first).
 * Covers: offered only to the institute with a listed code; one click sets details, logo and colour, SPPU, classes
 * (B.Com, M.Com, DBFI) and seats, the fee plans exactly as the college's 2026-27 fee structure, freeship rules matching
 * its "B.C. & O.B.C." column, vertical cards; running it again duplicates nothing; sample data is made up and the
 * existing "Sample data: off" switch removes all of it.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = 'vidya-bhavan-demo'; // a code the profile lists
const OTHER = `test-nopreset-${RUN}`;
let server; let base; let tenantId; let admin; let other;

const call = async (method, path, { cookie = admin, body } = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let b = null; try { b = await r.clone().json(); } catch { /* binary */ }
  return { status: r.status, body: b, res: r };
};
const login = async (code, identifier, password, role = 'admin') => {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: code, role, identifier, password, captchaToken: issueCaptchaToken() }) });
  assert.equal(r.status, 200);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
};
const inTenant = (fn) => withTx({ tenantId }, fn);
const counts = () => inTenant(async () => (await q(`select
  (select count(*)::int from courses) as courses, (select count(*)::int from fee_structures) as plans,
  (select count(*)::int from fee_category_rules) as rules, (select count(*)::int from students) as students,
  (select count(*)::int from employees where emp_code ilike 'SAMPLE-%') as staff, (select count(*)::int from payments) as payments`)).rows[0]);

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await withTx({ platform: true }, () => q('delete from tenants where code = any ($1)', [[CODE, OTHER]]));
  ({ tenantId } = await withTx({ platform: true }, () => provisionTenant({
    code: CODE, name: 'New college', type: 'college', plan: 'trial',
    admin: { name: 'VB Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  })));
  await withTx({ platform: true }, () => provisionTenant({
    code: OTHER, name: 'Another College', type: 'college', plan: 'trial',
    admin: { name: 'Other Admin', email: `other@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  }));
  admin = await login(CODE, 'ADM001', 'Admin@12345');
  other = await login(OTHER, 'ADM001', 'Admin@12345');
});

after(async () => {
  try {
    await withTx({ platform: true }, async () => {
      await q('delete from notifications where to_email like $1', [`%@${RUN}.example`]);
      await q('delete from tenants where code = any ($1)', [[CODE, OTHER]]);
    });
  } finally {
    await new Promise((r) => server.close(r));
    await closePool();
  }
});

describe('Phase 8: the Vidya Bhavan ready-made profile', () => {
  it('is offered only to the institute whose code it lists', async () => {
    assert.equal((await call('GET', '/api/admin/setup/preset', { cookie: other })).body.preset, null);
    assert.equal((await call('POST', '/api/admin/setup/preset', { cookie: other, body: {} })).status, 404);
    const mine = await call('GET', '/api/admin/setup/preset');
    assert.equal(mine.body.preset.key, 'vidya-bhavan');
    assert.equal(mine.body.preset.appliedAt, null);
  });

  it('sets up the college in one step, exactly as its own fee structure', async () => {
    const r = await call('POST', '/api/admin/setup/preset', { body: { sample: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const inst = await call('GET', '/api/admin/institute');
    assert.equal(inst.body.institute.name, 'Vidya Bhavan College of Commerce');
    assert.equal(inst.body.institute.pincode, '411013');
    const w = await call('GET', '/api/admin/setup');
    assert.equal(w.body.settings.brandColor, '#3D2B99');
    assert.ok(w.body.settings.logoVersion, 'the logo is set');
    assert.deepEqual(w.body.steps.slice(0, 4).map((s) => s.done), [true, true, true, true]);
    const st = await call('GET', '/api/admin/setup/structure');
    const byCode = Object.fromEntries(st.body.structure.map((c) => [c.code, c]));
    assert.deepEqual(Object.keys(byCode).sort(), ['DBFI', 'FY-BCOM', 'FY-MCOM', 'SY-BCOM', 'SY-MCOM', 'TY-BCOM']);
    assert.equal(byCode['FY-BCOM'].seats, 120);
    assert.equal(byCode['FY-MCOM'].seats, 60);
    assert.equal(byCode['FY-MCOM'].name, 'FY M.Com');
    // University fees plus the college's own fees, to the rupee
    const plans = Object.fromEntries((await call('GET', '/api/admin/fees/structures')).body.structures.map((s) => [s.name, Number(s.total)]));
    assert.deepEqual(plans, {
      'FY B.Com 2026-27': 9040 + 4700, 'SY B.Com 2026-27': 7480 + 4800, 'TY B.Com 2026-27': 6230 + 4600,
      'FY M.Com 2026-27': 14040 + 4200, 'SY M.Com 2026-27': 14090 + 4200,
    });
    assert.equal((await call('GET', '/api/admin/fees/category-rules')).body.rules.length, 32);
    assert.equal((await call('GET', '/api/admin/id-cards/people?type=student')).body.layout, 'vertical');
    assert.ok((await call('GET', '/api/admin/setup/preset')).body.preset.appliedAt);
  });

  it('an OBC student in FY B.Com is charged what the "B.C. & O.B.C." column says, and the rest is the government share', async () => {
    const plan = (await call('GET', '/api/admin/fees/structures')).body.structures.find((s) => s.name === 'FY B.Com 2026-27');
    const id = await inTenant(async () => (await q(
      `insert into students (student_code, roll_no, enrollment_no, name, email, course_id, semester, status, category)
       values ('VB-TEST-1', '1', 'VB-TEST-1', 'Test Student', $1, $2, 1, 'Active', 'OBC') returning id`, [`t1@${RUN}.example`, plan.courseId],
    )).rows[0].id);
    assert.equal((await call('POST', `/api/admin/fees/structures/${plan.id}/assign`, { body: { studentId: id } })).status < 300, true);
    const f = await call('GET', `/api/admin/fees/students/${id}`);
    const uni = f.body.items.filter((i) => !i.label.includes('(college)') && i.status !== 'waived').reduce((a, i) => a + Number(i.amount), 0);
    assert.equal(uni, 7700, 'the fee structure prints 7,700 for B.C. & O.B.C. students');
    assert.equal(f.body.government.expected, 1340, 'tuition 1,200 + admission 50 + 20% of library 200 and gymkhana 250');
  });

  it('running it again duplicates nothing', async () => {
    const before1 = await counts();
    assert.equal((await call('POST', '/api/admin/setup/preset', { body: { sample: false } })).status, 200);
    assert.deepEqual(await counts(), before1);
  });

  it('sample data is made up, charged and partly paid once, and "Sample data: off" removes all of it', async () => {
    const r = await call('POST', '/api/admin/setup/preset', { body: { sample: true } });
    assert.equal(r.body.sample.students, 360, '60 in each of the six classes');
    assert.equal(r.body.sample.staff, 19, '15 teachers and 4 office staff');
    assert.equal(r.body.sample.parents, 6);
    assert.ok(r.body.sample.paid > 0);
    const c1 = await counts();
    const r2 = await call('POST', '/api/admin/setup/preset', { body: { sample: true } });
    assert.deepEqual([r2.body.sample.students, r2.body.sample.paid], [0, 0], 'nothing new on a second run');
    assert.deepEqual(await counts(), c1);
    const emails = await inTenant(async () => (await q("select count(*)::int as n from students where student_code ilike 'SAMPLE-%' and email not like '%@example.invalid'")).rows[0].n);
    assert.equal(emails, 0, 'no real-looking email addresses');
    // The college's own sign-in page now offers the one-click demo sign-ins, and each one really signs in
    const page = await call('GET', `/api/auth/college/${CODE}`, { cookie: null });
    assert.equal(page.body.name, 'Vidya Bhavan College of Commerce');
    assert.equal(page.body.color, '#3D2B99');
    assert.deepEqual(page.body.demo.logins.map((l) => l.label), ['Admin (office)', 'Accountant', 'Exam cell', 'Admission desk', 'Teacher', 'Student', 'Parent']);
    const logo = await call('GET', `/api/auth/college/${CODE}/logo`, { cookie: null });
    assert.equal(logo.res.headers.get('content-type'), 'image/png');
    for (const l of page.body.demo.logins) assert.ok(await login(CODE, l.id, l.password, l.role), `${l.label} signs in`);
    // The accountant opens the fee desk; the parent sees only their own child
    const acct = await login(CODE, 'SAMPLE-VB-O01', 'Employee@123', 'employee');
    assert.equal((await call('GET', '/api/admin/fees/summary', { cookie: acct })).status, 200);
    const parent = await login(CODE, 'SAMPLE-PAR01', 'Parent@123', 'parent');
    const kids = await call('GET', '/api/parent/children', { cookie: parent });
    assert.deepEqual(kids.body.children.map((k) => k.studentCode), ['SAMPLE-VB-FYB001']);
    // A shared demo password cannot be changed (it would lock everyone else out)
    const ch = await call('POST', '/api/auth/change-password', { cookie: parent, body: { currentPassword: 'Parent@123', newPassword: 'Changed@12345' } });
    assert.equal(ch.status, 403);
    // Another college has no such page
    assert.equal((await call('GET', '/api/auth/college/demo-college', { cookie: null })).status, 404);

    assert.equal((await call('PUT', '/api/admin/setup/sample-data', { body: { on: false } })).status, 200);
    const after3 = await call('GET', `/api/auth/college/${CODE}`, { cookie: null });
    assert.equal(after3.body.demo, null, 'no demo sign-ins once the sample data is off');
    const left = await inTenant(async () => (await q("select count(*)::int as n from users where login_id ilike 'SAMPLE-%'")).rows[0].n);
    assert.equal(left, 0, 'every demo sign-in is removed');
    const c2 = await counts();
    assert.equal(c2.students, 1, 'only the test student is left');
    assert.equal(c2.staff, 0);
    assert.equal(c2.plans, 5, 'the fee plans stay');
  });
});
