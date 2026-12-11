import { useSyncExternalStore } from 'react';
import { MARATHI } from './marathi.js';

/**
 * English or Marathi labels for student and parent screens. The choice is kept on this device (localStorage, wrapped
 * so a blocked storage never breaks the page). L('Pay fees') gives the Marathi label when Marathi is on and a
 * translation exists, else the English text: anything not yet translated simply stays in English.
 */
const KEY = 'erp.lang';
const listeners = new Set();
let current = (() => { try { return localStorage.getItem(KEY) === 'mr' ? 'mr' : 'en'; } catch { return 'en'; } })();

export function setLang(lang) {
  current = lang === 'mr' ? 'mr' : 'en';
  try { localStorage.setItem(KEY, current); } catch { /* the choice lasts for this visit only */ }
  try { document.documentElement.lang = current === 'mr' ? 'mr' : 'en'; } catch { /* no document in tests */ }
  listeners.forEach((fn) => fn());
}

export const getLang = () => current;
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Translates a label, with {n}-style values filled in: tr('{n} to pay', { n: '₹500' }). */
export function tr(text, values, lang = current) {
  let out = lang === 'mr' && MARATHI[text] ? MARATHI[text] : text;
  if (values) for (const [k, v] of Object.entries(values)) out = out.replaceAll(`{${k}}`, v);
  return out;
}

/** { lang, setLang, L } for components. Students and parents only; everyone else always sees English. */
export function useLang(role) {
  const lang = useSyncExternalStore(subscribe, getLang, () => 'en');
  const on = role === 'student' || role === 'parent' ? lang : 'en';
  return { lang: on, setLang, L: (text, values) => tr(text, values, on) };
}
