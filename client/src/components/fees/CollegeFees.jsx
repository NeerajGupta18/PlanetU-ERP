import { useState } from 'react';
import { Ban, Landmark, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, FormError, FormField, StatCard } from '../ui/Ui.jsx';
import { DataBoundary, EmptyState } from '../ui/Feedback.jsx';
import Modal from '../ui/Modal.jsx';
import { useDialogs } from '../ui/Dialogs.jsx';
import { fmtDate } from '../../utils/dates.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
// The categories used in Maharashtra admissions (the same list as the admission form)
export const CATEGORIES = ['Open', 'SC', 'ST', 'VJ/DT (NT-A)', 'NT-B', 'NT-C', 'NT-D', 'OBC', 'SBC', 'SEBC', 'EWS'];
const PAYER = { government: ['Government pays', 'purple'], college: ['College concession', 'green'] };

/* ------------------------------------------------------------------ category rules */

/**
 * "SC: Tuition 100%, the government pays (post-matric freeship)". Rules apply when a fee plan is charged to a student,
 * so the student is only ever asked for their own share. Changing a rule does not change charges already made.
 */
export function CategoryRules() {
  const { data, error, loading, reload } = useFetch('/admin/fees/category-rules');
  const { confirm, toast } = useDialogs();
  const [f, setF] = useState({ category: 'SC', head: 'Tuition', percent: 100, payer: 'government', scheme: 'Post-matric freeship (MahaDBT)' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setErr(null); setBusy(true);
    try { await api.post('/admin/fees/category-rules', { ...f, percent: Number(f.percent) }); toast.success('Rule saved.'); reload(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  const remove = async (r) => {
    if (!(await confirm(`Remove the ${r.category} rule for ${r.head || 'every fee head'}? Charges already made stay as they are.`, { title: 'Remove rule', confirmLabel: 'Remove', danger: true }))) return;
    try { await api.del(`/admin/fees/category-rules/${r.id}`); reload(); } catch (ex) { toast.error(ex); }
  };

  return (
    <div style={{ marginTop: 12 }}>
      <p className="muted" style={{ marginTop: 0 }}>
        A rule takes a share of a fee head off the student's bill for their category. If the <strong>government</strong> pays it (freeship or scholarship through MahaDBT),
        it is tracked under Government share until the money arrives. If the <strong>college</strong> lets it off, it shows as a concession. Rules apply when a fee plan is charged.
      </p>
      <Card title="Add a rule" icon={Plus}>
        <form onSubmit={save}>
          <FormError error={err} />
          <div className="fields fields--3">
            <FormField label="Category" required>
              <select className="input" value={f.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
            </FormField>
            <FormField label="Fee head" hint="Part of the head's name, for example Tuition. Leave empty for every head.">
              <input className="input" value={f.head} maxLength={60} onChange={set('head')} />
            </FormField>
            <FormField label="Share (%)" required>
              <input className="input" type="number" min={1} max={100} inputMode="numeric" value={f.percent} onChange={set('percent')} />
            </FormField>
            <FormField label="Who pays this share" required>
              <select className="input" value={f.payer} onChange={set('payer')}>
                <option value="government">The government (freeship, scholarship)</option>
                <option value="college">The college lets it off (concession)</option>
              </select>
            </FormField>
            <FormField label="Scheme or reason" hint="Printed on the student's fee page.">
              <input className="input" value={f.scheme} maxLength={80} onChange={set('scheme')} />
            </FormField>
          </div>
          <div className="form-actions"><button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Saving...' : 'Save rule'}</button></div>
        </form>
      </Card>
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (data.rules.length === 0 ? <EmptyState title="No rules yet" hint="Without rules every student pays the full plan." /> : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="table table--stack">
              <thead><tr><th>Category</th><th>Fee head</th><th>Share</th><th>Who pays</th><th>Scheme</th><th /></tr></thead>
              <tbody>{data.rules.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.category}</strong></td><td>{r.head || 'Every head'}</td><td>{r.percent}%</td>
                  <td><Badge tone={PAYER[r.payer][1]}>{PAYER[r.payer][0]}</Badge></td><td className="muted">{r.scheme || '-'}</td>
                  <td><button type="button" className="btn btn--outline btn--sm" aria-label={`Remove the ${r.category} rule`} onClick={() => remove(r)}><Trash2 size={13} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ))}
      </DataBoundary>
    </div>
  );
}

/* ------------------------------------------------------------------ the government's share */

/** What the government owes the college for its students (freeship, scholarship), ticked off when the transfer arrives. */
export function GovernmentShares() {
  const [status, setStatus] = useState('expected');
  const { data, error, loading, reload } = useFetch(`/admin/fees/government${status ? `?status=${status}` : ''}`);
  const { prompt, toast } = useDialogs();
  const [picked, setPicked] = useState(() => new Set());
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = data?.shares || [];

  const received = async () => {
    const reference = await prompt(`Mark ${picked.size} as received. Bank or transfer reference (for example the MahaDBT UTR):`, { required: true, multiline: false, title: 'Government payment received', confirmLabel: 'Mark received' });
    if (!reference) return;
    try {
      const r = await api.post('/admin/fees/government/received', { ids: [...picked], reference });
      toast.success(`${r.updated} marked received.`); setPicked(new Set()); reload();
    } catch (ex) { toast.error(ex); }
  };

  return (
    <div style={{ marginTop: 12 }}>
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (
          <>
            <div className="stats stats--3">
              <StatCard value={inr(data.totals.expected)} label="Expected from the government" icon={Landmark} status={data.totals.expected ? 'warn' : 'neutral'} />
              <StatCard value={inr(data.totals.received)} label="Received" icon={Landmark} status="good" />
              <StatCard value={rows.length} label={status === 'expected' ? 'Students waiting' : 'Lines shown'} icon={Landmark} />
            </div>
            <div className="toolbar" style={{ marginTop: 12 }}>
              <div className="toolbar__filters">
                <select aria-label="Show" value={status} onChange={(e) => { setStatus(e.target.value); setPicked(new Set()); }}>
                  <option value="expected">Still expected</option><option value="received">Received</option><option value="">All</option>
                </select>
              </div>
              {status === 'expected' && <button type="button" className="btn btn--primary btn--sm" disabled={!picked.size} onClick={received}>Mark {picked.size || ''} received</button>}
            </div>
            {rows.length === 0 ? <EmptyState title="Nothing here" hint="Shares appear when a category rule says the government pays part of a fee." /> : (
              <div className="table-wrap">
                <table className="table table--stack">
                  <thead><tr>{status === 'expected' && <th />}<th>Student</th><th>Class</th><th>Fee head</th><th>Scheme</th><th>Amount</th><th>Status</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.id}>
                      {status === 'expected' && <td><input type="checkbox" aria-label={`Pick ${r.student}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>}
                      <td><strong>{r.student}</strong> <span className="muted">({r.studentCode}, {r.category})</span></td>
                      <td>{r.course}</td><td>{r.label}</td><td className="muted">{r.scheme || '-'}</td><td>{inr(r.amount)}</td>
                      <td>{r.status === 'received' ? <Badge tone="green">Received {r.receivedAt ? fmtDate(String(r.receivedAt).slice(0, 10)) : ''}</Badge> : <Badge tone="amber">Expected</Badge>}{r.reference && <div className="muted" style={{ fontSize: 12 }}>{r.reference}</div>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </>
        )}
      </DataBoundary>
    </div>
  );
}

/* ------------------------------------------------------------------ cancelling a receipt */

const REFUND = [['', 'Nothing was returned'], ['cash', 'Cash returned'], ['cheque', 'Cheque returned'], ['bank_transfer', 'Bank transfer'], ['upi', 'UPI']];

/** Admin only. The receipt moves to the cancelled register with the reason and any refund; its charges open again. */
export function CancelReceiptModal({ payment, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('');
  const [refundReference, setRefundReference] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null); setBusy(true);
    try { await api.post(`/admin/fees/payments/${payment.id}/cancel`, { reason, refundMethod, refundReference }); onDone(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  return (
    <Modal open title={`Cancel receipt ${payment.receiptNo}`} onClose={onClose} width={560}>
      <form onSubmit={submit}>
        <FormError error={err} />
        <p style={{ marginTop: 0 }}>{payment.studentName}, {inr(payment.amount)} by {payment.method.replace('_', ' ')}. The money stops counting in every total and the charges it paid are open again. The receipt stays in the cancelled register.</p>
        <FormField label="Why is it cancelled?" required>
          <input className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Wrong student, wrong amount, cheque bounced..." />
        </FormField>
        <div className="fields">
          <FormField label="Money returned">
            <select className="input" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>{REFUND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </FormField>
          {refundMethod && refundMethod !== 'cash' && (
            <FormField label="Refund reference" required><input className="input" value={refundReference} maxLength={120} onChange={(e) => setRefundReference(e.target.value)} /></FormField>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>Keep it</button>
          <button type="submit" className="btn btn--danger" disabled={busy || reason.trim().length < 3}><Ban size={15} /> {busy ? 'Cancelling...' : 'Cancel receipt'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CancelledReceipts() {
  const { data } = useFetch('/admin/fees/cancelled');
  if (!data?.receipts?.length) return null;
  return (
    <Card title={`Cancelled receipts (${data.receipts.length})`} icon={Ban}>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead><tr><th>Receipt</th><th>Student</th><th>Amount</th><th>Reason</th><th>Refund</th><th>Cancelled</th></tr></thead>
          <tbody>{data.receipts.map((r) => (
            <tr key={r.id}>
              <td><s>{r.receiptNo}</s></td><td>{r.student} <span className="muted">({r.studentCode})</span></td><td>{inr(r.amount)}</td>
              <td>{r.reason}</td><td className="muted">{r.refundMethod ? `${r.refundMethod.replace('_', ' ')}${r.refundReference ? `, ${r.refundReference}` : ''}` : 'None'}</td>
              <td className="muted">{fmtDate(String(r.cancelledAt).slice(0, 10))} by {r.cancelledBy}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}
