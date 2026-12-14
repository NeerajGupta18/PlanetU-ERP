import { useState } from 'react';
import { Ban, CameraOff, CheckCircle2, IdCard, Printer, RefreshCw, Search, Upload } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useTenantConfig } from '../../hooks/useTenantConfig.js';
import { useTabParam } from '../../hooks/useTabParam.js';
import { api } from '../../api/http.js';
import { Badge, Card, FormError, FormField, PageHeader, StatCard, Tabs } from '../../components/ui/Ui.jsx';
import DataTable from '../../components/ui/DataTable.jsx';
import { DataBoundary } from '../../components/ui/Feedback.jsx';
import Modal from '../../components/ui/Modal.jsx';
import StepBar from '../../components/ui/StepBar.jsx';
import { useDialogs } from '../../components/ui/Dialogs.jsx';
import { fmtDate } from '../../utils/dates.js';

const formats = (vertical) => [
  { key: 'pvc', label: 'PVC card printer', hint: 'One card per page, front then back. For Evolis, Zebra or similar card printers.' },
  { key: 'a4', label: `A4 sheet, ${vertical ? 9 : 10} per page`, hint: 'A sheet of fronts, then a sheet of backs. Print both sides on the long edge, laminate and cut.' },
];
const LAYOUTS = [
  { key: 'horizontal', label: 'Horizontal', hint: 'Landscape card, photo on the left.' },
  { key: 'vertical', label: 'Vertical', hint: 'Portrait card for a lanyard, photo in the middle.' },
];
const REASONS = [['lost', 'Lost'], ['damaged', 'Damaged'], ['details_changed', 'Details changed'], ['other', 'Other']];
const STEPS = [{ key: 'photos', label: 'Add photos' }, { key: 'print', label: 'Print cards' }, { key: 'hand', label: 'Hand over and keep the register' }];

/**
 * The ID card desk: students and staff in one place. Add the missing photos, tick people, print on a PVC card printer
 * or on A4 sheets (ten to a page). Every card is numbered in the card register; a lost or damaged card is reissued
 * here, and the old card's QR code then shows "not valid".
 */
export default function IdCards() {
  const [tab, setTab] = useTabParam('students');
  const [format, setFormat] = useState(() => { try { return localStorage.getItem('erp.idcard.format') || 'pvc'; } catch { return 'pvc'; } });
  const pickFormat = (f) => { setFormat(f); try { localStorage.setItem('erp.idcard.format', f); } catch { /* fine */ } };
  return (
    <>
      <PageHeader icon={IdCard} title="ID card desk" subtitle="Student and staff ID cards: add photos, print on a card printer or A4 sheets, and reissue lost cards" />
      <Card>
        <Tabs tabs={[{ id: 'students', label: 'Students' }, { id: 'staff', label: 'Staff' }, { id: 'register', label: 'Card register' }]} active={tab} onChange={setTab} />
        {tab === 'register' ? <Register /> : <Desk key={tab} type={tab === 'staff' ? 'employee' : 'student'} format={format} onFormat={pickFormat} />}
      </Card>
    </>
  );
}

function Desk({ type, format, onFormat }) {
  const { t } = useTenantConfig();
  const { toast } = useDialogs();
  const student = type === 'student';
  const [courseId, setCourseId] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [reissuing, setReissuing] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const qs = new URLSearchParams({ type });
  if (courseId) qs.set(student ? 'courseId' : 'departmentId', courseId);
  if (search) qs.set('search', search);
  const filters = useFetch(student ? '/admin/courses' : '/admin/departments');
  const list = useFetch(`/admin/id-cards/people?${qs}`);
  const people = list.data?.people || [];
  const layout = list.data?.layout || 'horizontal';
  const pickLayout = async (l) => {
    if (l === layout) return;
    setErr(null);
    try { await api.put('/admin/id-cards/layout', { layout: l }); toast.success(`Cards will print ${l}.`); list.reload(); } catch (e) { setErr(e); }
  };
  const counts = list.data?.counts;
  const missing = counts ? counts.total - counts.withPhoto : 0;
  const chosen = people.filter((p) => picked.has(p.id));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = people.length > 0 && people.every((p) => picked.has(p.id));

  const uploadPhoto = async (p, file) => {
    if (!file) return;
    setErr(null);
    try {
      const fd = new FormData(); fd.set('purpose', 'profile'); fd.set('file', file);
      const res = await fetch('/api/files', { method: 'POST', body: fd });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Upload failed.');
      if (student) await api.put(`/admin/students/${p.id}/photo`, { fileId: body.file.id });
      else await api.put(`/admin/id-cards/employee/${p.id}/details`, { fileId: body.file.id });
      toast.success(`Photo added for ${p.name}.`);
      list.reload();
    } catch (e) { setErr(e); }
  };
  const setBlood = async (p) => {
    const v = window.prompt(`Blood group for ${p.name} (for example B+)`, p.bloodGroup || '');
    if (v === null) return;
    try { await api.put(`/admin/id-cards/employee/${p.id}/details`, { bloodGroup: v }); list.reload(); } catch (e) { toast.error(e); }
  };
  // Issues a card to anyone who has none, then opens the PDF. The tab opens first so the browser does not block it.
  const print = async (ids) => {
    const win = window.open('', '_blank');
    setBusy(true); setErr(null);
    try {
      await api.post('/admin/id-cards/issue', { type, ids });
      const url = `/api/admin/id-cards/print.pdf?type=${type}&format=${format}&ids=${ids.join(',')}`;
      if (win) win.location.href = url; else window.location.href = url;
      list.reload();
    } catch (e) { if (win) win.close(); setErr(e); } finally { setBusy(false); }
  };

  const current = missing > 0 && !picked.size ? 'photos' : 'print';
  const next = chosen.length
    ? { hint: `${chosen.length} chosen${chosen.some((p) => !p.hasPhoto) ? `, ${chosen.filter((p) => !p.hasPhoto).length} without a photo` : ''}`, label: `Print ${chosen.length} card${chosen.length === 1 ? '' : 's'}`, onClick: () => print(chosen.map((p) => p.id)) }
    : missing > 0 ? { hint: `${missing} ${missing === 1 ? 'person has' : 'people have'} no photo yet. Add it from the list below.` } : counts?.total ? { hint: 'Tick people (or tick all) to print their cards.' } : undefined;

  return (
    <div style={{ marginTop: 12 }}>
      <div className="stats stats--3">
        <StatCard value={counts?.total ?? null} label={student ? `Active ${t('students', 'students').toLowerCase()}` : 'Staff'} icon={IdCard} />
        <StatCard value={counts ? counts.withCard : null} label="Have a card" icon={CheckCircle2} status="good" />
        <StatCard value={counts ? missing : null} label="Photo missing" icon={CameraOff} status={missing ? 'warn' : 'neutral'} />
      </div>
      <div style={{ margin: '14px 0' }}>
        <StepBar steps={STEPS} current={current} done={current === 'print' ? ['photos'] : []} waitingOn="ID card desk" next={next} label="ID card steps" />
      </div>
      <fieldset className="choices" style={{ marginBottom: 12 }}>
        <legend>Card shape (for the whole college)</legend>
        <div className="choices__grid">
          {LAYOUTS.map((l) => (
            <label key={l.key} className={`choice ${layout === l.key ? 'is-on' : ''}`}>
              <input type="radio" name={`layout-${type}`} checked={layout === l.key} onChange={() => pickLayout(l.key)} />
              <span className="choice__with-shape"><i className={`cardshape cardshape--${l.key}`} aria-hidden="true" /><span><strong>{l.label}</strong><small>{l.hint}</small></span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="choices" style={{ marginBottom: 12 }}>
        <legend>Print on</legend>
        <div className="choices__grid">
          {formats(layout === 'vertical').map((f) => (
            <label key={f.key} className={`choice ${format === f.key ? 'is-on' : ''}`}>
              <input type="radio" name={`format-${type}`} checked={format === f.key} onChange={() => onFormat(f.key)} />
              <span><strong>{f.label}</strong><small>{f.hint}</small></span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormError error={err} />
      <div className="toolbar">
        <div className="toolbar__filters">
          <select aria-label={student ? 'Filter by class' : 'Filter by department'} value={courseId} onChange={(e) => { setCourseId(e.target.value); setPicked(new Set()); }}>
            <option value="">{student ? 'All classes' : 'All departments'}</option>
            {(filters.data?.courses || filters.data?.departments || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label className="check-row"><input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(people.map((p) => p.id)))} /> Tick all ({people.length})</label>
        </div>
        <div className="input-wrap" style={{ minWidth: 220 }}>
          <Search size={14} /><input className="input input--icon" aria-label="Search" placeholder={student ? 'Name or PRN' : 'Name or staff code'} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <DataBoundary loading={list.loading && !list.data} error={list.error} data={list.data} reload={list.reload}>
        {list.data && (
          <DataTable
            caption={student ? 'Student ID cards' : 'Staff ID cards'} rows={people}
            empty={{ title: 'Nobody here', hint: search || courseId ? 'Nobody matches these filters.' : student ? 'Cards appear here once students are admitted.' : 'Add staff under Settings, Faculty.', icon: IdCard }}
            columns={[
              { key: 'pick', label: '', render: (p) => <input type="checkbox" aria-label={`Choose ${p.name}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} /> },
              { key: 'photo', label: 'Photo', render: (p) => (
                <span className="idcard-thumb">{p.photoFileId ? <img src={`/api/files/${p.photoFileId}`} alt="" /> : <CameraOff size={16} aria-label="No photo" />}</span>
              ) },
              { key: 'name', label: 'Name', render: (p) => <><strong>{p.name}</strong><div className="muted">{p.code}{p.rollNo ? `, roll ${p.rollNo}` : ''}</div></> },
              student
                ? { key: 'course', label: t('course', 'Class') }
                : { key: 'designation', label: 'Role', render: (p) => <>{p.designation}<div className="muted">{p.department}</div></> },
              ...(student ? [] : [{ key: 'blood', label: 'Blood group', render: (p) => <button type="button" className="btn btn--outline btn--sm" onClick={() => setBlood(p)}>{p.bloodGroup || 'Add'}</button> }]),
              { key: 'card', label: 'Card', render: (p) => (p.cardId
                ? <><Badge tone="green">{p.cardNo}</Badge><div className="muted" style={{ fontSize: 12 }}>Printed {fmtDate(String(p.issuedAt).slice(0, 10))}</div></>
                : <Badge tone={p.hasPhoto ? 'blue' : 'amber'}>{p.hasPhoto ? 'Not printed yet' : 'Photo missing'}</Badge>) },
              { key: 'act', label: '', actions: true, render: (p) => (
                <>
                  {!p.hasPhoto && (
                    <label className="btn btn--outline btn--sm" style={{ cursor: 'pointer' }}>
                      <Upload size={14} /> Add photo
                      <input type="file" hidden accept="image/png,image/jpeg" onChange={(e) => { uploadPhoto(p, e.target.files[0]); e.target.value = ''; }} />
                    </label>
                  )}
                  <button type="button" className="btn btn--outline btn--sm" disabled={busy} onClick={() => print([p.id])}><Printer size={14} /> Print</button>
                  {p.cardId && <button type="button" className="btn btn--outline btn--sm" onClick={() => setReissuing(p)}><RefreshCw size={14} /> Reissue</button>}
                  {p.cardId && <button type="button" className="btn btn--outline btn--sm" aria-label={`Cancel the card of ${p.name}`} onClick={() => setCancelling(p)}><Ban size={14} /></button>}
                </>
              ) },
            ]}
          />
        )}
      </DataBoundary>
      {reissuing && <Reissue type={type} person={reissuing} onClose={() => setReissuing(null)} onDone={(card) => { setReissuing(null); toast.success(`New card ${card.cardNo} issued. The old card no longer shows as valid.`); list.reload(); print([reissuing.id]); }} />}
      {cancelling && <CancelCard type={type} person={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); toast.success('Card cancelled.'); list.reload(); }} />}
    </div>
  );
}

function Reissue({ type, person, onClose, onDone }) {
  const [reason, setReason] = useState('lost');
  const [note, setNote] = useState('');
  const [fee, setFee] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { const r = await api.post(`/admin/id-cards/${type}/${person.id}/reissue`, { reason, note, fee: type === 'student' ? fee : 0 }); onDone(r.card); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  return (
    <Modal open title={`Reissue the card of ${person.name}`} onClose={onClose} width={520}>
      <form onSubmit={submit}>
        <FormError error={err} />
        <p style={{ marginTop: 0 }}>Card {person.cardNo} will stop showing as valid when scanned, and a new numbered card is printed.</p>
        <FormField label="Why" required>
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </FormField>
        <FormField label="Note" required={reason === 'other'}><input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></FormField>
        {type === 'student' && (
          <FormField label="Reissue fee (₹)" hint="Added to the student's fees. Leave empty for none.">
            <input className="input" type="number" min={0} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} />
          </FormField>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Issuing...' : 'Issue new card and print'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CancelCard({ type, person, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await api.post(`/admin/id-cards/${type}/${person.id}/cancel`, { reason }); onDone(); } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  return (
    <Modal open title={`Cancel card ${person.cardNo}`} onClose={onClose} width={480}>
      <form onSubmit={submit}>
        <FormError error={err} />
        <p style={{ marginTop: 0 }}>When scanned, this card will show as not valid. Printing again later gives {person.name} a new card.</p>
        <FormField label="Why" required><input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Left the college, took a transfer certificate..." /></FormField>
        <div className="form-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>Keep it</button>
          <button type="submit" className="btn btn--danger" disabled={busy || reason.trim().length < 3}>Cancel card</button>
        </div>
      </form>
    </Modal>
  );
}

function Register() {
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const { data, error, loading, reload } = useFetch(`/admin/id-cards/register?${new URLSearchParams({ ...(type ? { type } : {}), ...(search ? { search } : {}) })}`);
  return (
    <div style={{ marginTop: 12 }}>
      <div className="toolbar">
        <div className="toolbar__filters">
          <select aria-label="Show" value={type} onChange={(e) => setType(e.target.value)}><option value="">Students and staff</option><option value="student">Students</option><option value="employee">Staff</option></select>
        </div>
        <div className="input-wrap" style={{ minWidth: 220 }}>
          <Search size={14} /><input className="input input--icon" aria-label="Search the register" placeholder="Name or card number" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (
          <DataTable
            caption="Card register" rows={data.cards}
            empty={{ title: 'No cards printed yet', hint: 'Every card printed from the desk is listed here with its number.', icon: IdCard }}
            columns={[
              { key: 'cardNo', label: 'Card', render: (c) => (c.revokedAt ? <s>{c.cardNo}</s> : <strong>{c.cardNo}</strong>) },
              { key: 'name', label: 'Holder', render: (c) => <>{c.name}<div className="muted">{c.holderType === 'student' ? 'Student' : 'Staff'}, {c.code}</div></> },
              { key: 'reason', label: 'Why issued', render: (c) => <>{c.reasonLabel}{c.note && <div className="muted">{c.note}</div>}{c.fee > 0 && <div className="muted">Fee ₹{c.fee}</div>}</> },
              { key: 'issued', label: 'Issued', render: (c) => <>{fmtDate(String(c.issuedAt).slice(0, 10))}<div className="muted">{c.issuedBy || ''}</div></> },
              { key: 'state', label: 'State', render: (c) => (c.revokedAt ? <><Badge tone="gray">Not in use</Badge><div className="muted" style={{ fontSize: 12 }}>{c.revokedReason}</div></> : <Badge tone="green">In use</Badge>) },
            ]}
          />
        )}
      </DataBoundary>
    </div>
  );
}
