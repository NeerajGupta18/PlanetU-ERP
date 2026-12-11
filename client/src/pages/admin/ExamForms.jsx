import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CalendarClock, Check, ClipboardList, Download, FileText, Plus, UserPlus, X } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, FormError, FormField, PageHeader, StatCard, Tabs } from '../../components/ui/Ui.jsx';
import { DataBoundary, EmptyState } from '../../components/ui/Feedback.jsx';
import Modal from '../../components/ui/Modal.jsx';
import StepBar from '../../components/ui/StepBar.jsx';
import { useDialogs } from '../../components/ui/Dialogs.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { Choices } from '../../components/setup/CollegeSteps.jsx';
import { fmtDate } from '../../utils/dates.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const MODES = [
  { key: 'board', label: 'HSC Board', hint: '11th and 12th. You collect forms and fees; the board gives hall tickets.' },
  { key: 'university', label: 'Affiliated university', hint: 'For example SPPU. You collect forms and fees and upload the list.' },
  { key: 'autonomous', label: 'The college', hint: 'Autonomous college or internal exam. Seat numbers and hall tickets from here.' },
];
const MODE_SHORT = { board: 'HSC Board', university: 'University', autonomous: 'College' };
const STATE_TONE = { Open: 'green', 'Open with late fee': 'amber', Closed: 'gray', 'Last date passed': 'gray' };
const iso = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ the list of rounds */

export default function ExamForms() {
  const navigate = useNavigate();
  const { data, error, loading, reload } = useFetch('/admin/exam-forms');
  const [creating, setCreating] = useState(false);
  const windows = data?.windows || [];
  const waiting = windows.reduce((a, w) => a + (w.state.open || w.status === 'open' ? w.waiting : 0), 0);
  return (
    <>
      <PageHeader
        icon={ClipboardList} title="Exam forms" subtitle="Collect exam forms and exam fees, check who is eligible, approve, then print hall tickets or send the list to the board"
        next={waiting ? `${waiting} form${waiting === 1 ? '' : 's'} waiting for approval` : undefined}
        primary={{ label: 'Open exam forms', icon: Plus, onClick: () => setCreating(true) }}
      />
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (windows.length === 0 ? (
          <Card><EmptyState title="No exam forms yet" hint="Open exam forms for a class. Students fill them on their phone, or you fill them for the whole class in one click." action={<button type="button" className="btn btn--primary" onClick={() => setCreating(true)}><Plus size={15} /> Open exam forms</button>} /></Card>
        ) : (
          <div className="exf-list">
            {windows.map((w) => (
              <Link key={w.id} to={`/admin/exam-forms/${w.id}`} className="exf-card">
                <div className="exf-card__top">
                  <strong>{w.name}</strong>
                  <Badge tone={STATE_TONE[w.state.label] || 'blue'}>{w.state.label}</Badge>
                </div>
                <p className="muted">{MODE_SHORT[w.mode]} · {w.courses.join(', ')} · last date {fmtDate(w.closesOn)}</p>
                <div className="exf-card__nums">
                  <span><b>{w.forms}</b> filled</span><span><b>{w.waiting}</b> waiting</span><span><b>{w.unpaid}</b> fee unpaid</span><span><b>{w.approved}</b> approved</span>
                </div>
              </Link>
            ))}
          </div>
        ))}
      </DataBoundary>
      {creating && <CreateRound onClose={() => setCreating(false)} onDone={(id) => navigate(`/admin/exam-forms/${id}`)} />}
    </>
  );
}

/* ------------------------------------------------------------------ opening a round: three steps */

const CREATE_STEPS = [{ key: 'exam', label: 'Which exam' }, { key: 'dates', label: 'Dates and fee' }, { key: 'rules', label: 'Who can fill it' }];

function CreateRound({ onClose, onDone }) {
  const courses = useFetch('/admin/courses');
  const exams = useFetch('/admin/exams');
  const [step, setStep] = useState('exam');
  const [f, setF] = useState({
    name: '', mode: '', courseIds: [], examId: '', opensOn: iso(), closesOn: iso(14), lateUntil: '', fee: '', lateFee: '',
    minAttendance: '75', requireNoDues: false, seatPrefix: '', instructions: 'Bring this hall ticket and your college ID card to every paper. Reach 30 minutes early.',
  });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const classList = (courses.data?.courses || []).filter((c) => c.code !== 'SAMPLE');
  const examList = (exams.data?.exams || []).filter((e) => !f.courseIds.length || f.courseIds.includes(e.courseId));

  const pickClasses = async (ids) => {
    setF((x) => ({ ...x, courseIds: ids }));
    if (ids.length && !f.mode) {
      try { const r = await api.get(`/admin/exam-forms/suggest-mode?courseIds=${ids.join(',')}`); setF((x) => (x.mode ? x : { ...x, mode: r.mode })); } catch { /* the person picks it */ }
    }
  };
  const go = (to) => {
    setErr(null);
    if (step === 'exam' && to !== 'exam') {
      if (f.name.trim().length < 2) return setErr(new Error('Give the exam a name, for example "HSC February 2027".'));
      if (!f.courseIds.length) return setErr(new Error('Choose at least one class.'));
      if (!f.mode) return setErr(new Error('Choose who runs the exam.'));
    }
    if (step === 'dates' && to === 'rules' && (!f.opensOn || !f.closesOn)) return setErr(new Error('Give the opening and last dates.'));
    return setStep(to);
  };
  const submit = async () => {
    setErr(null); setBusy(true);
    try {
      const r = await api.post('/admin/exam-forms', { ...f, examId: f.examId || null, lateUntil: f.lateUntil || null, minAttendance: f.minAttendance === '' ? null : Number(f.minAttendance) });
      onDone(r.window.id);
    } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };

  return (
    <Modal open title="Open exam forms" onClose={onClose} width={720}>
      <StepBar steps={CREATE_STEPS} current={step} reached="rules" onGo={go} label="Open exam forms steps" />
      <FormError error={err} />
      {step === 'exam' && (
        <>
          <FormField label="Name of the exam" required hint="Students see this name.">
            <input className="input" value={f.name} maxLength={120} onChange={set('name')} placeholder="HSC February 2027" />
          </FormField>
          <DataBoundary loading={courses.loading && !courses.data} error={courses.error} data={courses.data}>
            <Choices legend="Classes" name="classes" value={f.courseIds} onChange={pickClasses} options={classList.map((c) => ({ key: c.id, label: c.name }))} />
          </DataBoundary>
          <fieldset className="choices">
            <legend>Who runs the exam</legend>
            <div className="choices__grid">
              {MODES.map((m) => (
                <label key={m.key} className={`choice ${f.mode === m.key ? 'is-on' : ''}`}>
                  <input type="radio" name="mode" checked={f.mode === m.key} onChange={() => setF((x) => ({ ...x, mode: m.key }))} />
                  <span><strong>{m.label}</strong><small>{m.hint}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
          {f.mode === 'autonomous' && (
            <FormField label="Exam whose papers go on the hall ticket" hint="An exam from Exams and Results. Its papers and dates print on the hall ticket.">
              <select className="input" value={f.examId} onChange={set('examId')}>
                <option value="">None (use each student's subjects)</option>
                {examList.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.course})</option>)}
              </select>
            </FormField>
          )}
        </>
      )}
      {step === 'dates' && (
        <div className="fields">
          <FormField label="Forms open on" required><input className="input" type="date" value={f.opensOn} onChange={set('opensOn')} /></FormField>
          <FormField label="Last date" required><input className="input" type="date" value={f.closesOn} onChange={set('closesOn')} /></FormField>
          <FormField label="Exam fee (₹)" hint="Goes into each student's fees. Leave empty if there is none.">
            <input className="input" type="number" min={0} inputMode="numeric" value={f.fee} onChange={set('fee')} placeholder="0" />
          </FormField>
          <FormField label="Late until (optional)" hint="Forms after the last date and up to this date pay the late fee.">
            <input className="input" type="date" value={f.lateUntil} min={f.closesOn} onChange={set('lateUntil')} />
          </FormField>
          {f.lateUntil && <FormField label="Late fee (₹)"><input className="input" type="number" min={0} inputMode="numeric" value={f.lateFee} onChange={set('lateFee')} /></FormField>}
        </div>
      )}
      {step === 'rules' && (
        <>
          <div className="fields">
            <FormField label="Minimum attendance (%)" hint="Leave empty for no attendance rule. Checked from the attendance records.">
              <input className="input" type="number" min={0} max={100} inputMode="numeric" value={f.minAttendance} onChange={set('minAttendance')} />
            </FormField>
            {f.mode === 'autonomous' && (
              <FormField label="Seat number starts with" hint="For example PR gives PR0001, PR0002.">
                <input className="input" value={f.seatPrefix} maxLength={12} onChange={set('seatPrefix')} />
              </FormField>
            )}
          </div>
          <label className="check-row" style={{ margin: "10px 0" }}><input type="checkbox" checked={f.requireNoDues} onChange={set('requireNoDues')} /> Other fees must be paid before the form can be filled</label>
          {f.mode === 'autonomous' && (
            <FormField label="Instructions printed on the hall ticket">
              <textarea className="input" rows={2} maxLength={1000} value={f.instructions} onChange={set('instructions')} />
            </FormField>
          )}
        </>
      )}
      <div className="form-actions">
        {step !== 'exam' && <button type="button" className="btn btn--outline" onClick={() => go(step === 'rules' ? 'dates' : 'exam')}>Back</button>}
        {step !== 'rules'
          ? <button type="button" className="btn btn--primary" onClick={() => go(step === 'exam' ? 'dates' : 'rules')}>Next</button>
          : <button type="button" className="btn btn--primary" disabled={busy} onClick={submit}>{busy ? 'Opening...' : 'Open exam forms'}</button>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ one round */

const JOB_STEPS = [{ key: 'fill', label: 'Forms filled' }, { key: 'fee', label: 'Exam fee paid' }, { key: 'approve', label: 'Approved' }, { key: 'finish', label: 'Hall tickets or list' }];
const STATUS_TONE = { submitted: 'amber', approved: 'green', rejected: 'red' };
const STATUS_LABEL = { submitted: 'Waiting', approved: 'Approved', rejected: 'Rejected' };

export function ExamFormRound() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { office } = useAuth();
  const { confirm, prompt, toast } = useDialogs();
  const [tab, setTab] = useState('submitted');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [filling, setFilling] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = useFetch(`/admin/exam-forms/${id}/forms`);
  const list = useFetch(`/admin/exam-forms/${id}/forms?status=${tab === 'all' ? '' : tab}${search ? `&search=${encodeURIComponent(search)}` : ''}`);
  const w = all.data?.window;
  const forms = all.data?.forms || [];
  const counts = useMemo(() => ({
    filled: forms.length,
    waiting: forms.filter((f) => f.status === 'submitted').length,
    ready: forms.filter((f) => f.status === 'submitted' && f.feePaidUp).length,
    unpaid: forms.filter((f) => f.status === 'submitted' && !f.feePaidUp).length,
    approved: forms.filter((f) => f.status === 'approved').length,
  }), [forms]);
  const reload = () => { all.reload(); list.reload(); setPicked(new Set()); };
  const toggle = (fid) => setPicked((p) => { const n = new Set(p); if (n.has(fid)) n.delete(fid); else n.add(fid); return n; });

  const run = async (fn, ok) => {
    setBusy(true);
    try { const r = await fn(); toast.success(ok(r)); reload(); } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  const skippedNote = (r) => (r.skipped?.length ? ` ${r.skipped.length} skipped: ${r.skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`).join('; ')}${r.skipped.length > 3 ? '...' : ''}` : '');
  const fillAll = async () => {
    if (!(await confirm(`Fill the exam form for every student of ${w.courses.join(', ')} who has not filled it? Students who are not eligible are listed, not filled. Each gets the exam fee in their fees.`, { title: 'Fill for the whole class', confirmLabel: 'Fill forms' }))) return;
    run(() => api.post(`/admin/exam-forms/${id}/fill-all`), (r) => `${r.created} form${r.created === 1 ? '' : 's'} filled.${skippedNote(r)}`);
  };
  const approveReady = () => run(() => api.post(`/admin/exam-forms/${id}/decide`, { action: 'approve', allReady: true }), (r) => `${r.done} approved.${skippedNote(r)}`);
  const approvePicked = () => run(() => api.post(`/admin/exam-forms/${id}/decide`, { action: 'approve', ids: [...picked] }), (r) => `${r.done} approved.${skippedNote(r)}`);
  const rejectPicked = async () => {
    const reason = await prompt(`Reject ${picked.size} form${picked.size === 1 ? '' : 's'}. Why? The student sees this.`, { required: true, title: 'Reject forms', confirmLabel: 'Reject' });
    if (!reason) return;
    run(() => api.post(`/admin/exam-forms/${id}/decide`, { action: 'reject', ids: [...picked], reason }), (r) => `${r.done} rejected.${skippedNote(r)}`);
  };
  const toggleOpen = () => run(() => api.put(`/admin/exam-forms/${id}`, { status: w.status === 'open' ? 'closed' : 'open' }), () => (w.status === 'open' ? 'Closed. Students can no longer fill it.' : 'Open again.'));

  // The one next step for the job
  let current = 'fill'; let next;
  if (w) {
    if (counts.ready) { current = 'approve'; next = { hint: `${counts.ready} form${counts.ready === 1 ? ' is' : 's are'} paid and ready`, label: `Approve ${counts.ready}`, onClick: approveReady }; } else if (counts.unpaid) { current = 'fee'; next = { hint: `${counts.unpaid} student${counts.unpaid === 1 ? '' : 's'} still to pay the exam fee`, label: 'Open the fee counter', to: '/admin/fees?tab=collect' }; } else if (counts.approved) {
      current = 'finish';
      next = w.mode === 'autonomous'
        ? { hint: `${counts.approved} hall ticket${counts.approved === 1 ? '' : 's'} ready`, label: 'Print hall tickets', onClick: () => window.open(`/api/admin/exam-forms/${id}/hall-tickets.pdf`, '_blank', 'noopener') }
        : { hint: `${counts.approved} approved; upload the list on the ${w.mode === 'board' ? 'board' : 'university'} portal`, label: 'Download the list', onClick: () => window.open(`/api/admin/exam-forms/${id}/export.csv`, '_blank', 'noopener') };
    } else if (w.status === 'open') next = { hint: all.data.notFilled ? `${all.data.notFilled} student${all.data.notFilled === 1 ? ' has' : 's have'} not filled it` : 'Waiting for students', label: 'Fill for the whole class', onClick: fillAll };
  }

  return (
    <DataBoundary loading={all.loading && !all.data} error={all.error} data={all.data} reload={all.reload}>
      {w && (
        <>
          <PageHeader
            icon={ClipboardList} title={w.name} back={{ to: '/admin/exam-forms', label: 'Exam forms' }}
            subtitle={`${MODE_SHORT[w.mode]} exam · ${w.courses.join(', ')} · ${w.state.label}`}
            actions={(
              <>
                <button type="button" className="btn btn--outline" onClick={() => setFilling(true)} disabled={w.status !== 'open'}><UserPlus size={15} /> Fill for a student</button>
                <button type="button" className="btn btn--outline" onClick={toggleOpen} disabled={busy}>{w.status === 'open' ? 'Close forms' : 'Open again'}</button>
              </>
            )}
            steps={{ steps: JOB_STEPS, current, waitingOn: current === 'fee' ? 'Students and the fee counter' : 'Exam cell', next, label: 'Exam form steps' }}
          />
          <div className="stats stats--4">
            <StatCard value={`${counts.filled}`} label="Forms filled" sub={all.data.notFilled ? `${all.data.notFilled} not filled yet` : 'Whole class filled'} icon={ClipboardList} />
            <StatCard value={counts.unpaid} label="Exam fee unpaid" icon={FileText} status={counts.unpaid ? 'warn' : 'neutral'} />
            <StatCard value={counts.ready} label="Ready to approve" icon={Check} status={counts.ready ? 'good' : 'neutral'} />
            <StatCard value={counts.approved} label="Approved" icon={Check} status="good" />
          </div>
          <p className="muted exf-rules">
            Fee {inr(w.fee)}{w.lateUntil ? `, late fee ${inr(w.lateFee)} until ${fmtDate(w.lateUntil)}` : ''} · Last date {fmtDate(w.closesOn)}
            {w.minAttendance != null ? ` · Needs ${w.minAttendance}% attendance` : ''}{w.requireNoDues ? ' · Other fees must be paid' : ''}
          </p>
          <Card>
            <Tabs tabs={[{ id: 'submitted', label: `Waiting (${counts.waiting})` }, { id: 'approved', label: `Approved (${counts.approved})` }, { id: 'rejected', label: 'Rejected' }, { id: 'all', label: 'All' }]} active={tab} onChange={(t) => { setTab(t); setPicked(new Set()); }} />
            <div className="toolbar" style={{ marginTop: 12 }}>
              <input className="input exf-search" type="search" placeholder="Search by name, PRN or seat number" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search forms" />
              <div className="row-actions">
                {tab === 'submitted' && <button type="button" className="btn btn--outline btn--sm" disabled={!picked.size || busy} onClick={approvePicked}><Check size={14} /> Approve {picked.size || ''}</button>}
                {tab === 'submitted' && <button type="button" className="btn btn--outline btn--sm" disabled={!picked.size || busy} onClick={rejectPicked}><X size={14} /> Reject {picked.size || ''}</button>}
                {w.mode === 'autonomous'
                  ? <a className="btn btn--outline btn--sm" href={`/api/admin/exam-forms/${id}/hall-tickets.pdf`} target="_blank" rel="noreferrer"><FileText size={14} /> Hall tickets</a>
                  : <a className="btn btn--outline btn--sm" href={`/api/admin/exam-forms/${id}/export.csv`}><Download size={14} /> List for the {w.mode === 'board' ? 'board' : 'university'}</a>}
              </div>
            </div>
            <DataBoundary loading={list.loading && !list.data} error={list.error} data={list.data} reload={list.reload}>
              {list.data && (list.data.forms.length === 0 ? <EmptyState compact title="No forms here" hint={tab === 'submitted' ? 'Forms appear here as students fill them.' : undefined} /> : (
                <div className="table-wrap">
                  <table className="table table--stack">
                    <thead><tr>{tab === 'submitted' && <th />}<th>Student</th><th>Class</th><th>Subjects</th><th>Exam fee</th><th>Status</th>{w.mode === 'autonomous' && <th>Seat</th>}<th /></tr></thead>
                    <tbody>{list.data.forms.map((f) => (
                      <tr key={f.id}>
                        {tab === 'submitted' && <td><input type="checkbox" aria-label={`Pick ${f.student}`} checked={picked.has(f.id)} onChange={() => toggle(f.id)} /></td>}
                        <td><strong>{f.student}</strong> <span className="muted">({f.studentCode}{f.kind === 'repeater' ? ', repeater' : ''})</span>{f.reason && <div className="muted exf-reason">{f.reason}</div>}</td>
                        <td>{f.course}</td>
                        <td className="muted">{f.subjects.length ? f.subjects.join(', ') : '-'}</td>
                        <td>{f.feeItemId ? (f.feePaidUp ? <Badge tone="green">{f.feeStatus === 'waived' ? 'Let off' : `Paid ${inr(f.feeAmount)}`}</Badge> : <Badge tone="amber">Due {inr(f.feeAmount - f.feePaid)}</Badge>) : <span className="muted">No fee</span>}{f.late && <div className="muted exf-reason">Late</div>}</td>
                        <td><Badge tone={STATUS_TONE[f.status]}>{STATUS_LABEL[f.status]}</Badge></td>
                        {w.mode === 'autonomous' && <td>{f.seatNo || '-'}</td>}
                        <td>{w.mode === 'autonomous' && f.status === 'approved' && <a className="btn btn--outline btn--sm" href={`/api/admin/exam-forms/${id}/hall-tickets.pdf?formId=${f.id}`} target="_blank" rel="noreferrer">Hall ticket</a>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ))}
            </DataBoundary>
          </Card>
          {w.mode === 'autonomous' && w.examId && <PaperTimetable windowId={id} />}
          {counts.filled === 0 && (
            <p className="muted" style={{ marginTop: 12 }}>
              Made by mistake? <button type="button" className="btn btn--outline btn--sm" onClick={async () => {
                if (!(await confirm('Delete this round? Nothing has been filled yet.', { title: 'Delete', confirmLabel: 'Delete', danger: true }))) return;
                try { await api.del(`/admin/exam-forms/${id}`); navigate('/admin/exam-forms'); } catch (ex) { toast.error(ex); }
              }}>Delete this round</button>
            </p>
          )}
          {filling && <FillOne window={w} canOverride={!office} onClose={() => setFilling(false)} onDone={() => { setFilling(false); toast.success('Form filled.'); reload(); }} />}
        </>
      )}
    </DataBoundary>
  );
}

function FillOne({ window: w, canOverride, onClose, onDone }) {
  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState('');
  const [kind, setKind] = useState('regular');
  const [override, setOverride] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const students = useFetch(search.length >= 2 ? `/admin/students?status=Active&search=${encodeURIComponent(search)}` : null);
  const found = (students.data?.students || []).filter((s) => w.courseIds.includes(s.courseId)).slice(0, 8);
  const blocked = err && /Not eligible/.test(err.message || '');
  const submit = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await api.post(`/admin/exam-forms/${w.id}/forms`, { studentId, kind, overrideReason: override || undefined }); onDone(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  return (
    <Modal open title="Fill the exam form for a student" onClose={onClose} width={560}>
      <form onSubmit={submit}>
        <FormError error={err} />
        <FormField label="Find the student" hint="Name or PRN, at least 2 letters.">
          <input className="input" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setStudentId(''); }} autoFocus />
        </FormField>
        {found.length > 0 && (
          <div className="exf-pick" role="radiogroup" aria-label="Students">
            {found.map((s) => (
              <label key={s.id} className={`exf-pick__item ${studentId === s.id ? 'is-on' : ''}`}>
                <input type="radio" name="student" checked={studentId === s.id} onChange={() => setStudentId(s.id)} />
                <span><strong>{s.name}</strong> <span className="muted">{s.studentCode} · {s.courseName || s.course}</span></span>
              </label>
            ))}
          </div>
        )}
        {search.length >= 2 && !students.loading && !found.length && <p className="muted">No active student of these classes matches.</p>}
        <FormField label="Type">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="regular">Regular</option><option value="repeater">Repeater (ATKT or backlog)</option></select>
        </FormField>
        {blocked && canOverride && (
          <FormField label="Allow anyway: reason" hint="Only the institute admin can allow a student who does not meet the rules. The reason stays on the form.">
            <input className="input" value={override} maxLength={200} onChange={(e) => setOverride(e.target.value)} placeholder="Medical certificate accepted by the principal" />
          </FormField>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={!studentId || busy}>{busy ? 'Filling...' : blocked && override ? 'Allow and fill' : 'Fill form'}</button>
        </div>
      </form>
    </Modal>
  );
}

function PaperTimetable({ windowId }) {
  const { data, reload } = useFetch(`/admin/exam-forms/${windowId}/timetable`);
  const { toast } = useDialogs();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const papers = rows || data?.papers || [];
  const edit = (i, k, v) => setRows(papers.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const save = async () => {
    setBusy(true);
    try { await api.put(`/admin/exam-forms/${windowId}/timetable`, { papers }); toast.success('Timetable saved. It prints on the hall tickets.'); setRows(null); reload(); } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  if (!papers.length) return null;
  return (
    <Card title="Paper dates on the hall ticket" icon={CalendarClock} action={rows && <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={save}>Save dates</button>}>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead><tr><th>Paper</th><th>Date</th><th>Time</th></tr></thead>
          <tbody>{papers.map((p, i) => (
            <tr key={p.id}>
              <td><strong>{p.subject}</strong></td>
              <td><input className="input" type="date" aria-label={`Date of ${p.subject}`} value={p.date || ''} onChange={(e) => edit(i, 'date', e.target.value)} /></td>
              <td><input className="input" aria-label={`Time of ${p.subject}`} maxLength={40} value={p.time || ''} placeholder="11:00 am to 2:00 pm" onChange={(e) => edit(i, 'time', e.target.value)} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}
