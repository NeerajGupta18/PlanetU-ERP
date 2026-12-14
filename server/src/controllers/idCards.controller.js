import { HttpError } from '../middleware/error.js';
import { getInstitute } from '../db/repo.js';
import { env } from '../config/env.js';
import * as svc from '../services/idCards.service.js';
import { FORMATS, streamCards } from '../services/idcard.service.js';
import { loadBrand } from '../services/pdfBrand.js';

const deskOnly = (req) => Boolean(req.office && !req.office.full && req.office.areas?.students?.scope !== 'all');
const guard = (req) => {
  if (!req.tenant?.modules?.includes('id_cards')) throw new HttpError(403, 'ID cards are not enabled for your institute.');
  if (deskOnly(req)) throw new HttpError(403, 'Your staff role does not include this.');
};
const idList = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

export const holders = async (req, res) => { guard(req); res.json(await svc.listHolders(req.query)); };
export const issue = async (req, res) => { guard(req); res.json(await svc.ensureCards(req.body?.type, req.body?.ids, req.user)); };
export const reissue = async (req, res) => { guard(req); res.status(201).json(await svc.reissue(req.params.type, req.params.id, req.body, req.user)); };
export const cancel = async (req, res) => { guard(req); res.json(await svc.cancelCard(req.params.type, req.params.id, req.body, req.user)); };
export const register = async (req, res) => { guard(req); res.json(await svc.register(req.query)); };
export const setLayout = async (req, res) => { guard(req); res.json(await svc.setCardLayout(req.body?.layout, req.user)); };
export const staffDetails = async (req, res) => { guard(req); res.json({ person: await svc.setEmployeePhoto(req.params.id, req.body, req.user) }); };

/** Shared by every card download: the cards must already be issued (see issue / ensureCards). */
export async function sendCards(req, res, type, ids, format) {
  const cards = await svc.cardsFor(type, ids);
  if (!cards.length) throw new HttpError(404, 'These people have no card yet. Choose "Print cards" on the ID card desk.');
  const institute = await getInstitute();
  const brand = await loadBrand(institute);
  const layout = await svc.cardLayout();
  await req.tx.commit(); // release the database transaction before reading photos and streaming
  const one = cards.length === 1 ? `${cards[0].code}-` : '';
  await streamCards(res, {
    institute, brand, term: req.tenant.terminology, cards, format: FORMATS.includes(format) ? format : 'pvc', layout,
    verifyBase: `${env.APP_URL}/verify/${req.tenant.code}/id-card`, filename: `${one}id-card${one ? '' : 's'}.pdf`,
  });
}

export const print = async (req, res) => {
  guard(req);
  const type = req.query.type === 'employee' ? 'employee' : 'student';
  const ids = idList(req.query.ids);
  if (!ids.length || ids.length > 500) throw new HttpError(400, 'Choose between 1 and 500 people.');
  return sendCards(req, res, type, ids, req.query.format);
};
