import { useState } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Card, FormError } from '../ui/Ui.jsx';
import { useDialogs } from '../ui/Dialogs.jsx';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

/**
 * A ready-made profile for this college (offered only to the institute whose code it lists): one click fills in the
 * details, logo and colour, classes and seats, the fee plans from the college's own fee structure, freeship rules and
 * the card shape. Shows nothing for every other institute.
 */
export default function PresetCard({ onDone }) {
  const { data, reload } = useFetch('/admin/setup/preset');
  const { confirm, toast } = useDialogs();
  const [sample, setSample] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [result, setResult] = useState(null);
  const p = data?.preset;
  if (!p) return null;

  const apply = async () => {
    if (p.appliedAt && !(await confirm('Apply the ready-made profile again? Nothing is duplicated: details, colour and rules are set again, and missing classes or fee plans are added.', { title: 'Apply again', confirmLabel: 'Apply' }))) return;
    setErr(null); setBusy(true);
    try {
      const r = await api.post('/admin/setup/preset', { sample });
      setResult(r); toast.success(`${p.title} is set up.`); reload(); onDone?.();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  return (
    <Card title={`Ready-made for ${p.title}`} icon={Sparkles} className="preset-card">
      <FormError error={err} />
      <p style={{ marginTop: 0 }}>
        One click sets up the college the way it really runs: name, address, principal, logo and colour; SPPU degree classes
        (B.Com, M.Com, DBFI) with seats; the 2026-27 fee plans from the college&apos;s own fee structure; freeship for
        backward-class students; and vertical ID cards. Every screen can still be changed afterwards.
      </p>
      <ul className="preset-card__plans">
        {p.plans.map((x) => <li key={x.course}><span>{x.name}</span><strong>{inr(x.total)}</strong></li>)}
      </ul>
      <label className="check-row" style={{ margin: '10px 0' }}>
        <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> Add made-up students and staff for a demo (removed with &quot;Sample data: off&quot;)
      </label>
      {result && (
        <ul className="preset-card__done">
          {result.done.map((d) => <li key={d}><CheckCircle2 size={15} /> {d}</li>)}
          {result.sample && <li><CheckCircle2 size={15} /> {result.sample.students + result.sample.staff > 0 ? `${result.sample.students} sample students and ${result.sample.staff} staff, fees charged, ${result.sample.paid} paid` : 'Sample students and staff were already there'}</li>}
        </ul>
      )}
      <button type="button" className="btn btn--primary" disabled={busy} onClick={apply}>
        {busy ? 'Setting up...' : p.appliedAt ? 'Apply again' : `Set up ${p.title.split(',')[0]}`}
      </button>
    </Card>
  );
}
