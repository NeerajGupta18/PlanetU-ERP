/**
 * Public check pages behind the QR codes on printed papers (hall tickets; ID cards in Phase 6). Anyone may scan, so they
 * answer only "is this real" with a first name and initials: never phone, email, address or marks.
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { q, withTx } from '../db/pool.js';
import { HttpError } from '../middleware/error.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { verifyHallTicket } from '../services/examForms.service.js';
import { verifyCard } from '../services/idCards.service.js';

const router = Router({ mergeParams: true });
router.use(rateLimit({
  windowMs: 60 * 1000, limit: () => Number(process.env.VERIFY_PER_MINUTE || 30), standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many checks. Please wait a minute.' },
}));

const KINDS = { 'hall-ticket': verifyHallTicket, 'id-card': verifyCard };

router.get('/:kind/:token', asyncHandler(async (req, res) => {
  const fn = KINDS[req.params.kind];
  if (!fn) throw new HttpError(404, 'Not found.');
  const code = String(req.params.code || '').toLowerCase();
  const t = await withTx({ platform: true }, async () => (await q("select id, name from tenants where code = $1 and status = 'active'", [code])).rows[0]);
  if (!t) throw new HttpError(404, 'This code was not issued by an institute on PlanetU.');
  const r = await withTx({ tenantId: t.id }, () => fn(req.params.token));
  if (!r) throw new HttpError(404, 'This code was not issued by the institute. Ask the exam cell or office to check.');
  res.json({ institute: t.name, ...r });
}));

export default router;
