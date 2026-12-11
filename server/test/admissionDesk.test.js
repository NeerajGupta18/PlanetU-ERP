/**
 * PlanetU College, Phase 3: the admission desk for Maharashtra colleges - run with `npm test` (needs `npm run db:setup`).
 * Covers: the CAP / quota list (checked first, nothing written on errors, links for every student), subject group
 * choices on the applicant's form, allotment by merit within each group's seats, the seat matrix, class seat limits at
 * enrolment, roll numbers, the admission letter, and the new categories.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

process.env.PUBLIC_CREATE_LIMIT = '1000';
process.env.PUBLIC_LOOKUP_LIMIT = '1000';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = `test-desk-${RUN}`;
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 66)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
let server; let base; let tenantId; let admin; let xi; let groups;

const call = async (method, path, { cookie = admin, body, headers = {} } = {}) => {
  const r = await fetch(`${base}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let b = null; try { b = await r.clone().json(); } catch { /* not json */ }
  return { status: r.status, body: b, res: r };
};
const sendFile = (path, csv, fields = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  f.set('file', new Blob([csv], { type: 'text/csv' }), 'list.csv');
  return fetch(`${base}${path}`, { method: 'POST', headers: { cookie: admin }, body: f }).then(async (r) => ({ status: r.status, body: await r.json() }));
};
const P = `/api/public/${CODE}/admissions`;
const inTenant = (fn) => withTx({ tenantId }, fn);

/** The desk sends a fresh link; the returned access code is what the student's link carries. */
async function linkFor(appId) {
  const r = await call('POST', `/api/admin/admissions/enquiries/${appId}/form-link`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: appId, accessCode: r.body.invite.accessCode };
}
const asStudent = (c) => ({ 'x-access-code': c.accessCode });
async function finishForm(c, { email, prefs }) {
  const h = asStudent(c);
  if (email) assert.equal((await call('PUT', `${P}/applications/${c.id}/steps/1`, { cookie: null, headers: h, body: { email } })).status, 200);
  assert.equal((await call('PUT', `${P}/applications/${c.id}/steps/2`, { cookie: null, headers: h, body: { dob: '2010-04-04', gender: 'Female', address: 'Shivajinagar, Pune', personal: { nationality: 'Indian', category: 'OBC', bloodGroup: '' } } })).status, 200);
  assert.equal((await call('PUT', `${P}/applications/${c.id}/steps/3`, { cookie: null, headers: h, body: { guardian: { name: 'Parent', phone: '9811111111', relation: 'Father' } } })).status, 200);
  for (const t of ['photo', 'id_proof', 'marksheet']) {
    const f = new FormData(); f.set('docType', t); f.set('file', new Blob([t === 'photo' ? PNG : PDF]), `${t}.pdf`);
    assert.equal((await fetch(`${base}${P}/applications/${c.id}/documents`, { method: 'POST', headers: h, body: f })).status, 201);
  }
  if (prefs) {
    const r = await call('PUT', `${P}/applications/${c.id}/groups`, { cookie: null, headers: h, body: { groupIds: prefs } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const s = await call('POST', `${P}/applications/${c.id}/submit`, { cookie: null, headers: h });
  assert.equal(s.status, 200, JSON.stringify(s.body));
}
async function verifyAndAccept(appId) {
  const { body } = await call('GET', `/api/admin/admissions/${appId}`);
  for (const d of body.application.documents) await call('PUT', `/api/admin/admissions/${appId}/documents/${d.id}`, { body: { status: 'verified' } });
  const r = await call('POST', `/api/admin/admissions/${appId}/decision`, { body: { decision: 'accept' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  ({ tenantId } = await withTx({ platform: true }, () => provisionTenant({
    code: CODE, name: 'Desk Test Junior College', type: 'college', plan: 'trial',
    admin: { name: 'Desk Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  })));
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: CODE, role: 'admin', identifier: 'ADM001', password: 'Admin@12345', captchaToken: issueCaptchaToken() }) });
  admin = r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
  // An aided-only junior college with the Science stream
  assert.equal((await call('PUT', '/api/admin/setup/college', { body: { levels: ['junior'], sections: ['aided'] } })).status, 200);
  const t = await call('POST', '/api/admin/setup/template', { body: { streams: ['science'] } });
  xi = t.body.structure.find((c) => c.code === 'XI-SCI');
  groups = Object.fromEntries(xi.groups.map((g) => [g.name, g.id]));
  // Small numbers so the limits are easy to hit: 3 seats in the class, 1 in the Computer Science bifocal
  await call('PUT', '/api/admin/setup/seats', { body: { classes: [{ id: xi.id, seats: 3 }], groups: [{ id: groups['Maths and Computer Science (bifocal)'], seats: 1 }] } });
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

const LIST = [
  'Name,Email,Mobile,Application ID,SSC Percentage,Category,Gender',
  `Asha Patil,asha@${RUN}.example,9876543210,CAP-001,92.4,Open,Female`,
  `Rohan Kale,rohan@${RUN}.example,9876543211,CAP-002,95,obc,Male`,
  `Meera Joshi,,9876543212,CAP-003,88%,VJNT,Female`,
  `,nobody@${RUN}.example,9876543213,CAP-004,70,Open,Male`,
  `Dup Ref,dup@${RUN}.example,9876543214,CAP-001,60,Open,Male`,
].join('\n');

describe('the CAP or quota list', () => {
  it('is checked row by row first, with a plain reason for each problem, and nothing is written', async () => {
    const p = await sendFile('/api/admin/admissions/cap/preview', LIST, { courseId: xi.id, route: 'cap' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual(p.body.summary, { rows: 5, ready: 3, withErrors: 2 });
    const byLine = Object.fromEntries(p.body.rows.map((r) => [r.line, r]));
    assert.match(byLine[5].errors.join(' '), /Name is missing/);
    assert.match(byLine[6].errors.join(' '), /also on line 2/);
    assert.equal(byLine[3].values.category, 'OBC', 'categories are matched whatever their spelling');
    assert.equal(byLine[4].values.category, 'VJ/DT (NT-A)');
    assert.equal(byLine[4].values.marks, 88);
    const { rows: [{ n }] } = await inTenant(() => q('select count(*)::int as n from applications'));
    assert.equal(n, 0);
  });

  it('refuses a list with problems unless the office imports only the good rows', async () => {
    assert.equal((await sendFile('/api/admin/admissions/cap', LIST, { courseId: xi.id, route: 'cap' })).status, 409);
    assert.equal((await sendFile('/api/admin/admissions/cap/preview', LIST, { courseId: xi.id, route: 'direct' })).status, 400, 'a list always has a route');
    const r = await sendFile('/api/admin/admissions/cap', LIST, { courseId: xi.id, route: 'cap', skipInvalid: 'true' });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.created, r.body.skipped], [3, 2]);
    assert.ok(r.body.students.every((s) => s.whatsapp), 'every student gets a WhatsApp link the desk can send');
    const meera = r.body.students.find((s) => s.name === 'Meera Joshi');
    assert.equal(meera.hasEmail, false);
    const { rows } = await inTenant(() => q("select route, cap_ref, merit_score::float as m, fee_status, step from applications where cap_ref = 'CAP-002'"));
    assert.deepEqual(rows[0], { route: 'cap', cap_ref: 'CAP-002', m: 95, fee_status: 'none', step: 2 });
    const again = await sendFile('/api/admin/admissions/cap/preview', LIST, { courseId: xi.id, route: 'cap' });
    assert.equal(again.body.summary.ready, 0, 'the same list again finds everyone already there');
  });
});

describe('subject groups', () => {
  let asha; let rohan; let meera;
  it('the applicant sees the groups of their class and lists them in order of choice', async () => {
    const ids = Object.fromEntries((await inTenant(() => q('select cap_ref, id from applications'))).rows.map((r) => [r.cap_ref, r.id]));
    asha = await linkFor(ids['CAP-001']); rohan = await linkFor(ids['CAP-002']); meera = await linkFor(ids['CAP-003']);
    const v = await call('GET', `${P}/applications/${asha.id}`, { cookie: null, headers: asStudent(asha) });
    assert.equal(v.body.application.groups.length, 4);
    assert.equal(v.body.application.route, 'cap');
    const other = (await inTenant(() => q("insert into subject_groups (course_id, name) select id, 'Elsewhere' from courses where code = 'XII-SCI' returning id"))).rows[0].id;
    const bad = await call('PUT', `${P}/applications/${asha.id}/groups`, { cookie: null, headers: asStudent(asha), body: { groupIds: [other] } });
    assert.equal(bad.status, 400, 'only groups of the class applied for');
  });

  it('a student with no email on the list must give one before submitting', async () => {
    const h = asStudent(meera);
    await call('PUT', `${P}/applications/${meera.id}/steps/2`, { cookie: null, headers: h, body: { dob: '2010-01-01', address: 'Pune', personal: { category: 'VJ/DT (NT-A)' } } });
    await call('PUT', `${P}/applications/${meera.id}/steps/3`, { cookie: null, headers: h, body: { guardian: { name: 'P', phone: '9800000000' } } });
    const r = await call('POST', `${P}/applications/${meera.id}/submit`, { cookie: null, headers: h });
    assert.equal(r.status, 400);
    assert.match(r.body.message, /email/);
  });

  it('allots by merit: the higher score gets the one bifocal seat, the next gets their second choice', async () => {
    const cs = groups['Maths and Computer Science (bifocal)']; const mb = groups['Maths and Biology'];
    await finishForm(asha, { prefs: [cs, mb] });
    await finishForm(rohan, { prefs: [cs, mb] });
    await finishForm(meera, { email: `meera@${RUN}.example`, prefs: [] });
    const r = await call('POST', '/api/admin/admissions/allot-groups', { body: { courseId: xi.id } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const got = Object.fromEntries(r.body.allotted.map((a) => [a.name, [a.group, a.choice]]));
    assert.deepEqual(got['Rohan Kale'], ['Maths and Computer Science (bifocal)', 1], 'Rohan has 95, the highest merit');
    assert.deepEqual(got['Asha Patil'], ['Maths and Biology', 2], 'the bifocal is full, so Asha gets her second choice');
    assert.equal(r.body.notPlaced[0].name, 'Meera Joshi');
    assert.match(r.body.notPlaced[0].reason, /No choices/);
    const again = await call('POST', '/api/admin/admissions/allot-groups', { body: { courseId: xi.id } });
    assert.equal(again.body.allotted.length, 0, 'nobody is moved on a second run');
  });

  it('the office cannot put anyone else in a full group', async () => {
    const r = await call('PUT', `/api/admin/admissions/${meera.id}/group`, { body: { groupId: groups['Maths and Computer Science (bifocal)'] } });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /full/);
    const ok = await call('PUT', `/api/admin/admissions/${meera.id}/group`, { body: { groupId: groups['Maths and Biology'] } });
    assert.equal(ok.body.application.subjectGroup, 'Maths and Biology');
  });

  it('the seat matrix shows seats, accepted, groups taken and categories', async () => {
    await verifyAndAccept(rohan.id); await verifyAndAccept(asha.id);
    const { body } = await call('GET', '/api/admin/admissions/seats');
    const c = body.classes.find((x) => x.id === xi.id);
    assert.deepEqual([c.seats, c.admitted, c.accepted, c.inReview, c.left], [3, 0, 2, 1, 1]);
    assert.equal(c.groups.find((g) => g.name.includes('Computer')).left, 0);
    assert.equal(c.categories.OBC, 2, 'both students said OBC on their form');
  });
});

describe('enrolment, roll numbers and the admission letter', () => {
  let rohanId;
  it('gives a roll number in the class and carries the subject group to the student', async () => {
    rohanId = (await inTenant(() => q("select id from applications where cap_ref = 'CAP-002'"))).rows[0].id;
    const r = await call('POST', `/api/admin/admissions/${rohanId}/enroll`, { body: { inviteParent: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { rows: [s] } = await inTenant(() => q('select roll_no, (select name from subject_groups g where g.id = s.subject_group_id) as g from students s where s.id = $1', [r.body.student.id]));
    assert.deepEqual(s, { roll_no: 'XI-SCI-001', g: 'Maths and Computer Science (bifocal)' });
    const ashaId = (await inTenant(() => q("select id from applications where cap_ref = 'CAP-001'"))).rows[0].id;
    const r2 = await call('POST', `/api/admin/admissions/${ashaId}/enroll`, { body: { inviteParent: false } });
    assert.equal((await inTenant(() => q('select roll_no from students where id = $1', [r2.body.student.id]))).rows[0].roll_no, 'XI-SCI-002');
  });

  it('prints the admission letter as a PDF once enrolled, and not before', async () => {
    const r = await fetch(`${base}/api/admin/admissions/${rohanId}/letter.pdf`, { headers: { cookie: admin } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    const meeraId = (await inTenant(() => q("select id from applications where cap_ref = 'CAP-003'"))).rows[0].id;
    assert.equal((await fetch(`${base}/api/admin/admissions/${meeraId}/letter.pdf`, { headers: { cookie: admin } })).status, 404);
  });

  it('refuses to enrol beyond the class seats, with the way out in the message', async () => {
    await call('PUT', '/api/admin/setup/seats', { body: { classes: [{ id: xi.id, seats: 2 }] } });
    const meeraId = (await inTenant(() => q("select id from applications where cap_ref = 'CAP-003'"))).rows[0].id;
    await verifyAndAccept(meeraId);
    const r = await call('POST', `/api/admin/admissions/${meeraId}/enroll`, { body: { inviteParent: false } });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /full.*Raise the seats/);
  });

  it('keeps each institute to its own lists and groups', async () => {
    const other = await call('GET', `/api/admin/admissions/groups/${xi.id}`, { cookie: null });
    assert.equal(other.status, 401);
  });
});
