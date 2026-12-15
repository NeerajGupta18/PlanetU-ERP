/**
 * A college's own sign-in page (for example /vidya-bhavan or /pravara): its name, crest and colour, the institute code filled in,
 * and, only while its sample data is switched on, the one-click demo sign-ins. Offered only to institutes that have a
 * ready-made profile (config/collegePresets.js); every other code answers "not found".
 */
import { q, withTx } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { presetFor } from '../config/collegePresets.js';
import { logoOf, readSetup } from '../services/setup.service.js';
import { demoLogins } from '../services/preset.service.js';

async function tenantOf(code) {
  const c = String(code || '').trim().toLowerCase();
  const p = presetFor(c);
  if (!p) throw new HttpError(404, 'No college page with that name.');
  const t = await withTx({ platform: true }, async () => (await q("select id, code, name from tenants where code = $1 and status = 'active'", [c])).rows[0]);
  if (!t) throw new HttpError(404, 'No college page with that name.');
  return { t, p };
}

export async function collegePage(req, res) {
  const { t, p } = await tenantOf(req.params.code);
  const out = await withTx({ tenantId: t.id }, async () => {
    const s = await readSetup();
    const { rows: [inst] } = await q('select name, tagline, city from institute_profiles');
    const applied = s.preset?.key === p.key;
    const sample = applied && s.sampleData === true;
    let logins = [];
    if (sample) {
      // Only the sign-ins that really exist right now (the demo admin may have removed some)
      const { rows } = await q('select lower(login_id) as id from users where login_id ilike $1', ['SAMPLE-%']);
      const have = new Set(rows.map((r) => r.id));
      logins = demoLogins(p).filter((l) => have.has(l.id.toLowerCase()));
    }
    return {
      code: t.code, name: inst?.name || t.name, tagline: inst?.tagline || '', city: inst?.city || '',
      color: s.brandColor || p.brandColor, logo: Boolean(s.logo?.data), logoVersion: s.logo?.version || null,
      demo: logins.length ? { logins, note: 'Everything here is made-up sample data for a demo.' } : null,
    };
  });
  res.set('Cache-Control', 'no-store');
  res.json(out);
}

export async function collegeLogo(req, res) {
  const { t } = await tenantOf(req.params.code);
  const logo = await withTx({ tenantId: t.id }, () => logoOf());
  if (!logo) throw new HttpError(404, 'No logo.');
  res.set({ 'Content-Type': logo.type || 'image/png', 'Cache-Control': 'public, max-age=3600' });
  res.send(logo.bytes);
}
