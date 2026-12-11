import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/**
 * A row of big, plain buttons: one per desk (office) or one per everyday job (student, parent).
 * Each says what it is, one number or line that matters today, and opens the right page.
 * Items set `href` instead of `to` for a file download (an ID card PDF).
 */
export default function DeskStrip({ items, label = 'Your desks today' }) {
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <nav className="desks" aria-label={label}>
      {shown.map((d) => {
        const Icon = d.icon;
        const body = (
          <>
            <span className={`desk__icon desk__icon--${d.tone || 'brand'}`} aria-hidden="true"><Icon size={22} /></span>
            <span className="desk__text">
              <strong>{d.title}</strong>
              {d.line && <span className="desk__line">{d.line}</span>}
            </span>
            <ChevronRight size={18} className="desk__go" aria-hidden="true" />
          </>
        );
        return d.href
          ? <a key={d.title} className="desk" href={d.href} target="_blank" rel="noreferrer">{body}</a>
          : <Link key={d.title} className="desk" to={d.to}>{body}</Link>;
      })}
    </nav>
  );
}
