import { useParams } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { fmtDate } from '../../utils/dates.js';

const KIND = { 'hall-ticket': 'Hall ticket', 'id-card': 'ID card' };

/** The page a phone opens when it scans the QR code on a hall ticket or ID card. Says only whether it is real. */
export default function Verify() {
  const { code, kind, token } = useParams();
  const { data, error, loading } = useFetch(`/public/${encodeURIComponent(code)}/verify/${encodeURIComponent(kind)}/${encodeURIComponent(token)}`);
  const what = KIND[kind] || 'Document';
  const ok = data && data.valid;
  return (
    <main className="verify">
      <div className="verify__card" aria-live="polite">
        {loading && !data && !error && <p>Checking...</p>}
        {(error || data) && (
          <>
            <div className={`verify__mark ${ok ? 'verify__mark--ok' : 'verify__mark--bad'}`} aria-hidden="true">{ok ? <Check size={34} /> : <X size={34} />}</div>
            <h1 style={{ fontSize: 20, margin: '0 0 4px' }}>{ok ? `${what} is valid` : error ? `${what} not found` : `${what} is not valid`}</h1>
            {error && <p className="muted">{error.message}</p>}
            {data && !ok && <p className="muted">{data.reason || 'It was cancelled or replaced. Ask the institute to check.'}</p>}
            {data && (
              <dl>
                <dt>Institute</dt><dd>{data.institute}</dd>
                <dt>Name</dt><dd>{data.name}</dd>
                {data.studentCode && <><dt>PRN</dt><dd>{data.studentCode}</dd></>}
                {data.employeeCode && <><dt>Staff code</dt><dd>{data.employeeCode}</dd></>}
                {data.course && <><dt>Class</dt><dd>{data.course}</dd></>}
                {data.exam && <><dt>Exam</dt><dd>{data.exam}</dd></>}
                {data.seatNo && <><dt>Seat number</dt><dd>{data.seatNo}</dd></>}
                {data.validTill && <><dt>Valid till</dt><dd>{fmtDate(data.validTill)}</dd></>}
              </dl>
            )}
          </>
        )}
      </div>
      <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 16 }}>Checked against the institute's records on PlanetU ERP.</p>
    </main>
  );
}
