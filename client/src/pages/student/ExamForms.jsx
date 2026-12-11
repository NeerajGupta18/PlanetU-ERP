import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, FileText } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, FormError, PageHeader } from '../../components/ui/Ui.jsx';
import { DataBoundary, EmptyState } from '../../components/ui/Feedback.jsx';
import { useDialogs } from '../../components/ui/Dialogs.jsx';
import { fmtDate } from '../../utils/dates.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const STATUS = { submitted: ['Submitted, waiting for approval', 'amber'], approved: ['Approved', 'green'], rejected: ['Rejected', 'red'] };

/** The student's exam forms: fill the open one, see if the fee is paid, download the hall ticket once approved. */
export default function StudentExamForms() {
  const { data, error, loading, reload } = useFetch('/student/exam-forms');
  const list = data?.windows || [];
  return (
    <>
      <PageHeader icon={ClipboardList} title="Exam form" subtitle="Fill your exam form, pay the exam fee and download your hall ticket" />
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (list.length === 0
          ? <Card><EmptyState title="No exam form is open" hint="When the college opens exam forms for your class, they show here." /></Card>
          : list.map((w) => <Round key={w.id} w={w} onDone={reload} />))}
      </DataBoundary>
    </>
  );
}

function Round({ w, onDone }) {
  const { toast } = useDialogs();
  const [subjects, setSubjects] = useState(w.defaults || w.subjects);
  const [kind, setKind] = useState('regular');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const f = w.form;
  const fee = w.fee + (w.state.late ? w.lateFee : 0);
  const toggle = (s) => setSubjects((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  const submit = async () => {
    setErr(null); setBusy(true);
    try { await api.post(`/student/exam-forms/${w.id}`, { subjects, kind }); toast.success('Exam form submitted.'); onDone(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };

  return (
    <Card title={w.name} icon={ClipboardList} action={!f && <Badge tone={w.state.late ? 'amber' : 'green'}>{w.state.label}</Badge>}>
      <p className="muted" style={{ marginTop: 0 }}>
        {w.modeLabel} · Last date {fmtDate(w.closesOn)}{w.lateUntil ? ` (with late fee until ${fmtDate(w.lateUntil)})` : ''}
      </p>

      {f ? (
        <>
          <p><Badge tone={STATUS[f.status][1]}>{STATUS[f.status][0]}</Badge>{f.seatNo && <> Seat number <strong>{f.seatNo}</strong></>}</p>
          {f.status === 'rejected' && f.reason && <p className="wizard-note wizard-note--warn">{f.reason}</p>}
          {f.subjects.length > 0 && <p className="muted">Subjects: {f.subjects.join(', ')}</p>}
          {f.feeItemId && (f.feePaidUp
            ? <p className="wizard-note wizard-note--ok">Exam fee {inr(f.feeAmount)} paid.</p>
            : <p className="wizard-note wizard-note--warn">Exam fee {inr(f.feeAmount - f.feePaid)} is due. <Link to="/student/fees">Pay it on the Fees page</Link> or at the fee counter. The form is approved after the fee is paid.</p>)}
          {w.hallTicket && (
            <a className="btn btn--primary" href={`/api/student/exam-forms/${w.id}/hall-ticket.pdf`} target="_blank" rel="noreferrer"><FileText size={16} /> Download hall ticket</a>
          )}
          {f.status === 'approved' && !w.hallTicket && <p className="muted">The {w.mode === 'board' ? 'HSC Board' : 'university'} gives the hall ticket. The college will tell you when it is ready.</p>}
        </>
      ) : !w.eligible ? (
        <div className="wizard-note wizard-note--warn">
          <strong>You cannot fill this form yet.</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{w.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <p style={{ marginBottom: 0 }}>Please speak to the exam cell if this is wrong.</p>
        </div>
      ) : (
        <>
          <FormError error={err} />
          {w.subjects.length > 0 && (
            <fieldset className="choices" style={{ border: 0, padding: 0 }}>
              <legend>Your subjects</legend>
              <div className="exf-subjects">
                {w.subjects.map((s) => (
                  <label key={s} className={subjects.includes(s) ? 'is-on' : ''}>
                    <input type="checkbox" checked={subjects.includes(s)} onChange={() => toggle(s)} /> {s}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="check-row" style={{ margin: '4px 0 12px' }}>
            <input type="checkbox" checked={kind === 'repeater'} onChange={(e) => setKind(e.target.checked ? 'repeater' : 'regular')} /> I am a repeater (ATKT or backlog)
          </label>
          {fee > 0 && <p className="muted">Exam fee {inr(fee)}{w.state.late ? ' (includes the late fee)' : ''}. It is added to your fees when you submit.</p>}
          <button type="button" className="btn btn--primary" disabled={busy || (w.subjects.length > 0 && !subjects.length)} onClick={submit}>{busy ? 'Submitting...' : 'Submit exam form'}</button>
        </>
      )}
      {w.instructions && w.hallTicket && <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>{w.instructions}</p>}
    </Card>
  );
}
