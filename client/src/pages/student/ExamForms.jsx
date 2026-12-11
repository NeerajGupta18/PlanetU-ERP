import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, FileText } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, FormError, PageHeader } from '../../components/ui/Ui.jsx';
import { DataBoundary, EmptyState } from '../../components/ui/Feedback.jsx';
import { useDialogs } from '../../components/ui/Dialogs.jsx';
import { fmtDate } from '../../utils/dates.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../i18n/lang.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const STATUS = { submitted: ['Submitted, waiting for approval', 'amber'], approved: ['Approved', 'green'], rejected: ['Rejected', 'red'] };
const useL = () => { const { user } = useAuth(); return useLang(user?.role).L; };

/** The student's exam forms: fill the open one, see if the fee is paid, download the hall ticket once approved. */
export default function StudentExamForms() {
  const { data, error, loading, reload } = useFetch('/student/exam-forms');
  const L = useL();
  const list = data?.windows || [];
  return (
    <>
      <PageHeader icon={ClipboardList} title={L('Exam form')} subtitle={L('Fill your exam form, pay the exam fee and download your hall ticket')} />
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (list.length === 0
          ? <Card><EmptyState title={L('No exam form is open')} hint={L('When the college opens exam forms for your class, they show here.')} /></Card>
          : list.map((w) => <Round key={w.id} w={w} onDone={reload} />))}
      </DataBoundary>
    </>
  );
}

function Round({ w, onDone }) {
  const { toast } = useDialogs();
  const L = useL();
  const [subjects, setSubjects] = useState(w.defaults || w.subjects);
  const [kind, setKind] = useState('regular');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const f = w.form;
  const fee = w.fee + (w.state.late ? w.lateFee : 0);
  const toggle = (s) => setSubjects((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  const submit = async () => {
    setErr(null); setBusy(true);
    try { await api.post(`/student/exam-forms/${w.id}`, { subjects, kind }); toast.success(L('Exam form submitted.')); onDone(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };

  return (
    <Card title={w.name} icon={ClipboardList} action={!f && <Badge tone={w.state.late ? 'amber' : 'green'}>{L(w.state.label)}</Badge>}>
      <p className="muted" style={{ marginTop: 0 }}>
        {w.modeLabel} · {L('Last date {d}', { d: fmtDate(w.closesOn) })}{w.lateUntil ? L(' (with late fee until {d})', { d: fmtDate(w.lateUntil) }) : ''}
      </p>

      {f ? (
        <>
          <p><Badge tone={STATUS[f.status][1]}>{L(STATUS[f.status][0])}</Badge>{f.seatNo && <> {L('Seat number')} <strong>{f.seatNo}</strong></>}</p>
          {f.status === 'rejected' && f.reason && <p className="wizard-note wizard-note--warn">{f.reason}</p>}
          {f.subjects.length > 0 && <p className="muted">{L('Subjects: {s}', { s: f.subjects.join(', ') })}</p>}
          {f.feeItemId && (f.feePaidUp
            ? <p className="wizard-note wizard-note--ok">{L('Exam fee {n} paid.', { n: inr(f.feeAmount) })}</p>
            : <p className="wizard-note wizard-note--warn">{L('Exam fee {n} is due.', { n: inr(f.feeAmount - f.feePaid) })} <Link to="/student/fees">{L('Pay it on the Fees page')}</Link>{L(' or at the fee counter. The form is approved after the fee is paid.')}</p>)}
          {w.hallTicket && (
            <a className="btn btn--primary" href={`/api/student/exam-forms/${w.id}/hall-ticket.pdf`} target="_blank" rel="noreferrer"><FileText size={16} /> {L('Download hall ticket')}</a>
          )}
          {f.status === 'approved' && !w.hallTicket && <p className="muted">{L('The {who} gives the hall ticket. The college will tell you when it is ready.', { who: w.mode === 'board' ? 'HSC Board' : 'university' })}</p>}
        </>
      ) : !w.eligible ? (
        <div className="wizard-note wizard-note--warn">
          <strong>{L('You cannot fill this form yet.')}</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{w.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <p style={{ marginBottom: 0 }}>{L('Please speak to the exam cell if this is wrong.')}</p>
        </div>
      ) : (
        <>
          <FormError error={err} />
          {w.subjects.length > 0 && (
            <fieldset className="choices" style={{ border: 0, padding: 0 }}>
              <legend>{L('Your subjects')}</legend>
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
            <input type="checkbox" checked={kind === 'repeater'} onChange={(e) => setKind(e.target.checked ? 'repeater' : 'regular')} /> {L('I am a repeater (ATKT or backlog)')}
          </label>
          {fee > 0 && <p className="muted">{L(w.state.late ? 'Exam fee {n} (includes the late fee). It is added to your fees when you submit.' : 'Exam fee {n}. It is added to your fees when you submit.', { n: inr(fee) })}</p>}
          <button type="button" className="btn btn--primary" disabled={busy || (w.subjects.length > 0 && !subjects.length)} onClick={submit}>{busy ? L('Submitting...') : L('Submit exam form')}</button>
        </>
      )}
      {w.instructions && w.hallTicket && <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>{w.instructions}</p>}
    </Card>
  );
}
