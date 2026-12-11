/**
 * PlanetU College, Phase 6: Marathi labels for students and parents - run with `npm test`.
 * Every Marathi label must keep the same {placeholders} as its English key (so an amount or date is never lost),
 * untranslated text falls back to English, and staff screens are never switched.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const { MARATHI } = await import('../../client/src/i18n/marathi.js');
const { tr } = await import('../../client/src/i18n/lang.js');

const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('Marathi labels', () => {
  it('keeps every placeholder of the English text', () => {
    for (const [en, mr] of Object.entries(MARATHI)) assert.equal(holes(mr), holes(en), `"${en}"`);
  });
  it('every label is actually in Marathi (Devanagari) and not empty', () => {
    for (const [en, mr] of Object.entries(MARATHI)) assert.match(mr, /[ऀ-ॿ]/, `"${en}" has no Marathi text`);
  });
  it('translates with values and falls back to English', () => {
    assert.equal(tr('{n} to pay', { n: '₹500' }, 'mr'), '₹500 भरायचे बाकी');
    assert.equal(tr('{n} to pay', { n: '₹500' }, 'en'), '₹500 to pay');
    assert.equal(tr('A sentence nobody translated', null, 'mr'), 'A sentence nobody translated');
  });
  it('covers the student and parent menu', async () => {
    const { MENU_TREE } = await import('../../client/src/config/menu.config.js');
    const labels = (entries) => entries.flatMap((e) => [e.group, e.label, ...(e.items ? labels(e.items) : []), ...(e.sections ? labels(e.sections) : [])]).filter(Boolean);
    for (const role of ['student', 'parent']) {
      const missing = labels(MENU_TREE[role]).filter((l) => !MARATHI[l]);
      assert.deepEqual(missing, [], `${role} menu labels without Marathi`);
    }
  });
});
