/**
 * Phase 10: the ready-made Pravara Institute of Medical Sciences profile - run with `npm test` (needs `npm run db:setup`).
 * Covers: offered only to the listed codes (and not to Vidya Bhavan, nor Vidya Bhavan's to it); one click sets details,
 * logo and colour, own exams (autonomous), MBBS/BDS/B.P.Th./B.Sc. Nursing/B.Pharm/BAMS with every year and seats, the
 * first-year fee plans exactly as the 2026-27 admission notices, no freeship rules, vertical cards; the medical courses
 * stay out of the general setup list; sample data (360 students, 19 staff, 6 parents) signs in from /pravara and
 * "Sample data: off" removes it.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = 'pravara-demo'; // a code the profile lists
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
    code: CODE, name: 'New university', type: 'university', plan: 'trial',
    admin: { name: 'PIMS Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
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

describe('Phase 10: the Pravara ready-made profile', () => {
  it('is offered only to the institutes whose codes it lists', async () => {
    assert.equal((await call('GET', '/api/admin/setup/preset', { cookie: other })).body.preset, null);
    const mine = await call('GET', '/api/admin/setup/preset');
    assert.equal(mine.body.preset.key, 'pravara');
    assert.equal(mine.body.preset.classes, 23);
    assert.match(mine.body.preset.blurb, /MBBS/);
  });

  it('keeps the medical courses out of the general setup list', async () => {
    const w = await call('GET', '/api/admin/setup', { cookie: other });
    const keys = JSON.stringify(w.body);
    assert.ok(!keys.includes('"mbbs"') && !keys.includes('Bachelor of Medicine'), 'MBBS is not offered to an ordinary college');
  });

  it('sets up the university in one step, exactly as its 2026-27 admission notices', async () => {
    const r = await call('POST', '/api/admin/setup/preset', { body: { sample: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.done.some((d) => d.includes('own exams')));
    const inst = await call('GET', '/api/admin/institute');
    assert.equal(inst.body.institute.name, 'Pravara Institute of Medical Sciences');
    assert.equal(inst.body.institute.pincode, '413736');
    const w = await call('GET', '/api/admin/setup');
    assert.equal(w.body.settings.brandColor, '#127C3C');
    assert.ok(w.body.settings.logoVersion, 'the logo is set');
    assert.equal(w.body.settings.college.examBody.degree, 'autonomous');
    const st = await call('GET', '/api/admin/setup/structure');
    const byCode = Object.fromEntries(st.body.structure.map((c) => [c.code, c]));
    assert.equal(Object.keys(byCode).length, 23);
    assert.equal(byCode['I-MBBS'].seats, 200);
    assert.equal(byCode['I-MBBS'].name, 'Phase I MBBS');
    assert.equal(byCode['IV-MBBS'].name, 'Phase III Part 2 MBBS');
    assert.equal(byCode['I-BDS'].name, 'First Year BDS');
    assert.equal(byCode['III-BAMS'].name, 'Third Professional BAMS');
    assert.equal(byCode['I-BSCN'].seats, 100);
    const plans = Object.fromEntries((await call('GET', '/api/admin/fees/structures')).body.structures.map((s) => [s.name, Number(s.total)]));
    assert.deepEqual(plans, {
      'MBBS First Year 2026-27': 2154500, 'BDS First Year 2026-27': 551750, 'B.P.Th. First Year 2026-27': 357250,
      'B.Sc. Nursing First Year 2026-27': 118500, 'B.Pharm First Year 2026-27': 102750, 'BAMS First Year 2026-27': 678300,
    });
    assert.equal((await call('GET', '/api/admin/fees/category-rules')).body.rules.length, 0, 'a deemed university: no state freeship');
    assert.equal((await call('GET', '/api/admin/id-cards/people?type=student')).body.layout, 'vertical');
  });

  it('running it again duplicates nothing', async () => {
    const before1 = await counts();
    assert.equal((await call('POST', '/api/admin/setup/preset', { body: { sample: false } })).status, 200);
    assert.deepEqual(await counts(), before1);
  });

  it('sample data: 60 students per course, 19 staff, 6 parents; every demo sign-in works; "Sample data: off" removes it', async () => {
    const r = await call('POST', '/api/admin/setup/preset', { body: { sample: true } });
    assert.equal(r.body.sample.students, 360, '60 in the first year of each of the six courses');
    assert.equal(r.body.sample.staff, 19);
    assert.equal(r.body.sample.parents, 6);
    assert.ok(r.body.sample.paid > 0);
    const r2 = await call('POST', '/api/admin/setup/preset', { body: { sample: true } });
    assert.deepEqual([r2.body.sample.students, r2.body.sample.paid], [0, 0], 'nothing new on a second run');
    const page = await call('GET', `/api/auth/college/${CODE}`, { cookie: null });
    assert.equal(page.body.name, 'Pravara Institute of Medical Sciences');
    assert.equal(page.body.color, '#127C3C');
    assert.deepEqual(page.body.demo.logins.map((l) => l.id),
      ['SAMPLE-ADMIN', 'SAMPLE-PR-O01', 'SAMPLE-PR-O02', 'SAMPLE-PR-O03', 'SAMPLE-PR-T01', 'SAMPLE-PR-MBB001', 'SAMPLE-PAR01']);
    for (const l of page.body.demo.logins) assert.ok(await login(CODE, l.id, l.password, l.role), `${l.label} signs in`);
    const acct = await login(CODE, 'SAMPLE-PR-O01', 'Employee@123', 'employee');
    assert.equal((await call('GET', '/api/admin/fees/summary', { cookie: acct })).status, 200);
    const parent = await login(CODE, 'SAMPLE-PAR01', 'Parent@123', 'parent');
    const kids = await call('GET', '/api/parent/children', { cookie: parent });
    assert.deepEqual(kids.body.children.map((k) => k.studentCode), ['SAMPLE-PR-MBB001']);
    // An MBBS student is charged the full first-year fees
    const mbbs = await inTenant(async () => (await q(
      `select coalesce(sum(i.amount), 0)::float8 as t from student_fee_items i join students s on s.id = i.student_id where s.student_code = 'SAMPLE-PR-MBB003'`,
    )).rows[0].t);
    assert.equal(mbbs, 2154500);

    assert.equal((await call('PUT', '/api/admin/setup/sample-data', { body: { on: false } })).status, 200);
    assert.equal((await call('GET', `/api/auth/college/${CODE}`, { cookie: null })).body.demo, null);
    const left = await inTenant(async () => (await q("select count(*)::int as n from users where login_id ilike 'SAMPLE-%'")).rows[0].n);
    assert.equal(left, 0);
    const c2 = await counts();
    assert.equal(c2.students, 0);
    assert.equal(c2.staff, 0);
    assert.equal(c2.plans, 6, 'the fee plans stay');
  });
});
