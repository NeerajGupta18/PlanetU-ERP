/**
 * PlanetU College, Phase 4: the fee counter - run with `npm test` (needs `npm run db:setup` first).
 * Covers: category rules (the government's freeship share taken off the student's bill and tracked until received,
 * a college concession), the subject group's extra fee, receipt numbers per section and year, cancelling a receipt
 * (admin only, with a reason; the money stops counting and the charges open again), and the no-dues certificate.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = `test-fees-${RUN}`;
let server; let base; let tenantId; let admin; let aided; let unaided; let groupIT;

const call = async (method, path, { cookie = admin, body } = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let b = null; try { b = await r.clone().json(); } catch { /* pdf */ }
  return { status: r.status, body: b, res: r };
};
const inTenant = (fn) => withTx({ tenantId }, fn);
const login = async (role, identifier, password) => {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: CODE, role, identifier, password, captchaToken: issueCaptchaToken() }) });
  assert.equal(r.status, 200);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
};
/** A student straight in the database (the admission desk is covered by its own tests). */
async function student(code, courseId, category, groupId = null) {
  return (await inTenant(() => q(
    `insert into students (student_code, enrollment_no, name, email, course_id, semester, status, category, subject_group_id)
     values ($1, $1, $2, $3, $4, 1, 'Active', $5, $6) returning id`, [code, `Student ${code}`, `${code.toLowerCase()}@${RUN}.example`, courseId, category, groupId],
  ))).rows[0].id;
}

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  ({ tenantId } = await withTx({ platform: true }, () => provisionTenant({
    code: CODE, name: 'Fee Test Junior College', type: 'college', plan: 'trial',
    admin: { name: 'Fee Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  })));
  admin = await login('admin', 'ADM001', 'Admin@12345');
  await call('PUT', '/api/admin/setup/year', { body: { start: '2026-06-01', end: '2027-04-30' } });
  await call('PUT', '/api/admin/setup/college', { body: { levels: ['junior'], sections: ['aided', 'unaided'] } });
  const t = await call('POST', '/api/admin/setup/template', { body: { streams: ['commerce'] } });
  aided = t.body.structure.find((c) => c.code === 'XI-COM-A');
  unaided = t.body.structure.find((c) => c.code === 'XI-COM-U');
  groupIT = aided.groups.find((g) => g.name === 'Information Technology');
  // The IT group costs Rs 5,000 more
  assert.equal((await call('PUT', '/api/admin/setup/seats', { body: { groups: [{ id: groupIT.id, extraFee: 5000 }] } })).status, 200);
  for (const c of [aided, unaided]) {
    const r = await call('POST', '/api/admin/fees/structures', { body: { name: `${c.code} fees`, courseId: c.id, academicYear: '2026-27', items: [
      { label: 'Tuition fee', amount: 10000, dueDate: '2026-07-15' }, { label: 'Exam fee', amount: 1000, dueDate: '2026-12-15' }, { label: 'Gymkhana', amount: 500, dueDate: '2026-07-15' },
    ] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    c.plan = r.body.structure.id;
  }
});

after(async () => {
  try {
    await withTx({ platform: true }, async () => {
      await q('delete from notifications where to_email like $1', [`%@${RUN}.example`]);
      await q('delete from tenants where code = $1', [CODE]);
    });
  } finally {
    await new Promise((r) => server.close(r));
    await closePool();
  }
});

describe('category rules', () => {
  it('refuses a rule that is not clear, and keeps one rule per category and head', async () => {
    assert.equal((await call('POST', '/api/admin/fees/category-rules', { body: { category: 'Martian', percent: 50, payer: 'college' } })).status, 400);
    assert.equal((await call('POST', '/api/admin/fees/category-rules', { body: { category: 'SC', percent: 150, payer: 'government' } })).status, 400);
    assert.equal((await call('POST', '/api/admin/fees/category-rules', { body: { category: 'SC', percent: 100 } })).status, 400, 'who pays must be said');
    await call('POST', '/api/admin/fees/category-rules', { body: { category: 'SC', head: 'Tuition', percent: 80, payer: 'government', scheme: 'Post-matric freeship (MahaDBT)' } });
    const r = await call('POST', '/api/admin/fees/category-rules', { body: { category: 'SC', head: 'tuition', percent: 100, payer: 'government', scheme: 'Post-matric freeship (MahaDBT)' } });
    assert.equal(r.status, 201);
    assert.deepEqual(r.body.rules.map((x) => [x.category, x.percent]), [['SC', 100]], 'the second save replaced the first');
    await call('POST', '/api/admin/fees/category-rules', { body: { category: 'EWS', percent: 50, payer: 'college', scheme: 'College concession' } });
  });

  let sc; let ews;
  it('an SC student is not asked for tuition: it is expected from the government instead', async () => {
    sc = await student('SC001', aided.id, 'SC');
    assert.equal((await call('POST', `/api/admin/fees/structures/${aided.plan}/assign`, { body: { studentId: sc } })).status, 201);
    const { body } = await call('GET', `/api/admin/fees/students/${sc}`);
    assert.equal(body.summary.outstanding, 1500, 'only exam fee and gymkhana are the student\'s to pay');
    assert.equal(body.government.expected, 10000);
    assert.equal(body.government.items[0].scheme, 'Post-matric freeship (MahaDBT)');
  });

  it('an EWS student gets the college\'s half off every head, shown as concessions', async () => {
    ews = await student('EWS001', aided.id, 'EWS');
    await call('POST', `/api/admin/fees/structures/${aided.plan}/assign`, { body: { studentId: ews } });
    const { body } = await call('GET', `/api/admin/fees/students/${ews}`);
    assert.equal(body.summary.outstanding, 5750);
    assert.equal(body.items.filter((i) => i.label.startsWith('Concession:')).length, 3);
    assert.equal(body.government.expected, 0);
  });

  it('the subject group\'s extra fee is charged with the plan, once', async () => {
    const it2 = await student('IT001', aided.id, 'Open', groupIT.id);
    await call('POST', `/api/admin/fees/structures/${aided.plan}/assign`, { body: { studentId: it2 } });
    const { body } = await call('GET', `/api/admin/fees/students/${it2}`);
    const g = body.items.find((i) => i.label === 'Subject group fee: Information Technology');
    assert.equal(Number(g.amount), 5000);
    assert.equal(body.summary.outstanding, 16500);
  });

  it('the government share is marked received with the bank reference', async () => {
    const list = await call('GET', '/api/admin/fees/government?status=expected');
    assert.equal(list.body.totals.expected, 10000);
    assert.equal((await call('POST', '/api/admin/fees/government/received', { body: { ids: [list.body.shares[0].id], reference: '' } })).status, 400);
    const r = await call('POST', '/api/admin/fees/government/received', { body: { ids: [list.body.shares[0].id], reference: 'MAHADBT-UTR-7781' } });
    assert.equal(r.body.updated, 1);
    const after2 = await call('GET', '/api/admin/fees/government');
    assert.deepEqual(after2.body.totals, { expected: 0, received: 10000 });
    // Filtering the list to what is still expected keeps both totals whole
    const filtered = await call('GET', '/api/admin/fees/government?status=expected');
    assert.equal(filtered.body.shares.length, 0);
    assert.deepEqual(filtered.body.totals, { expected: 0, received: 10000 });
  });
});

describe('receipts', () => {
  let stA; let stU; let payA;
  it('number each section in its own series for the academic year', async () => {
    stA = await student('RA001', aided.id, 'Open'); stU = await student('RU001', unaided.id, 'Open');
    await call('POST', `/api/admin/fees/structures/${aided.plan}/assign`, { body: { studentId: stA } });
    await call('POST', `/api/admin/fees/structures/${unaided.plan}/assign`, { body: { studentId: stU } });
    payA = (await call('POST', '/api/admin/fees/payments', { body: { studentId: stA, amount: 3000, method: 'cash' } })).body.payment;
    const payU = (await call('POST', '/api/admin/fees/payments', { body: { studentId: stU, amount: 2000, method: 'upi', reference: 'UPI123' } })).body.payment;
    assert.match(payA.receiptNo, /^A\/2026-27\/\d{5}$/);
    assert.match(payU.receiptNo, /^U\/2026-27\/\d{5}$/);
  });

  it('a cancelled receipt needs a reason, stops counting everywhere and opens its charges again', async () => {
    const before2 = (await call('GET', '/api/admin/fees/day-end')).body.total;
    assert.equal((await call('POST', `/api/admin/fees/payments/${payA.id}/cancel`, { body: { reason: '' } })).status, 400);
    const r = await call('POST', `/api/admin/fees/payments/${payA.id}/cancel`, { body: { reason: 'Wrong student', refundMethod: 'cash' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call('GET', '/api/admin/fees/day-end')).body.total, before2 - 3000);
    const fees = (await call('GET', `/api/admin/fees/students/${stA}`)).body;
    assert.equal(fees.summary.paid, 0);
    assert.ok(fees.items.every((i) => i.status === 'unpaid' || i.status === 'waived'));
    const reg = (await call('GET', '/api/admin/fees/cancelled')).body.receipts;
    assert.deepEqual([reg[0].receiptNo, reg[0].reason, reg[0].refundMethod], [payA.receiptNo, 'Wrong student', 'cash']);
    assert.equal((await call('POST', `/api/admin/fees/payments/${payA.id}/cancel`, { body: { reason: 'Again' } })).status, 404, 'once only');
    const next = (await call('POST', '/api/admin/fees/payments', { body: { studentId: stA, amount: 100, method: 'cash' } })).body.payment;
    assert.notEqual(next.receiptNo, payA.receiptNo, 'a cancelled number is never given again');
  });

  it('only the institute admin can cancel, not an accountant', async () => {
    // The demo college's accountant (staff role "accountant") can take payments but not cancel them
    const r0 = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: 'demo-college', role: 'employee', identifier: 'EMP008', password: 'Employee@123', captchaToken: issueCaptchaToken() }) });
    assert.equal(r0.status, 200);
    const acc = r0.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
    assert.equal((await call('GET', '/api/admin/fees/summary', { cookie: acc })).status, 200, 'the accountant does use the fee desk');
    const r = await call('POST', '/api/admin/fees/payments/11111111-1111-4111-8111-111111111111/cancel', { cookie: acc, body: { reason: 'Mistake' } });
    assert.equal(r.status, 403);
    assert.match(r.body.message, /Only the institute admin/);
  });
});

describe('no-dues certificate', () => {
  it('is refused while anything is owed, with the amount, and issued once all is paid', async () => {
    const s = await student('ND001', aided.id, 'SC');
    await call('POST', `/api/admin/fees/structures/${aided.plan}/assign`, { body: { studentId: s } });
    const no = await call('GET', `/api/admin/fees/students/${s}/no-dues.pdf`);
    assert.equal(no.status, 409);
    assert.match(no.body.message, /1,500/);
    await call('POST', '/api/admin/fees/payments', { body: { studentId: s, amount: 1500, method: 'cash' } });
    const yes = await fetch(`${base}/api/admin/fees/students/${s}/no-dues.pdf`, { headers: { cookie: admin } });
    assert.equal(yes.status, 200);
    assert.equal(Buffer.from(await yes.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  });
});
