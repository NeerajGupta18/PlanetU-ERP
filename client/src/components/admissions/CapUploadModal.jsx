import { useState } from 'react';
import { CheckCircle2, Download, MessageCircle, Upload } from 'lucide-react';
import { api } from '../../api/http.js';
import Modal from '../ui/Modal.jsx';
import { Badge, FormError, FormField } from '../ui/Ui.jsx';
import DataTable from '../ui/DataTable.jsx';
import StepBar from '../ui/StepBar.jsx';

const ROUTES = [
  ['cap', 'CAP allotment (government portal)'],
  ['in_house', 'In-house quota'],
  ['management', 'Management quota'],
  ['minority', 'Minority quota'],
];
const STEPS = [{ key: 'file', label: 'Choose the list' }, { key: 'check', label: 'Check' }, { key: 'done', label: 'Send links' }];

/**
 * The allotment list from the state's admission portal (or a quota list): pick the class and the route, check the
 * file row by row (nothing is saved), import, then send each student their form link.
 */
export default function CapUploadModal({ courses, onClose, onDone }) {
  const [courseId, setCourseId] = useState('');
  const [route, setRoute] = useState('cap');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const step = result ? 'done' : preview ? 'check' : 'file';

  const form = (extra = {}) => {
    const f = new FormData(); f.set('courseId', courseId); f.set('route', route); f.set('file', file);
    for (const [k, v] of Object.entries(extra)) f.set(k, v);
    return f;
  };
  const check = async () => {
    setErr(null); setBusy(true);
    try { setPreview(await api.post('/admin/admissions/cap/preview', form())); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const importNow = async () => {
    setErr(null); setBusy(true);
    try { setResult(await api.post('/admin/admissions/cap', form({ skipInvalid: 'true' }))); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  return (
    <Modal open title="Add students from a CAP or quota list" onClose={onClose} width={860}>
      <div style={{ marginBottom: 14 }}><StepBar title="CAP or quota list" steps={STEPS} current={step} done={STEPS.slice(0, STEPS.findIndex((s) => s.key === step)).map((s) => s.key)} /></div>
      <FormError error={err} />

      {step === 'file' && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            Download your college's allotment list from the admission portal and save it as CSV (in Excel: File, Save As, CSV).
            Each student on it gets a link to finish the form on their phone: photo, documents and subject choices.
          </p>
          <div className="fields">
            <FormField label="Class they are allotted to" required>
              <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">Select...</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </FormField>
            <FormField label="Route" required>
              <select className="input" value={route} onChange={(e) => setRoute(e.target.value)}>
                {ROUTES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </FormField>
            <FormField label="The list (CSV file)" required hint="Columns we read: name, email, mobile, application ID, percentage, category, gender. Other columns are ignored.">
              <input className="input" type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files[0] || null)} />
            </FormField>
          </div>
          <div className="form-actions">
            <a className="btn btn--outline" href="/api/admin/admissions/cap/template.csv"><Download size={15} /> Sample file</a>
            <button type="button" className="btn btn--primary" disabled={!courseId || !file || busy} onClick={check}>
              <Upload size={15} /> {busy ? 'Checking...' : 'Check the list'}
            </button>
          </div>
        </>
      )}

      {step === 'check' && (
        <>
          <p style={{ marginTop: 0 }}>
            <strong>{preview.summary.ready} of {preview.summary.rows}</strong> students are ready for <strong>{preview.course.name}</strong>.
            {preview.summary.withErrors > 0 && ` ${preview.summary.withErrors} have a problem and will be left out; fix them in the file and upload it again later.`}
          </p>
          <DataTable
            caption="Students on the list" rows={preview.rows.map((r) => ({ ...r, id: r.line }))}
            columns={[
              { key: 'line', label: 'Line', muted: true },
              { key: 'name', label: 'Name', render: (r) => <><strong>{r.values.name || '-'}</strong><div className="muted">{r.values.email || r.values.phone}</div></> },
              { key: 'ref', label: 'Allotment no.', render: (r) => r.values.capRef || '-' },
              { key: 'marks', label: 'Marks', render: (r) => (r.values.marks ?? '-') },
              { key: 'cat', label: 'Category', render: (r) => r.values.category || '-' },
              { key: 'state', label: 'Check', render: (r) => (r.errors.length
                ? <span className="form-error" style={{ margin: 0 }}>{r.errors.join(' ')}</span>
                : <><Badge tone="green">Ready</Badge>{r.warnings.length > 0 && <div className="muted" style={{ fontSize: 12 }}>{r.warnings.join(' ')}</div>}</>) },
            ]}
          />
          <div className="form-actions">
            <button type="button" className="btn btn--outline" onClick={() => setPreview(null)}>Back</button>
            <button type="button" className="btn btn--primary" disabled={!preview.summary.ready || busy} onClick={importNow}>
              {busy ? 'Adding...' : `Add ${preview.summary.ready} students and send links`}
            </button>
          </div>
        </>
      )}

      {step === 'done' && (
        <>
          <p className="wizard-note wizard-note--ok"><CheckCircle2 size={15} /> {result.created} students added. Those with an email have their form link by email.</p>
          <p className="muted">Send the link on WhatsApp too, so nobody misses it (it opens WhatsApp with the message ready):</p>
          <ul className="share-list">
            {result.students.map((s) => (
              <li key={s.id}>
                <span><strong>{s.name}</strong> <span className="muted">{s.applicationNo}{s.hasEmail ? '' : ', no email: send on WhatsApp'}</span></span>
                {s.whatsapp ? <a className="btn btn--outline btn--sm" href={s.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a> : <span className="muted">No mobile</span>}
              </li>
            ))}
          </ul>
          <div className="form-actions"><button type="button" className="btn btn--primary" onClick={onClose}>Done</button></div>
        </>
      )}
    </Modal>
  );
}
