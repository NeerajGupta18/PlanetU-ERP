import { useState } from 'react';
import { Shuffle } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import Modal from '../ui/Modal.jsx';
import { Badge } from '../ui/Ui.jsx';
import { DataBoundary } from '../ui/Feedback.jsx';
import { useDialogs } from '../ui/Dialogs.jsx';

const SECTION = { aided: ['Aided', 'green'], unaided: ['Unaided', 'gray'] };

/** A seat bar: admitted (solid) and accepted (lighter) out of the class's seats. */
function Bar({ seats, admitted, accepted }) {
  if (seats === null) return <span className="muted">No seat limit set</span>;
  const pct = (n) => `${Math.min(100, (n / Math.max(seats, 1)) * 100)}%`;
  return (
    <span className="seatbar" role="img" aria-label={`${admitted} admitted and ${accepted} accepted of ${seats} seats`}>
      <span className="seatbar__fill" style={{ width: pct(admitted) }} />
      <span className="seatbar__fill seatbar__fill--soft" style={{ width: pct(accepted), left: pct(admitted) }} />
    </span>
  );
}

/**
 * Seats and subject groups for every class: seats, admitted, accepted and left, the groups with their seats, and the
 * categories admitted so far. "Allot groups" gives each waiting applicant their best choice that still has a seat.
 */
export default function SeatsModal({ onClose, onChanged }) {
  const { data, error, loading, reload } = useFetch('/admin/admissions/seats');
  const { confirm, toast } = useDialogs();
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);

  const allot = async (c) => {
    if (!(await confirm(`Give subject groups in ${c.name} by merit? Each applicant without a group gets their highest choice that still has a seat. Nobody who already has a group is moved.`, { title: 'Allot subject groups', confirmLabel: 'Allot groups' }))) return;
    setBusy(c.id);
    try {
      const r = await api.post('/admin/admissions/allot-groups', { courseId: c.id });
      setResult({ name: c.name, ...r });
      toast.success(`${r.allotted.length} given a group${r.notPlaced.length ? `, ${r.notPlaced.length} still waiting` : ''}.`);
      reload(); onChanged();
    } catch (e) { toast.error(e); } finally { setBusy(''); }
  };

  return (
    <Modal open title="Seats and subject groups" onClose={onClose} width={900}>
      <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
        {data && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              <span className="seatkey seatkey--solid" /> Admitted <span className="seatkey seatkey--soft" /> Accepted, waiting to enrol. Set seats in Settings, Set up your institute, step 3.
            </p>
            {result && (
              <div className="wizard-note wizard-note--ok" role="status">
                <strong>{result.name}:</strong> {result.allotted.length} given a group.
                {result.notPlaced.length > 0 && <> Still waiting: {result.notPlaced.map((n) => `${n.name} (${n.reason.toLowerCase()})`).join(', ')}.</>}
              </div>
            )}
            <ul className="structure">
              {data.classes.map((c) => (
                <li key={c.id} className="structure__class">
                  <div className="structure__row">
                    <div className="structure__name"><strong>{c.name}</strong><span className="muted">{c.code}</span></div>
                    {c.section && <Badge tone={SECTION[c.section][1]}>{SECTION[c.section][0]}</Badge>}
                    <div className="seats-figs">
                      <Bar seats={c.seats} admitted={c.admitted} accepted={c.accepted} />
                      <span><strong>{c.admitted}</strong> admitted, <strong>{c.accepted}</strong> accepted{c.inReview ? `, ${c.inReview} in review` : ''}{c.left !== null && <>, <strong>{c.left}</strong> left of {c.seats}</>}</span>
                    </div>
                    {c.groups.length > 0 && (
                      <button type="button" className="btn btn--outline btn--sm" disabled={busy === c.id} onClick={() => allot(c)}>
                        <Shuffle size={14} /> {busy === c.id ? 'Allotting...' : 'Allot groups'}
                      </button>
                    )}
                  </div>
                  {(c.groups.length > 0 || Object.keys(c.categories).length > 0) && (
                    <details className="structure__more">
                      <summary>
                        {c.groups.length ? `${c.groups.length} subject groups` : 'Categories'}
                        <span className="muted">: {c.groups.length
                          ? c.groups.map((g) => `${g.name} ${g.seats === null ? `(${g.taken})` : `(${g.taken}/${g.seats})`}`).join(', ')
                          : Object.entries(c.categories).map(([k, n]) => `${k} ${n}`).join(', ')}</span>
                      </summary>
                      <div className="seats-detail">
                        {c.groups.length > 0 && (
                          <table className="mini-table">
                            <thead><tr><th>Subject group</th><th>Taken</th><th>Seats</th><th>Left</th></tr></thead>
                            <tbody>{c.groups.map((g) => (
                              <tr key={g.id}><td>{g.name}</td><td>{g.taken}</td><td>{g.seats ?? 'No limit'}</td><td>{g.left === null ? '-' : g.left === 0 ? <Badge tone="red">Full</Badge> : g.left}</td></tr>
                            ))}</tbody>
                          </table>
                        )}
                        {Object.keys(c.categories).length > 0 && (
                          <p className="muted" style={{ margin: '8px 0 0' }}>Accepted and admitted by category: {Object.entries(c.categories).map(([k, n]) => `${k} ${n}`).join(', ')}</p>
                        )}
                      </div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </DataBoundary>
    </Modal>
  );
}
