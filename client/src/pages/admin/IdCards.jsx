import { useState } from 'react';
import { CameraOff, CheckCircle2, IdCard, Printer, Search, Upload } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useTenantConfig } from '../../hooks/useTenantConfig.js';
import { api } from '../../api/http.js';
import { Badge, Card, FormError, PageHeader, StatCard } from '../../components/ui/Ui.jsx';
import DataTable from '../../components/ui/DataTable.jsx';
import { DataBoundary } from '../../components/ui/Feedback.jsx';
import { useDialogs } from '../../components/ui/Dialogs.jsx';

/**
 * The ID card desk: one list of active students, with the ones still missing a photo first.
 * A card can only be printed once the photo is in; the photo can be added right here.
 * (Bulk printing on A4 sheets and PVC card printers comes with Phase 6.)
 */
export default function IdCards() {
  const { t } = useTenantConfig();
  const { toast } = useDialogs();
  const [courseId, setCourseId] = useState('');
  const [show, setShow] = useState('');
  const [search, setSearch] = useState('');
  const [err, setErr] = useState(null);
  const qs = new URLSearchParams({ status: 'Active' });
  if (courseId) qs.set('courseId', courseId);
  if (search) qs.set('search', search);
  const classes = useFetch('/admin/courses');
  const list = useFetch(`/admin/students?${qs}`);

  const all = list.data?.students || [];
  const missing = all.filter((s) => !s.photoFileId);
  const rows = (show === 'missing' ? missing : show === 'ready' ? all.filter((s) => s.photoFileId) : all)
    .slice().sort((a, b) => Number(Boolean(a.photoFileId)) - Number(Boolean(b.photoFileId)));

  const uploadPhoto = async (student, file) => {
    if (!file) return;
    setErr(null);
    try {
      const fd = new FormData(); fd.set('purpose', 'profile'); fd.set('file', file);
      const res = await fetch('/api/files', { method: 'POST', body: fd });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Upload failed.');
      await api.put(`/admin/students/${student.id}/photo`, { fileId: body.file.id });
      toast.success(`Photo added for ${student.name}. The card is ready to print.`);
      list.reload();
    } catch (e) { setErr(e); }
  };

  return (
    <>
      <PageHeader
        icon={IdCard} title="ID card desk"
        subtitle={`Print a card for every active ${t('student', 'student').toLowerCase()}. Add the missing photos first.`}
        next={list.data ? (missing.length ? `add ${missing.length} missing ${missing.length === 1 ? 'photo' : 'photos'}` : 'every card is ready to print') : undefined}
      />
      <div className="stats stats--3">
        <StatCard value={list.data ? all.length : null} label={`Active ${t('students', 'students').toLowerCase()}`} icon={IdCard} />
        <StatCard value={list.data ? all.length - missing.length : null} label="Ready to print" icon={CheckCircle2} status="good" />
        <StatCard value={list.data ? missing.length : null} label="Photo missing" icon={CameraOff} status={missing.length ? 'warn' : 'neutral'} />
      </div>
      <Card>
        <FormError error={err} />
        <div className="toolbar">
          <div className="toolbar__filters">
            <select aria-label={`Filter by ${t('course', 'course').toLowerCase()}`} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">All {t('courses', 'courses').toLowerCase()} and divisions</option>
              {(classes.data?.courses || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}>
              <option value="">Everyone</option><option value="missing">Photo missing</option><option value="ready">Ready to print</option>
            </select>
          </div>
          <div className="input-wrap" style={{ minWidth: 220 }}>
            <Search size={14} /><input className="input input--icon" aria-label="Search students" placeholder="Name, email or ID" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <DataBoundary loading={list.loading} error={list.error} data={list.data} reload={list.reload}>
          {list.data && (
            <DataTable
              caption="ID cards" rows={rows}
              empty={{ title: 'Nobody here', hint: search || courseId || show ? 'No active student matches these filters.' : 'Cards appear here once students are admitted.', icon: IdCard }}
              columns={[
                { key: 'photo', label: 'Photo', render: (r) => (
                  <span className="idcard-thumb">
                    {r.photoFileId ? <img src={`/api/files/${r.photoFileId}`} alt="" /> : <CameraOff size={16} aria-label="No photo" />}
                  </span>
                ) },
                { key: 'name', label: 'Name', render: (r) => <><strong>{r.name}</strong><div className="muted">{r.studentCode}{r.rollNo ? `, roll ${r.rollNo}` : ''}</div></> },
                { key: 'course', label: t('course', 'Course') },
                { key: 'state', label: 'Card', render: (r) => (r.photoFileId ? <Badge tone="green">Ready</Badge> : <Badge tone="amber">Photo missing</Badge>) },
                { key: 'act', label: '', actions: true, render: (r) => (r.photoFileId ? (
                  <a className="btn btn--primary btn--sm" href={`/api/admin/students/${r.id}/id-card.pdf`} target="_blank" rel="noreferrer"><Printer size={14} /> Print card</a>
                ) : (
                  <label className="btn btn--outline btn--sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Add photo
                    <input type="file" hidden accept="image/png,image/jpeg" onChange={(e) => { uploadPhoto(r, e.target.files[0]); e.target.value = ''; }} />
                  </label>
                )) },
              ]}
            />
          )}
        </DataBoundary>
      </Card>
    </>
  );
}
