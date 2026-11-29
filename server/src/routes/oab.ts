import { Router } from 'express';
import { z } from 'zod';
import { startOabCorrection, submitSchema } from '../ai/oab/correct.js';
import { deleteExam, deleteTraining, trainingHint, transcribeAnswer, transcribeSchema } from '../ai/oab/extras.js';
import { createSchema, startTraining } from '../ai/oab/generate.js';
import { examSchema, startOfficialExam, trainFromOfficial, trainOfficialSchema } from '../ai/oab/official.js';
import { requireDb } from '../lib/firestoreAdmin.js';
import { rateLimitOrThrow } from '../lib/rateLimit.js';
import { startWithCredit, withCredit } from './ai.js';

/** 2ª fase da OAB: treinos, correção pontuada, provas oficiais, transcrição e dicas. */
export const oabRouter = Router();

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'ID inválido');

/** POST /api/oab/trainings — monta um exercício (em segundo plano). */
oabRouter.post('/trainings', async (req, res) => {
  const body = createSchema.parse(req.body);
  const trainingId = await startWithCredit(req.uid!, 'oab_treino', (refund) => startTraining(requireDb(), req.uid!, body, refund));
  res.status(202).json({ id: trainingId });
});

/** POST /api/oab/trainings/:id/submit — finaliza e envia para a correção (em segundo plano). */
oabRouter.post('/trainings/:id/submit', async (req, res) => {
  const trainingId = id.parse(req.params.id);
  const { timeSpentSec } = submitSchema.parse(req.body ?? {});
  await startWithCredit(req.uid!, 'oab_correcao', (refund) => startOabCorrection(requireDb(), req.uid!, trainingId, timeSpentSec, refund));
  res.status(202).json({ ok: true });
});

/** POST /api/oab/trainings/:id/hint — dica de um item (só em treinos com dicas). */
oabRouter.post('/trainings/:id/hint', async (req, res) => {
  const trainingId = id.parse(req.params.id);
  const { index } = z.object({ index: z.number().int().min(0).max(20) }).parse(req.body);
  res.json(await trainingHint(requireDb(), req.uid!, trainingId, index));
});

/** DELETE /api/oab/trainings/:id */
oabRouter.delete('/trainings/:id', async (req, res) => {
  await deleteTraining(requireDb(), req.uid!, id.parse(req.params.id));
  res.json({ ok: true });
});

/** POST /api/oab/transcribe — foto ou PDF de resposta manuscrita → texto. */
oabRouter.post('/transcribe', async (req, res) => {
  const body = transcribeSchema.parse(req.body);
  rateLimitOrThrow(`oab-transcribe:${req.uid}`, 30, 3600_000, 'Muitas transcrições na última hora. Espere um pouco.');
  res.json(await withCredit(req.uid!, 'oab_transcricao', () => transcribeAnswer(req.uid!, body)));
});

/** POST /api/oab/exams — importa uma prova oficial (PDF da prova + padrão de resposta), em segundo plano. */
oabRouter.post('/exams', async (req, res) => {
  const body = examSchema.parse(req.body);
  const examId = await startWithCredit(req.uid!, 'oab_prova', (refund) => startOfficialExam(requireDb(), req.uid!, body, refund));
  res.status(202).json({ id: examId });
});

/** POST /api/oab/exams/:id/train — começa um treino com a prova oficial (não usa a IA). */
oabRouter.post('/exams/:id/train', async (req, res) => {
  const examId = id.parse(req.params.id);
  const body = trainOfficialSchema.parse(req.body);
  res.status(201).json({ id: await trainFromOfficial(requireDb(), req.uid!, examId, body) });
});

/** DELETE /api/oab/exams/:id */
oabRouter.delete('/exams/:id', async (req, res) => {
  await deleteExam(requireDb(), req.uid!, id.parse(req.params.id));
  res.json({ ok: true });
});
