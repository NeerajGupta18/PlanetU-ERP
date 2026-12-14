/**
 * PlanetU College, Phase 6: the ID card desk - run with `npm test` (needs `npm run db:setup` first).
 * Covers: student and staff cards, both print formats (PVC card pages and A4 ten-up sheets), the card register,
 * reissue (old card cancelled, numbered new card, fee into the student's fees), cancelling a card, the QR check page
 * (valid, replaced, student left), staff photo and blood group, and that another institute sees nothing.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = `test-idc-${RUN}`;
let server; let base; let tenantId; let admin; let xi; const S = {}; let emp;

const call = async (method, path, { cookie = admin, body } = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let b = null; try { b = await r.clone().json(); } catch { /* pdf */ }
  return { status: r.status, body: b, res: r };
};
const inTenant = (fn) => withTx({ tenantId }, fn);
const login = async (code, role, identifier, password) => {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: code, role, identifier, password, captchaToken: issueCaptchaToken() }) });
  assert.equal(r.status, 200);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
};
const pdfPages = async (r) => {
  const buf = Buffer.from(await r.res.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  return (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
};
const tokenOf = (cardNo) => inTenant(async () => (await q('select token from id_cards where card_no = $1', [cardNo])).rows[0].token);

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  ({ tenantId } = await withTx({ platform: true }, () => provisionTenant({
    code: CODE, name: 'Card Test College', type: 'college', plan: 'trial',
    admin: { name: 'Card Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  })));
  admin = await login(CODE, 'admin', 'ADM001', 'Admin@12345');
  await call('PUT', '/api/admin/setup/year', { body: { start: '2026-06-01', end: '2027-04-30' } });
  await call('PUT', '/api/admin/setup/college', { body: { levels: ['junior'], sections: ['aided'] } });
  const t = await call('POST', '/api/admin/setup/template', { body: { streams: ['arts'] } });
  xi = t.body.structure.find((c) => c.code === 'XI-ART');
  await inTenant(async () => {
    for (let i = 1; i <= 12; i += 1) {
      const code = `IDC-${String(i).padStart(2, '0')}`;
      const { rows: [s] } = await q(
        `insert into students (student_code, enrollment_no, roll_no, name, email, course_id, semester, status, blood_group, guardian)
         values ($1, $1, $2, $3, $4, $5, 1, 'Active', 'B+', $6) returning id`,
        [code, String(i), `Card Student ${i} Kale`, `${code.toLowerCase()}@${RUN}.example`, xi.id, JSON.stringify({ name: 'Parent Kale', phone: '9800000000' })],
      );
      S[i] = s.id;
    }
    const { rows: [d] } = await q("insert into departments (name) values ('Arts') returning id");
    const { rows: [g] } = await q("insert into designations (name, department_id) values ('Assistant Professor', $1) returning id", [d.id]);
    emp = (await q("insert into employees (emp_code, name, email, department_id, designation_id) values ('EMPC1', 'Meera Card Joshi', $1, $2, $3) returning id", [`meera@${RUN}.example`, d.id, g.id])).rows[0].id;
  });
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

describe('Phase 6: ID card desk', () => {
  it('lists the class with photo and card state', async () => {
    const r = await call('GET', `/api/admin/id-cards/people?type=student&courseId=${xi.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.people.length, 12);
    assert.deepEqual(r.body.counts, { total: 12, withPhoto: 0, withCard: 0 });
    assert.equal(r.body.people[0].token, undefined, 'the QR token never leaves the server');
  });

  it('issues first cards once, then prints PVC pages and A4 ten-up sheets', async () => {
    const ids = Object.values(S);
    const i1 = await call('POST', '/api/admin/id-cards/issue', { body: { type: 'student', ids } });
    assert.equal(i1.body.issued, 12);
    assert.equal((await call('POST', '/api/admin/id-cards/issue', { body: { type: 'student', ids } })).body.issued, 0, 'never twice');
    const pvc = await call('GET', `/api/admin/id-cards/print.pdf?type=student&format=pvc&ids=${ids.slice(0, 3).join(',')}`);
    assert.equal(pvc.status, 200);
    assert.equal(await pdfPages(pvc), 6, 'front and back for each card');
    const a4 = await call('GET', `/api/admin/id-cards/print.pdf?type=student&format=a4&ids=${ids.join(',')}`);
    assert.equal(await pdfPages(a4), 4, '12 cards = two sheets of fronts and two of backs');
    const reg = await call('GET', '/api/admin/id-cards/register?type=student');
    assert.equal(reg.body.cards.length, 12);
    assert.equal(reg.body.cards[0].reasonLabel, 'First card');
    assert.equal(reg.body.cards[0].validTill, '2027-04-30', 'valid till the end of the academic year');
  });

  it('the QR check page says the card is valid, with a first name and initials only', async () => {
    const r = await call('GET', `/api/public/${CODE}/verify/id-card/${await tokenOf('S-IDC-01')}`, { cookie: null });
    assert.equal(r.status, 200);
    assert.equal(r.body.valid, true);
    assert.equal(r.body.name, 'Card S. 1. K.');
    assert.equal(r.body.studentCode, 'IDC-01');
    assert.ok(!JSON.stringify(r.body).includes('9800000000'), 'no phone number');
  });

  it('a lost card is reissued: the old one stops being valid and the fee goes into the student fees', async () => {
    const old = await tokenOf('S-IDC-01');
    assert.equal((await call('POST', `/api/admin/id-cards/student/${S[1]}/reissue`, { body: { reason: 'stolen' } })).status, 400);
    const r = await call('POST', `/api/admin/id-cards/student/${S[1]}/reissue`, { body: { reason: 'lost', fee: 100 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.card.cardNo, 'S-IDC-01-2');
    assert.equal(r.body.card.version, 2);
    const was = await call('GET', `/api/public/${CODE}/verify/id-card/${old}`, { cookie: null });
    assert.equal(was.body.valid, false);
    assert.match(was.body.reason, /replaced/);
    assert.equal((await call('GET', `/api/public/${CODE}/verify/id-card/${await tokenOf('S-IDC-01-2')}`, { cookie: null })).body.valid, true);
    const fees = await call('GET', `/api/admin/fees/students/${S[1]}`);
    assert.ok(fees.body.items.some((i) => i.label === 'ID card reissue (lost)' && Number(i.amount) === 100));
    const reg = await call('GET', '/api/admin/id-cards/register?search=IDC-01');
    assert.equal(reg.body.cards.length, 2);
    assert.ok(reg.body.cards.find((c) => c.version === 1).revokedAt);
  });

  it('a card of a student who left shows not valid, and a cancelled card too', async () => {
    await inTenant(() => q("update students set status = 'Inactive' where id = $1", [S[2]]));
    const left = await call('GET', `/api/public/${CODE}/verify/id-card/${await tokenOf('S-IDC-02')}`, { cookie: null });
    assert.equal(left.body.valid, false);
    assert.match(left.body.reason, /no longer active/);
    assert.equal((await call('POST', `/api/admin/id-cards/student/${S[3]}/cancel`, { body: { reason: '' } })).status, 400);
    assert.equal((await call('POST', `/api/admin/id-cards/student/${S[3]}/cancel`, { body: { reason: 'Took a transfer certificate' } })).status, 200);
    assert.equal((await call('GET', `/api/public/${CODE}/verify/id-card/${await tokenOf('S-IDC-03')}`, { cookie: null })).body.valid, false);
    assert.equal((await call('POST', `/api/admin/id-cards/student/${S[3]}/cancel`, { body: { reason: 'Again' } })).status, 409);
    // Printing again gives S3 a new card in use
    assert.equal((await call('POST', '/api/admin/id-cards/issue', { body: { type: 'student', ids: [S[3]] } })).body.issued, 1);
  });

  it('staff cards: blood group and photo, then a card with its own check', async () => {
    assert.equal((await call('PUT', `/api/admin/id-cards/employee/${emp}/details`, { body: { bloodGroup: 'Q9' } })).status, 400);
    const d = await call('PUT', `/api/admin/id-cards/employee/${emp}/details`, { body: { bloodGroup: 'o+' } });
    assert.equal(d.body.person.bloodGroup, 'O+');
    const list = await call('GET', '/api/admin/id-cards/people?type=employee');
    assert.equal(list.body.people.length, 1);
    assert.equal(list.body.people[0].designation, 'Assistant Professor');
    await call('POST', '/api/admin/id-cards/issue', { body: { type: 'employee', ids: [emp] } });
    const pdf = await call('GET', `/api/admin/id-cards/print.pdf?type=employee&format=pvc&ids=${emp}`);
    assert.equal(pdf.status, 200);
    const v = await call('GET', `/api/public/${CODE}/verify/id-card/${await tokenOf('E-EMPC1')}`, { cookie: null });
    assert.equal(v.body.valid, true);
    assert.equal(v.body.employeeCode, 'EMPC1');
    assert.equal(v.body.name, 'Meera C. J.');
    assert.equal((await call('POST', `/api/admin/id-cards/employee/${emp}/reissue`, { body: { reason: 'damaged', fee: 50 } })).status, 400, 'no fee for staff');
  });

  it('the single-card download still works and uses the card in use', async () => {
    const r = await call('GET', `/api/admin/students/${S[4]}/id-card.pdf`);
    assert.equal(r.status, 200);
    assert.equal(await pdfPages(r), 2);
    const blocked = await call('GET', `/api/admin/students/${S[2]}/id-card.pdf`);
    assert.equal(blocked.status, 409, 'not for a student who left');
  });

  it('vertical cards: the layout is saved for this college only, and prints portrait (PVC) and 9 to an A4 sheet', async () => {
    const before = await call('GET', '/api/admin/id-cards/people?type=student');
    assert.equal(before.body.layout, 'horizontal', 'landscape stays the default');
    assert.equal((await call('PUT', '/api/admin/id-cards/layout', { body: { layout: 'diagonal' } })).status, 400);
    assert.equal((await call('PUT', '/api/admin/id-cards/layout', { body: { layout: 'vertical' } })).body.layout, 'vertical');
    assert.equal((await call('GET', '/api/admin/id-cards/people?type=student')).body.layout, 'vertical');
    const ids = [S[4], S[5], S[6], S[7], S[8], S[9], S[10], S[11], S[12]];
    await call('POST', '/api/admin/id-cards/issue', { body: { type: 'student', ids } });
    const pvc = await call('GET', `/api/admin/id-cards/print.pdf?type=student&format=pvc&ids=${S[4]}`);
    const buf = Buffer.from(await pvc.res.arrayBuffer()).toString('latin1');
    assert.match(buf, /\/MediaBox \[0 0 153 242\.6\]/, 'a portrait CR80 page, 2.125 by 3.375 inches');
    assert.equal((buf.match(/\/Type \/Page\b/g) || []).length, 2);
    const a4 = await call('GET', `/api/admin/id-cards/print.pdf?type=student&format=a4&ids=${ids.join(',')}`);
    assert.equal(await pdfPages(a4), 2, 'nine portrait cards fill one sheet of fronts and one of backs');
    const ten = await call('GET', `/api/admin/id-cards/print.pdf?type=student&format=a4&ids=${[...ids, S[1]].join(',')}`);
    assert.equal(await pdfPages(ten), 4, 'the tenth card starts a new pair of sheets');
    const staff = await call('GET', `/api/admin/id-cards/print.pdf?type=employee&format=pvc&ids=${emp}`);
    assert.match(Buffer.from(await staff.res.arrayBuffer()).toString('latin1'), /\/MediaBox \[0 0 153 242\.6\]/, 'staff cards follow the same layout');
    // The single-card download from a student record uses the layout too
    const one = await call('GET', `/api/admin/students/${S[5]}/id-card.pdf`);
    assert.match(Buffer.from(await one.res.arrayBuffer()).toString('latin1'), /\/MediaBox \[0 0 153 242\.6\]/);
    // Another college is not affected
    const other = await login('demo-college', 'admin', 'ADM001', 'Admin@123');
    assert.equal((await call('GET', '/api/admin/id-cards/people?type=student', { cookie: other })).body.layout, 'horizontal');
  });

  it("another institute's admin sees none of it and cannot print these cards", async () => {
    const other = await login('demo-college', 'admin', 'ADM001', 'Admin@123');
    const reg = await call('GET', '/api/admin/id-cards/register', { cookie: other });
    assert.ok(!reg.body.cards.some((c) => String(c.cardNo).startsWith('S-IDC-')));
    assert.equal((await call('GET', `/api/admin/id-cards/print.pdf?type=student&ids=${S[4]}`, { cookie: other })).status, 404);
    assert.equal((await call('POST', `/api/admin/id-cards/student/${S[4]}/reissue`, { cookie: other, body: { reason: 'lost' } })).status, 404);
    assert.equal((await call('GET', `/api/public/demo-college/verify/id-card/${await tokenOf('S-IDC-04')}`, { cookie: null })).status, 404);
  });
});
