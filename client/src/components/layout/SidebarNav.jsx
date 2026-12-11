import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import { onPage } from '../../hooks/useNav.js';

// Every group starts closed at each sign-in, so the menu looks clean. What the user opens is remembered only for this
// visit (session storage, which sign-in and sign-out wipe), so it survives moving between pages and a reload.
const OPEN = 'erp.navgroups.open';
const read = () => { try { return JSON.parse(sessionStorage.getItem(OPEN) || '[]'); } catch { return []; } };
const write = (list) => { try { sessionStorage.setItem(OPEN, JSON.stringify(list)); } catch { /* storage unavailable */ } };
// The old device-wide memory of open and closed groups is no longer used
try { ['erp.navgroups', 'erp.navgroups.opened'].forEach((k) => localStorage.removeItem(k)); } catch { /* storage unavailable */ }

const Link = ({ item, counts }) => {
  const Icon = item.icon;
  const { pathname } = useLocation();
  const active = (item.match || [item.to]).some((to) => onPage(pathname, to));
  const n = item.badge ? Number(counts?.[item.badge] || 0) : 0;
  return (
    <NavLink to={item.to} className={() => `navlink ${active ? 'is-active' : ''}`} title={item.text} aria-current={active ? 'page' : undefined}>
      <Icon size={18} /><span>{item.text}</span>
      {n > 0 && <b className="navlink__badge" aria-label={`${n} waiting`}>{n > 99 ? '99+' : n}</b>}
    </NavLink>
  );
};

/** Grouped, collapsible sidebar links with a filter box. Groups start closed; the group holding the current page opens. */
export default function SidebarNav({ tree, flat, counts }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(read);
  const [query, setQuery] = useState('');

  const activeGroup = useMemo(() => flat.find((i) => onPage(pathname, i.to))?.group || null, [flat, pathname]);

  // Opening a page inside a group opens that group, so the user can see where they are
  useEffect(() => {
    if (activeGroup && !open.includes(activeGroup)) setOpen((o) => { const next = [...o, activeGroup]; write(next); return next; });
    // only when the page changes, not when the user closes the group they are in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup]);

  const toggle = (g) => setOpen((o) => {
    const next = o.includes(g) ? o.filter((x) => x !== g) : [...o, g];
    write(next);
    return next;
  });
  // Every group not opened during this visit counts as closed
  const closed = tree.filter((e) => e.group && !open.includes(e.group)).map((e) => e.group);

  const q = query.trim().toLowerCase();
  const hasGroups = tree.some((e) => e.group);

  return (
    <>
      {hasGroups && (
        <div className="sidebar__search">
          <Search size={14} />
          <input
            type="search" placeholder="Filter menu..." value={query} onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter menu"
          />
        </div>
      )}
      <nav className="sidebar__nav">
        {q ? (
          (() => {
            const hits = flat.filter((i) => `${i.text} ${i.parent || ''} ${i.group || ''}`.toLowerCase().includes(q));
            return hits.length ? hits.map((i) => <Link key={i.to} item={i} counts={counts} />) : <p className="sidebar__none">No menu item matches.</p>;
          })()
        ) : tree.map((entry) => {
          if (!entry.group) return <Link key={entry.to} item={entry} counts={counts} />;
          const open = !closed.includes(entry.group);
          const GIcon = entry.icon;
          return (
            <div key={entry.group} className={`navgroup ${open ? 'is-open' : ''}`}>
              <button type="button" className="navgroup__head" onClick={() => toggle(entry.group)} aria-expanded={open}>
                <GIcon size={16} /><span>{entry.group}</span><ChevronDown size={14} className="navgroup__chev" />
              </button>
              <div className="navgroup__items">{entry.items.map((i) => <Link key={i.to} item={i} counts={counts} />)}</div>
            </div>
          );
        })}
      </nav>
    </>
  );
}
