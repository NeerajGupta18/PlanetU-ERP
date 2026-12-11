/**
 * PlanetU College, Phase 5: exam forms and hall tickets - run with `npm test` (needs `npm run db:setup` first).
 * Covers: the mode the college setup suggests, eligibility from the records (attendance, other fees due), the exam fee
 * going into the student's fees (with the late fee after the last date), the office filling forms for a whole class,
 * approval only once the fee is paid, seat numbers, rejection letting off an unpaid fee, hall tickets (college-run exams
 * only, own ticket only), the public QR check page, and the list for the board or university portal.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';

const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const { closePool, q, withTx } = await import('../src/db/pool.js');
const { issueCaptchaToken } = await import('../src/services/captcha.service.js');
const { provisionTenant } = await import('../src/services/tenant.service.js');

const RUN = Date.now().toString(36);
const CODE = `test-exf-${RUN}`;
const iso = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
let server; let base; let tenantId; let admin; let xi; let xii;
const S = {}; // students by key: { id, cookie }

const call = async (method, path, { cookie = admin, body } = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let b = null; try { b = await r.clone().json(); } catch { /* pdf or csv */ }
  return { status: r.status, body: b, res: r };
};
const inTenant = (fn) => withTx({ tenantId }, fn);
const login = async (role, identifier, password) => {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: CODE, role, identifier, password, captchaToken: issueCaptchaToken() }) });
  assert.equal(r.status, 200);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
};
const hash = bcrypt.hashSync('Student@123', 10);
async function student(key, courseId, { attendance = [] } = {}) {
  const code = `EXF-${key}`;
  const id = await inTenant(async () => {
    const { rows: [s] } = await q(
      `insert into students (student_code, enrollment_no, roll_no, name, email, course_id, semester, status, attendance)
       values ($1, $1, $2, $3, $4, $5, 1, 'Active', $6) returning id`,
      [code, key, `Student ${key} Patil`, `${code.toLowerCase()}@${RUN}.example`, courseId, JSON.stringify(attendance)],
    );
    await q("insert into users (role, login_id, email, name, password_hash, student_id) values ('student', $1, $2, $3, $4, $5)", [code, `${code.toLowerCase()}@${RUN}.example`, `Student ${key}`, hash, s.id]);
    return s.id;
  });
  S[key] = { id, cookie: await login('student', code, 'Student@123') };
  return S[key];
}
const pay = async (studentId, amount) => {
  const r = await call('POST', '/api/admin/fees/payments', { body: { studentId, amount, method: 'cash' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
};
const win = async (body) => {
  const r = await call('POST', '/api/admin/exam-forms', { body: { opensOn: iso(-5), closesOn: iso(5), ...body } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.window;
};

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  ({ tenantId } = await withTx({ platform: true }, () => provisionTenant({
    code: CODE, name: 'Exam Form Junior College', type: 'college', plan: 'trial',
    admin: { name: 'Exam Admin', email: `admin@${RUN}.example`, loginId: 'ADM001', password: 'Admin@12345' },
  })));
  admin = await login('admin', 'ADM001', 'Admin@12345');
  await call('PUT', '/api/admin/setup/year', { body: { start: '2026-06-01', end: '2027-04-30' } });
  await call('PUT', '/api/admin/setup/college', { body: { levels: ['junior'], sections: ['aided'] } });
  const t = await call('POST', '/api/admin/setup/template', { body: { streams: ['science'] } });
  xi = t.body.structure.find((c) => c.code === 'XI-SCI');
  xii = t.body.structure.find((c) => c.code === 'XII-SCI');
  await student('A', xii.id, { attendance: [{ subject: 'Physics', attended: 45, total: 50 }] });
  await student('B', xii.id, { attendance: [{ subject: 'Physics', attended: 20, total: 50 }] }); // 40%
  await student('C', xii.id);
  await student('D', xii.id);
  await student('E', xi.id); // a different class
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

describe('Phase 5: exam forms', () => {
  let board; let internal;

  it('suggests the HSC Board for a junior college class and checks the round', async () => {
    const m = await call('GET', `/api/admin/exam-forms/suggest-mode?courseIds=${xii.id}`);
    assert.equal(m.body.mode, 'board');
    assert.equal((await call('POST', '/api/admin/exam-forms', { body: { name: 'No classes', mode: 'board', courseIds: [], opensOn: iso(0), closesOn: iso(5) } })).status, 400);
    assert.equal((await call('POST', '/api/admin/exam-forms', { body: { name: 'Back dates', mode: 'board', courseIds: [xii.id], opensOn: iso(5), closesOn: iso(0) } })).status, 400);
    board = await win({ name: 'HSC February 2027', mode: 'board', courseIds: [xii.id], fee: 520, minAttendance: 75, requireNoDues: true });
    assert.equal(board.mode, 'board');
  });

  it('a student fills the form; the exam fee goes into their fees', async () => {
    const mine = await call('GET', '/api/student/exam-forms', { cookie: S.A.cookie });
    const w = mine.body.windows.find((x) => x.id === board.id);
    assert.equal(w.eligible, true);
    const r = await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.A.cookie, body: { kind: 'regular' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.form.status, 'submitted');
    assert.equal(r.body.form.feeAmount, 520);
    const fees = await call('GET', `/api/admin/fees/students/${S.A.id}`);
    assert.ok(fees.body.items.some((i) => i.label === 'Exam form fee: HSC February 2027' && Number(i.amount) === 520));
    assert.equal((await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.A.cookie, body: {} })).status, 409, 'not twice');
  });

  it('refuses a student below the minimum attendance, with the reason from the records', async () => {
    const mine = await call('GET', '/api/student/exam-forms', { cookie: S.B.cookie });
    const w = mine.body.windows.find((x) => x.id === board.id);
    assert.equal(w.eligible, false);
    assert.match(w.reasons.join(' '), /75% attendance \(now 40%\)/);
    const r = await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.B.cookie, body: {} });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /attendance/);
  });

  it('refuses a student with other fees due when the round asks for no dues', async () => {
    await inTenant(() => q("insert into student_fee_items (student_id, label, amount, due_date) values ($1, 'Tuition fee', 3000, $2)", [S.C.id, iso(-10)]));
    const r = await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.C.cookie, body: {} });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /other fees due first \(Rs\. 3,000\)/);
    // The exam fee itself never blocks: once tuition is paid C can fill it
    await pay(S.C.id, 3000);
    assert.equal((await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.C.cookie, body: {} })).status, 201);
  });

  it('junior college forms carry the compulsory subjects, and a second language can be added', async () => {
    const mine = await call('GET', '/api/student/exam-forms', { cookie: S.D.cookie });
    const w = mine.body.windows.find((x) => x.id === board.id);
    assert.ok(w.defaults.includes('English') && w.defaults.includes('Physics'));
    assert.ok(w.subjects.includes('Marathi') && !w.defaults.includes('Marathi'));
    const a = (await call('GET', `/api/admin/exam-forms/${board.id}/forms`)).body.forms.find((f) => f.studentId === S.A.id);
    assert.ok(a.subjects.includes('Chemistry'), 'a form filled without a choice gets the compulsory subjects');
  });

  it('a student of another class cannot fill it, and does not see it', async () => {
    assert.equal((await call('POST', `/api/student/exam-forms/${board.id}`, { cookie: S.E.cookie, body: {} })).status, 404);
    const mine = await call('GET', '/api/student/exam-forms', { cookie: S.E.cookie });
    assert.ok(!mine.body.windows.some((x) => x.id === board.id));
  });

  it('the office fills the rest of the class in one click and lists who could not be filled', async () => {
    const r = await call('POST', `/api/admin/exam-forms/${board.id}/fill-all`);
    assert.equal(r.status, 200);
    assert.equal(r.body.created, 1); // D
    assert.equal(r.body.skipped.length, 1); // B, attendance
    assert.match(r.body.skipped[0].reason, /attendance/);
    // The institute admin may allow B anyway, with a written reason that stays on the form
    assert.equal((await call('POST', `/api/admin/exam-forms/${board.id}/forms`, { body: { studentId: S.B.id, overrideReason: '' } })).status, 409);
    const o = await call('POST', `/api/admin/exam-forms/${board.id}/forms`, { body: { studentId: S.B.id, overrideReason: 'Medical certificate accepted by the principal' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.match(o.body.form.reason, /Allowed by the office: Medical certificate/);
    const list = await call('GET', `/api/admin/exam-forms/${board.id}/forms`);
    assert.equal(list.body.forms.length, 4);
    assert.equal(list.body.notFilled, 0);
  });

  it('approves only forms whose exam fee is paid; a board exam gives no seat number here', async () => {
    const list = (await call('GET', `/api/admin/exam-forms/${board.id}/forms`)).body.forms;
    const a = list.find((f) => f.studentId === S.A.id);
    const r1 = await call('POST', `/api/admin/exam-forms/${board.id}/decide`, { body: { action: 'approve', ids: [a.id] } });
    assert.equal(r1.body.done, 0);
    assert.match(r1.body.skipped[0].reason, /fee not paid/);
    await pay(S.A.id, 520);
    const r2 = await call('POST', `/api/admin/exam-forms/${board.id}/decide`, { body: { action: 'approve', allReady: true } });
    assert.equal(r2.body.done, 1);
    const after2 = (await call('GET', `/api/admin/exam-forms/${board.id}/forms?status=approved`)).body.forms;
    assert.equal(after2.length, 1);
    assert.equal(after2[0].seatNo, null);
  });

  it('a rejection needs a reason and lets off the unpaid exam fee', async () => {
    const d = (await call('GET', `/api/admin/exam-forms/${board.id}/forms`)).body.forms.find((f) => f.studentId === S.D.id);
    assert.equal((await call('POST', `/api/admin/exam-forms/${board.id}/decide`, { body: { action: 'reject', ids: [d.id], reason: '' } })).status, 400);
    const r = await call('POST', `/api/admin/exam-forms/${board.id}/decide`, { body: { action: 'reject', ids: [d.id], reason: 'Left the college' } });
    assert.equal(r.body.done, 1);
    const fees = await call('GET', `/api/admin/fees/students/${S.D.id}`);
    assert.equal(fees.body.items.find((i) => i.label.startsWith('Exam form fee')).status, 'waived');
  });

  it('the board list downloads as CSV, and the board (not the college) issues its hall ticket', async () => {
    const r = await call('GET', `/api/admin/exam-forms/${board.id}/export.csv`);
    assert.equal(r.status, 200);
    const text = await r.res.text();
    assert.match(text, /PRN,Enrolment no,Roll no,Name/);
    assert.match(text, /EXF-A/);
    assert.doesNotMatch(text, /EXF-D/, 'only approved forms by default');
    assert.equal((await call('GET', `/api/admin/exam-forms/${board.id}/hall-tickets.pdf`)).status, 409);
  });

  it('classes, mode and fee are fixed once forms exist; the round can still close', async () => {
    assert.equal((await call('PUT', `/api/admin/exam-forms/${board.id}`, { body: { fee: 600 } })).status, 409);
    assert.equal((await call('DELETE', `/api/admin/exam-forms/${board.id}`)).status, 409);
    const c = await call('PUT', `/api/admin/exam-forms/${board.id}`, { body: { status: 'closed' } });
    assert.equal(c.body.window.status, 'closed');
  });

  it('a college-run exam gives seat numbers and hall tickets with a QR check', async () => {
    // An internal exam with two papers, linked so its papers and dates go on the hall ticket
    const ex = await call('POST', '/api/admin/exams', { body: { courseId: xii.id, semester: 1, name: 'Prelim 2026', kind: 'term' } });
    assert.equal(ex.status, 201, JSON.stringify(ex.body));
    const examId = ex.body.id || ex.body.exam?.id;
    for (const subject of ['Physics', 'Chemistry']) await call('POST', `/api/admin/exams/${examId}/papers`, { body: { subject, maxMarks: 70, passMarks: 25 } });
    internal = await win({ name: 'Prelim 2026', mode: 'autonomous', courseIds: [xii.id], examId, fee: 0, seatPrefix: 'PR' });
    const tt = await call('GET', `/api/admin/exam-forms/${internal.id}/timetable`);
    assert.equal(tt.body.papers.length, 2);
    const set = await call('PUT', `/api/admin/exam-forms/${internal.id}/timetable`, { body: { papers: tt.body.papers.map((p, i) => ({ id: p.id, date: iso(10 + i), time: '11:00 am to 2:00 pm' })) } });
    assert.equal(set.body.papers[0].time, '11:00 am to 2:00 pm');

    // A fills only Physics; no fee, so the form can be approved straight away
    const r = await call('POST', `/api/student/exam-forms/${internal.id}`, { cookie: S.A.cookie, body: { subjects: ['Physics'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body.form.subjects, ['Physics']);
    assert.equal((await call('POST', `/api/student/exam-forms/${internal.id}`, { cookie: S.C.cookie, body: { subjects: ['Maths'] } })).status, 400);
    await call('POST', `/api/student/exam-forms/${internal.id}`, { cookie: S.C.cookie, body: {} });

    // C has no approved form yet: no hall ticket
    assert.equal((await call('GET', `/api/student/exam-forms/${internal.id}/hall-ticket.pdf`, { cookie: S.C.cookie })).status, 409);
    const ap = await call('POST', `/api/admin/exam-forms/${internal.id}/decide`, { body: { action: 'approve', allReady: true } });
    assert.equal(ap.body.done, 2);
    const seats = (await call('GET', `/api/admin/exam-forms/${internal.id}/forms`)).body.forms.map((f) => f.seatNo).sort();
    assert.deepEqual(seats, ['PR0001', 'PR0002']);

    const all = await call('GET', `/api/admin/exam-forms/${internal.id}/hall-tickets.pdf`);
    assert.equal(all.status, 200);
    assert.equal(all.res.headers.get('content-type'), 'application/pdf');
    const own = await call('GET', `/api/student/exam-forms/${internal.id}/hall-ticket.pdf`, { cookie: S.A.cookie });
    assert.equal(own.status, 200);
    // E (another class, never filled) gets nothing
    assert.equal((await call('GET', `/api/student/exam-forms/${internal.id}/hall-ticket.pdf`, { cookie: S.E.cookie })).status, 409);
    const mine = await call('GET', '/api/student/exam-forms', { cookie: S.A.cookie });
    assert.equal(mine.body.windows.find((x) => x.id === internal.id).hallTicket, true);
  });

  it('the QR check page shows only that the ticket is real, with a first name and initials', async () => {
    const token = await inTenant(async () => (await q('select token from exam_forms where student_id = $1 and window_id = $2', [S.A.id, internal.id])).rows[0].token);
    const r = await call('GET', `/api/public/${CODE}/verify/hall-ticket/${token}`, { cookie: null });
    assert.equal(r.status, 200);
    assert.equal(r.body.valid, true);
    assert.equal(r.body.name, 'Student A. P.');
    assert.equal(r.body.seatNo, 'PR0001');
    assert.equal(r.body.institute, 'Exam Form Junior College');
    assert.ok(!JSON.stringify(r.body).includes('@'), 'no email');
    assert.equal((await call('GET', `/api/public/${CODE}/verify/hall-ticket/${'0'.repeat(32)}`, { cookie: null })).status, 404);
    assert.equal((await call('GET', `/api/public/demo-college/verify/hall-ticket/${token}`, { cookie: null })).status, 404, 'another institute code finds nothing');
    // A board exam form token is not a college hall ticket
    const bt = await inTenant(async () => (await q('select token from exam_forms where student_id = $1 and window_id = $2', [S.A.id, board.id])).rows[0].token);
    assert.equal((await call('GET', `/api/public/${CODE}/verify/hall-ticket/${bt}`, { cookie: null })).status, 404);
  });

  it('after the last date the late fee is added; after the late date only the office can fill', async () => {
    const late = await win({ name: 'Supplementary', mode: 'board', courseIds: [xii.id], opensOn: iso(-10), closesOn: iso(-2), lateUntil: iso(3), fee: 400, lateFee: 100 });
    const r = await call('POST', `/api/student/exam-forms/${late.id}`, { cookie: S.A.cookie, body: {} });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.form.feeAmount, 500);
    assert.equal(r.body.form.late, true);
    const past = await win({ name: 'Old round', mode: 'board', courseIds: [xii.id], opensOn: iso(-10), closesOn: iso(-2), fee: 0 });
    const s = await call('POST', `/api/student/exam-forms/${past.id}`, { cookie: S.C.cookie, body: {} });
    assert.equal(s.status, 409);
    assert.match(s.body.message, /last date/);
    assert.equal((await call('POST', `/api/admin/exam-forms/${past.id}/forms`, { body: { studentId: S.C.id } })).status, 201);
  });

  it("another institute's admin cannot see these rounds", async () => {
    const other = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: 'demo-college', role: 'admin', identifier: 'ADM001', password: 'Admin@123', captchaToken: issueCaptchaToken() }) });
    const cookie = other.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
    assert.equal((await call('GET', `/api/admin/exam-forms/${board.id}/forms`, { cookie })).status, 404);
    const list = await call('GET', '/api/admin/exam-forms', { cookie });
    assert.ok(!list.body.windows.some((w) => w.id === board.id));
  });
});
