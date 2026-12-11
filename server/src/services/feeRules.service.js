/**
 * PlanetU College, Phase 4: the fee counter's Maharashtra jobs, on top of fees.service.js.
 *
 *   Category rules     "SC: 100% of Tuition, paid by the government (post-matric freeship)" or
 *                      "Staff ward: 50% of every head, let off by the college". Applied when a fee plan is charged
 *                      to a student (fees.assignStructure), so the student is only ever asked for their own share.
 *   Government share   what the government is expected to pay for each student, tracked until it arrives.
 *   Subject group fee  a group's extra fee (IT, bifocal), charged with the plan.
 *   Receipt series     one series per section and academic year (A/2026-27/00001, U/2026-27/00001).
 *   Cancellation       a receipt cancelled with a reason (and any refund) moves to a register; the payment is removed
 *                      so it stops counting everywhere, and its charges are open again.
 *   No-dues            what the no-dues certificate needs.
 */
import { isUuid, q } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { audit } from '../db/audit.js';
import { CATEGORIES } from './admissions.service.js';
import { readSetup } from './setup.service.js';

const round = (n) => Math.round(Number(n) * 100) / 100;

/* ------------------------------------------------------------------ category rules */

export async function listRules() {
  const { rows } = await q('select id, category, head, percent::float8 as percent, payer, scheme from fee_category_rules order by category, head');
  return rows;
}

export async function saveRule(body = {}, admin) {
  const category = String(body.category || '').trim();
  if (!CATEGORIES.includes(category) || !category) throw new HttpError(400, 'Choose a category from the list.');
  const head = String(body.head || '').trim();
  if (head.length > 60) throw new HttpError(400, 'Keep the fee head short, for example Tuition.');
  const percent = Number(body.percent);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) throw new HttpError(400, 'The share must be a percentage from 1 to 100.');
  if (!['government', 'college'].includes(body.payer)) throw new HttpError(400, 'Say who pays this share: the government (freeship, scholarship) or the college (concession).');
  const scheme = String(body.scheme || '').trim().slice(0, 80);
  try {
    const { rows: [r] } = await q(
      `insert into fee_category_rules (category, head, percent, payer, scheme) values ($1, $2, $3, $4, $5)
       on conflict (tenant_id, lower(category), lower(head)) do update set percent = excluded.percent, payer = excluded.payer, scheme = excluded.scheme
       returning id`, [category, head, round(percent), body.payer, scheme],
    );
    await audit(admin, 'fees.category_rule', 'fee_category_rule', r.id, { category, head, percent, payer: body.payer });
  } catch (err) { if (err.code === '23505') throw new HttpError(409, 'That rule already exists.'); throw err; }
  return listRules();
}

export async function removeRule(id, admin) {
  if (!isUuid(id)) throw new HttpError(404, 'Rule not found.');
  const { rowCount } = await q('delete from fee_category_rules where id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Rule not found.');
  await audit(admin, 'fees.category_rule_removed', 'fee_category_rule', id);
  return listRules();
}

/**
 * Applies the student's category rules to charges just made from a fee plan. Rules for the same head add up (to
 * 100% at most). The government's share is taken off the charge and recorded as expected from the government; the
 * college's share becomes a waived concession line, the same way a concession given at the desk looks.
 * Returns { government, college } in rupees.
 */
export async function applyCategoryRules(studentId, itemIds) {
  const { rows: [s] } = await q('select category from students where id = $1', [studentId]);
  if (!s?.category || !itemIds.length) return { government: 0, college: 0 };
  const rules = (await q('select head, percent::float8 as percent, payer, scheme from fee_category_rules where lower(category) = lower($1)', [s.category])).rows;
  if (!rules.length) return { government: 0, college: 0 };
  const { rows: items } = await q('select id, label, amount::float8 as amount, due_date from student_fee_items where id = any($1::uuid[]) and status = \'unpaid\'', [itemIds]);
  const out = { government: 0, college: 0 };
  for (const it of items) {
    const hits = rules.filter((r) => !r.head || it.label.toLowerCase().includes(r.head.toLowerCase()));
    if (!hits.length) continue;
    let left = it.amount;
    for (const payer of ['government', 'college']) {
      const pct = Math.min(100, hits.filter((r) => r.payer === payer).reduce((a, r) => a + r.percent, 0));
      if (!pct || left <= 0) continue;
      const share = Math.min(left, round((it.amount * pct) / 100));
      if (share <= 0) continue;
      const scheme = hits.find((r) => r.payer === payer)?.scheme || '';
      left = round(left - share);
      if (payer === 'government') {
        await q('insert into fee_government_shares (student_id, fee_item_id, label, amount, scheme) values ($1, $2, $3, $4, $5)',
          [studentId, it.id, it.label, share, scheme]);
      } else {
        await q(
          "insert into student_fee_items (student_id, label, amount, due_date, source, status, waived_reason) values ($1, $2, $3, $4, 'manual', 'waived', $5)",
          [studentId, `Concession: ${it.label}`.slice(0, 200), share, it.due_date, `${s.category} rule${scheme ? `: ${scheme}` : ''}`],
        );
      }
      out[payer] = round(out[payer] + share);
    }
    // What is left is the student's own share; nothing left means nothing for the student to pay on this head
    if (left <= 0) await q("update student_fee_items set status = 'waived', waived_reason = $2 where id = $1", [it.id, 'Fully covered by the category rules']);
    else if (left < it.amount) await q('update student_fee_items set amount = $2 where id = $1', [it.id, left]);
  }
  return out;
}

/** A subject group's extra fee (IT, bifocal), charged once with the student's plan, due with the plan's first charge. */
export async function chargeGroupFee(studentId, firstDue) {
  const { rows: [g] } = await q(
    `select g.name, g.extra_fee::float8 as fee from students s join subject_groups g on g.id = s.subject_group_id where s.id = $1`, [studentId],
  );
  if (!g || !(g.fee > 0)) return 0;
  const label = `Subject group fee: ${g.name}`.slice(0, 200);
  const { rowCount } = await q('select 1 from student_fee_items where student_id = $1 and label = $2', [studentId, label]);
  if (rowCount) return 0;
  await q("insert into student_fee_items (student_id, label, amount, due_date, source) values ($1, $2, $3, $4, 'manual')", [studentId, label, g.fee, firstDue]);
  return g.fee;
}

/* ------------------------------------------------------------------ the government's share */

export async function governmentShares({ status, courseId } = {}) {
  const params = []; const where = [];
  if (status) { params.push(status); where.push(`g.status = $${params.length}`); }
  if (isUuid(courseId)) { params.push(courseId); where.push(`s.course_id = $${params.length}`); }
  const { rows } = await q(
    `select g.id, g.label, g.amount::float8 as amount, g.scheme, g.status, g.received_at as "receivedAt", g.reference,
            s.id as "studentId", s.name as student, s.student_code as "studentCode", s.category, c.name as course
     from fee_government_shares g join students s on s.id = g.student_id left join courses c on c.id = s.course_id
     ${where.length ? `where ${where.join(' and ')}` : ''} order by g.status, c.name, s.name`, params,
  );
  // The totals ignore the status filter (only the class filter), so both cards always show the whole picture
  const t = await q(
    `select coalesce(sum(g.amount) filter (where g.status = 'expected'), 0)::float8 as expected,
            coalesce(sum(g.amount) filter (where g.status = 'received'), 0)::float8 as received
     from fee_government_shares g join students s on s.id = g.student_id
     ${isUuid(courseId) ? 'where s.course_id = $1' : ''}`, isUuid(courseId) ? [courseId] : [],
  );
  return { shares: rows, totals: { expected: round(t.rows[0].expected), received: round(t.rows[0].received) } };
}

/** The government's money arrived (for example a MahaDBT transfer): mark those shares received, with the bank reference. */
export async function markGovernmentReceived({ ids, reference } = {}, admin) {
  if (!Array.isArray(ids) || !ids.length || ids.some((x) => !isUuid(x))) throw new HttpError(400, 'Tick the students whose amount has been received.');
  const ref = String(reference || '').trim();
  if (ref.length < 3) throw new HttpError(400, 'Add the bank or transfer reference, so the accounts can match it.');
  const { rowCount } = await q("update fee_government_shares set status = 'received', received_at = now(), reference = $2 where id = any($1::uuid[]) and status = 'expected'", [ids, ref.slice(0, 120)]);
  await audit(admin, 'fees.government_received', 'fee_government_share', null, { count: rowCount, reference: ref });
  return { updated: rowCount };
}

/* ------------------------------------------------------------------ receipt numbers */

/** The next receipt number: one series per section and academic year when the class has a section, else the usual one. */
export async function nextReceiptNo(studentId, nextNumber) {
  const { rows: [c] } = await q('select c.section from students s join courses c on c.id = s.course_id where s.id = $1', [studentId]);
  const year = (await readSetup()).academicYear?.name;
  if (c?.section && year) {
    const letter = c.section === 'aided' ? 'A' : 'U';
    return nextNumber(`receipt-${c.section}-${year}`, { prefix: `${letter}/${year}/`, padding: 5 });
  }
  return nextNumber('receipt', { prefix: `RCPT${new Date().getFullYear()}-`, padding: 5 });
}

/* ------------------------------------------------------------------ cancelling a receipt */

const REFUND_METHODS = ['', 'cash', 'cheque', 'bank_transfer', 'upi'];

/**
 * Cancels a receipt taken by mistake (wrong student, wrong amount, a cheque that bounced). The receipt goes to the
 * cancelled-receipts register as it was, with the reason and any refund; the payment is removed, so it no longer counts
 * in any total, and the charges it paid are open again. Online payments are refunded through the gateway, not here.
 */
export async function cancelReceipt(paymentId, { reason, refundMethod = '', refundReference = '' } = {}, admin) {
  if (!isUuid(paymentId)) throw new HttpError(404, 'Receipt not found.');
  const why = String(reason || '').trim();
  if (why.length < 3) throw new HttpError(400, 'Say why the receipt is cancelled (for example: wrong student, cheque bounced).');
  if (!REFUND_METHODS.includes(refundMethod)) throw new HttpError(400, 'Choose how the money was returned, or leave it empty if nothing was returned.');
  if (refundMethod && String(refundReference).trim().length < 2 && refundMethod !== 'cash') throw new HttpError(400, 'Add the refund reference (cheque or UPI number).');
  const { rows: [p] } = await q('select * from payments where id = $1 for update', [paymentId]);
  if (!p) throw new HttpError(404, 'Receipt not found. It may already be cancelled.');
  if (p.method === 'online') throw new HttpError(409, 'An online payment is refunded through the payment gateway, not cancelled here.');
  const { rows: allocations } = await q(
    `select a.fee_item_id as "feeItemId", i.label, a.amount::float8 as amount
     from payment_allocations a join student_fee_items i on i.id = a.fee_item_id where a.payment_id = $1`, [paymentId],
  );
  await q(
    `insert into cancelled_receipts (id, student_id, receipt_no, amount, method, reference, paid_at, received_by, allocations,
                                     reason, refund_method, refund_reference, cancelled_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [p.id, p.student_id, p.receipt_no, p.amount, p.method, p.reference, p.paid_at, p.received_by, JSON.stringify(allocations),
      why.slice(0, 300), refundMethod, String(refundReference || '').trim().slice(0, 120), admin?.id ?? null],
  );
  await q('delete from payments where id = $1', [paymentId]); // its allocations go with it
  for (const a of allocations) {
    const { rows: [i] } = await q(
      `select i.amount::float8 as amount, i.status, coalesce((select sum(x.amount) from payment_allocations x where x.fee_item_id = i.id), 0)::float8 as paid
       from student_fee_items i where i.id = $1`, [a.feeItemId],
    );
    if (!i || i.status === 'waived') continue;
    await q('update student_fee_items set status = $2 where id = $1', [a.feeItemId, i.paid >= i.amount - 0.01 ? 'paid' : i.paid > 0 ? 'partial' : 'unpaid']);
  }
  await audit(admin, 'fees.receipt_cancelled', 'student', p.student_id, { receiptNo: p.receipt_no, amount: Number(p.amount), reason: why, refundMethod });
  return { receiptNo: p.receipt_no, amount: Number(p.amount), studentId: p.student_id };
}

export async function cancelledReceipts() {
  const { rows } = await q(
    `select r.id, r.receipt_no as "receiptNo", r.amount::float8 as amount, r.method, r.paid_at as "paidAt", r.reason,
            r.refund_method as "refundMethod", r.refund_reference as "refundReference", r.cancelled_at as "cancelledAt",
            s.name as student, s.student_code as "studentCode", coalesce(u.name, '-') as "cancelledBy", coalesce(t.name, 'Online') as "receivedBy"
     from cancelled_receipts r join students s on s.id = r.student_id
     left join users u on u.id = r.cancelled_by left join users t on t.id = r.received_by
     order by r.cancelled_at desc limit 200`,
  );
  return rows;
}

/* ------------------------------------------------------------------ no-dues */

/** What the no-dues certificate needs, or a clear refusal while anything is still owed. */
export async function noDues(studentId, studentFees) {
  const { rows: [s] } = await q(
    `select s.name, s.student_code as prn, s.roll_no as "rollNo", s.section as division, s.guardian, c.name as course, c.full_name as "courseFull"
     from students s left join courses c on c.id = s.course_id where s.id = $1`, [studentId],
  );
  if (!s) throw new HttpError(404, 'Student not found.');
  const { summary } = await studentFees(studentId);
  if (summary.outstanding > 0.009) {
    throw new HttpError(409, `₹${summary.outstanding.toLocaleString('en-IN')} is still to be paid, so a no-dues certificate cannot be issued yet.`);
  }
  const { rows: [g] } = await q("select coalesce(sum(amount), 0)::float8 as pending from fee_government_shares where student_id = $1 and status = 'expected'", [studentId]);
  return { ...s, total: summary.total, paid: summary.paid, governmentPending: g.pending };
}
