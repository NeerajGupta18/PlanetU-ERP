import { useState } from 'react';
import { ArrowRight, ChevronDown, Layers, School, Trash2 } from 'lucide-react';
import { api } from '../../api/http.js';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, FormError, FormField } from '../ui/Ui.jsx';
import { DataBoundary } from '../ui/Feedback.jsx';
import { useDialogs } from '../ui/Dialogs.jsx';

/** A row of large tick boxes: the choice reads as a sentence, and the whole card is the target. */
export function Choices({ name, options, value, onChange, legend }) {
  const toggle = (k) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <fieldset className="choices">
      <legend>{legend}</legend>
      <div className="choices__grid">
        {options.map((o) => (
          <label key={o.key} className={`choice ${value.includes(o.key) ? 'is-on' : ''}`}>
            <input type="checkbox" name={name} checked={value.includes(o.key)} onChange={() => toggle(o.key)} />
            <span><strong>{o.label}</strong>{o.hint && <small>{o.hint}</small>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ 2. What you run */

export function CollegeStep({ w, onDone }) {
  const saved = w.settings.college;
  const [levels, setLevels] = useState(saved?.levels || ['junior']);
  const [sections, setSections] = useState(saved?.sections || ['aided', 'unaided']);
  const [degreeBody, setDegreeBody] = useState(saved?.examBody?.degree || 'affiliated');
  const [university, setUniversity] = useState(saved?.university || 'SPPU');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      await api.put('/admin/setup/college', { levels, sections, examBody: { degree: degreeBody }, university });
      onDone();
    } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };

  return (
    <Card title="What does your college run?" icon={School}>
      <form onSubmit={save}>
        <FormError error={err} />
        <p className="muted" style={{ marginTop: 0 }}>Three quick questions. They decide which classes we create for you and how exam forms work later.</p>
        <Choices
          legend="1. Which classes?" name="levels" value={levels} onChange={setLevels}
          options={[
            { key: 'junior', label: 'Junior college', hint: 'XI and XII: Science, Commerce, Arts' },
            { key: 'degree', label: 'Degree college', hint: 'FY, SY, TY: B.Com, B.Sc, B.A., BCA and more' },
          ]}
        />
        {levels.includes('junior') && <p className="note">Junior college exams are run by the Maharashtra HSC Board. We prepare the exam form details for the board portal.</p>}
        {levels.includes('degree') && (
          <fieldset className="choices">
            <legend>2. Who runs your degree exams?</legend>
            <div className="choices__grid">
              {[['affiliated', 'An affiliated university', 'Students fill the university\'s exam form; we check eligibility and fees'], ['autonomous', 'We do (autonomous)', 'We run the full exam form and hall tickets']].map(([k, label, hint]) => (
                <label key={k} className={`choice ${degreeBody === k ? 'is-on' : ''}`}>
                  <input type="radio" name="degreeBody" checked={degreeBody === k} onChange={() => setDegreeBody(k)} />
                  <span><strong>{label}</strong><small>{hint}</small></span>
                </label>
              ))}
            </div>
            {degreeBody === 'affiliated' && (
              <div style={{ maxWidth: 320, marginTop: 10 }}>
                <FormField label="University">
                  <input className="input" value={university} maxLength={80} onChange={(e) => setUniversity(e.target.value)} placeholder="SPPU" />
                </FormField>
              </div>
            )}
          </fieldset>
        )}
        <Choices
          legend={`${levels.includes('degree') ? 3 : 2}. Which sections?`} name="sections" value={sections} onChange={setSections}
          options={[
            { key: 'aided', label: 'Aided', hint: 'Grant-in-aid divisions, government fee levels' },
            { key: 'unaided', label: 'Unaided', hint: 'Self-financed divisions and courses' },
          ]}
        />
        <div className="form-actions">
          <button type="submit" className="btn btn--primary" disabled={busy || !levels.length || !sections.length}>
            {busy ? 'Saving...' : 'Save and continue'} {!busy && <ArrowRight size={15} aria-hidden="true" />}
          </button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ 3. Classes, groups and seats */

const KIND = { general: null, bifocal: ['Bifocal', 'purple'], self_financed: ['Self-financed', 'amber'] };
const SECTION = { aided: ['Aided', 'green'], unaided: ['Unaided', 'gray'] };

export function StructureStep({ w, onDone, byHand }) {
  const college = w.settings.college;
  const { data, error, loading, reload } = useFetch('/admin/setup/structure');
  const { confirm, toast } = useDialogs();
  const [streams, setStreams] = useState(['science', 'commerce', 'arts']);
  const [programmes, setProgrammes] = useState(['bcom', 'bsc', 'ba']);
  const [seats, setSeats] = useState({});
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);

  const list = data?.structure || [];
  const tpl = data?.templates;
  const levels = college?.levels || [];

  const create = async () => {
    setErr(null); setBusy(true);
    try {
      const r = await api.post('/admin/setup/template', {
        streams: levels.includes('junior') ? streams : [], programmes: levels.includes('degree') ? programmes : [],
      });
      toast.success(r.created ? `${r.created} classes and ${r.groups} subject groups created.` : 'Those classes are already there.');
      reload();
    } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };

  const changed = Object.keys(seats).length > 0;
  const saveSeats = async () => {
    setErr(null); setBusy(true);
    try {
      const classes = []; const groups = [];
      const byGroup = new Map();
      for (const [key, v] of Object.entries(seats)) {
        const [kind, id] = key.split(':');
        if (kind === 'c') classes.push({ id, seats: v === '' ? null : Number(v) });
        else {
          const g = byGroup.get(id) || { id };
          if (kind === 'g') g.seats = v === '' ? null : Number(v); else g.extraFee = v === '' ? 0 : Number(v);
          byGroup.set(id, g);
        }
      }
      groups.push(...byGroup.values());
      await api.put('/admin/setup/seats', { classes, groups });
      setSeats({}); reload(); toast.success('Seats saved.');
    } catch (ex) { setErr(ex); } finally { setBusy(false); }
  };
  const next = async () => { if (changed) await saveSeats(); onDone(); };

  const remove = async (c) => {
    if (!(await confirm(`Remove ${c.name} and its subject groups? Use this for a class your college does not run.`, { title: 'Remove this class?', confirmLabel: 'Remove', danger: true }))) return;
    try { await api.del(`/admin/setup/classes/${c.id}`); reload(); } catch (ex) { setErr(ex); }
  };

  const seatInput = (key, value, label) => (
    <input
      className="input input--seats" type="number" min={0} max={5000} inputMode="numeric" aria-label={label}
      value={seats[key] ?? (value ?? '')} placeholder="No limit"
      onChange={(e) => setSeats((s) => ({ ...s, [key]: e.target.value }))}
    />
  );

  return (
    <>
      <Card title="Start from the Pune template" icon={Layers}>
        <FormError error={err} />
        {!college ? <p className="note">Answer step 2 first, so we know which classes to make.</p> : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              Tick what you run. We create every class for {college.sections.length > 1 ? 'both your aided and unaided sections' : `your ${college.sections[0]} section`}, with the usual subject groups. You only check the seats.
            </p>
            {levels.includes('junior') && tpl && (
              <Choices
                legend="Junior college streams (XI and XII)" name="streams" value={streams} onChange={setStreams}
                options={tpl.streams.map((s) => ({ key: s.key, label: s.name, hint: s.groups.join(', ') }))}
              />
            )}
            {levels.includes('degree') && tpl && (
              <Choices
                legend="Degree programmes (FY, SY, TY)" name="programmes" value={programmes} onChange={setProgrammes}
                options={tpl.programmes.map((p) => ({ key: p.key, label: p.name, hint: `${p.full}${p.unaidedOnly ? ', unaided only' : ''}` }))}
              />
            )}
            <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className="btn btn--primary" disabled={busy || (!streams.length && !programmes.length)} onClick={create}>
                {busy ? 'Creating...' : 'Create classes and subject groups'}
              </button>
            </div>
          </>
        )}
      </Card>

      <Card title={list.length ? `Your classes and seats (${list.length})` : 'Your classes and seats'}>
        <DataBoundary loading={loading && !data} error={error} data={data} reload={reload}>
          {list.length === 0 ? <p className="muted">No classes yet. Use the template above, or add them by hand below.</p> : (
            <ul className="structure">
              {list.map((c) => (
                <li key={c.id} className="structure__class">
                  <div className="structure__row">
                    <div className="structure__name">
                      <strong>{c.name}</strong>
                      <span className="muted">{c.code}{c.students ? `, ${c.students} students` : ''}</span>
                    </div>
                    {c.section && <Badge tone={SECTION[c.section][1]}>{SECTION[c.section][0]}</Badge>}
                    <label className="structure__seats"><span>Seats</span>{seatInput(`c:${c.id}`, c.seats, `Seats in ${c.name}`)}</label>
                    {!c.students && <button type="button" className="icon-btn icon-btn--bordered" aria-label={`Remove ${c.name}`} onClick={() => remove(c)}><Trash2 size={15} /></button>}
                  </div>
                  {c.groups.length > 0 && (
                    <details className="structure__more">
                      <summary>
                        {c.groups.length} subject groups<span className="muted">: {c.groups.map((g) => g.name).join(', ')}</span>
                      </summary>
                    <ul className="structure__groups">
                      {c.groups.map((g) => (
                        <li key={g.id} className="structure__row structure__row--group">
                          <div className="structure__name"><span>{g.name}</span></div>
                          {KIND[g.kind] && <Badge tone={KIND[g.kind][1]}>{KIND[g.kind][0]}</Badge>}
                          <label className="structure__seats"><span>Seats</span>{seatInput(`g:${g.id}`, g.seats, `Seats in ${g.name}, ${c.name}`)}</label>
                          <label className="structure__seats"><span>Extra fee ₹</span>
                            <input
                              className="input input--seats" type="number" min={0} inputMode="numeric" aria-label={`Extra fee for ${g.name}, ${c.name}`}
                              value={seats[`f:${g.id}`] ?? (g.extraFee || '')} placeholder="0"
                              onChange={(e) => setSeats((x) => ({ ...x, [`f:${g.id}`]: e.target.value }))}
                            />
                          </label>
                        </li>
                      ))}
                    </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DataBoundary>
        <div className="form-actions">
          {changed && <button type="button" className="btn btn--outline" disabled={busy} onClick={saveSeats}>Save seats</button>}
          <button type="button" className="btn btn--primary" disabled={busy || !list.length} onClick={next}>
            {changed ? 'Save and continue' : 'Continue'} <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </Card>

      <div className="setup-manual">
        <button type="button" className="link-btn" aria-expanded={manual} onClick={() => setManual((m) => !m)}>
          <ChevronDown size={14} style={{ transform: manual ? 'rotate(180deg)' : 'none' }} aria-hidden="true" /> Add classes, divisions and subjects by hand
        </button>
        {manual && <div className="setup-manual__body">{byHand}</div>}
      </div>
    </>
  );
}
