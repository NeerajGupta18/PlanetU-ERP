import { HttpError } from '../middleware/error.js';
import { getInstitute } from '../db/repo.js';
import { env } from '../config/env.js';
import * as svc from '../services/examForms.service.js';
import { loadBrand } from '../services/pdfBrand.js';
import { streamHallTickets } from '../services/hallTicket.pdf.js';

export const listWindows = async (req, res) => res.json({ windows: await svc.listWindows(), modes: svc.MODE_LABEL });
export const suggestMode = async (req, res) => res.json({ mode: await svc.suggestMode(String(req.query.courseIds || '').split(',')) });
export const createWindow = async (req, res) => res.status(201).json({ window: await svc.createWindow(req.body, req.user) });
export const updateWindow = async (req, res) => res.json({ window: await svc.updateWindow(req.params.id, req.body, req.user) });
export const deleteWindow = async (req, res) => { await svc.deleteWindow(req.params.id, req.user); res.json({ success: true }); };
export const listForms = async (req, res) => res.json(await svc.listForms(req.params.id, req.query));
export const fillOne = async (req, res) => {
  const { studentId, ...body } = req.body || {};
  res.status(201).json({ form: await svc.submitForm(req.params.id, studentId, body, req.user, { byOffice: true, canOverride: !!req.office?.full }) });
};
export const fillAll = async (req, res) => res.json(await svc.fillForAll(req.params.id, req.user));
export const decide = async (req, res) => res.json(await svc.decide(req.params.id, req.body, req.user));
export const schedule = async (req, res) => res.json(await svc.paperSchedule(req.params.id));
export const setSchedule = async (req, res) => res.json(await svc.setPaperSchedule(req.params.id, req.body?.papers, req.user));
export async function exportCsv(req, res) {
  const { filename, csv } = await svc.exportCsv(req.params.id, { status: req.query.status });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
  res.send(`﻿${csv}`);
}

async function sendTickets(req, res, windowId, opts) {
  const data = await svc.hallTicketData(windowId, opts);
  const institute = await getInstitute();
  const brand = await loadBrand(institute);
  await req.tx.commit();
  const one = data.tickets.length === 1 ? `${data.tickets[0].seatNo || data.tickets[0].studentCode}-` : '';
  await streamHallTickets(res, {
    institute, brand, data, verifyBase: `${env.APP_URL}/verify/${req.tenant.code}/hall-ticket`, filename: `${one}hall-ticket${one ? '' : 's'}.pdf`,
  });
}
export const hallTickets = (req, res) => sendTickets(req, res, req.params.id, { formId: req.query.formId });

// Students
export const mine = async (req, res) => res.json(await svc.myExamForms(req.user.studentId));
export const submitMine = async (req, res) => res.status(201).json({ form: await svc.submitForm(req.params.id, req.user.studentId, req.body, req.user) });
export const myHallTicket = (req, res) => {
  if (!req.user.studentId) throw new HttpError(403, 'Only students have hall tickets.');
  return sendTickets(req, res, req.params.id, { studentId: req.user.studentId });
};
