import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { userCol } from '../lib/firestoreAdmin.js';
import { jobErrorMessage, notifyUser } from '../lib/notify.js';
import { HttpError } from '../middleware/errorHandler.js';
import { BOARDS } from './boards.js';
import { DIFFICULTIES, generateQuiz, QUESTION_TYPES, quizRequestSchema, type QuizItem } from './quiz.js';

/**
 * "Gerar questões com IA" no banco de questões: usa o mesmo gerador dos quizzes
 * (gabarito comentado, explicação de cada alternativa, trecho de origem) e salva
 * as questões direto no banco. Roda em segundo plano; o andamento fica em
 * questionImports/{id} (origin "ia"), como a importação de provas.
 */

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

export const generateSchema = z.object({
  source: quizRequestSchema.shape.source,
  config: z.object({
    count: z.number().int().min(1).max(30),
    types: z.array(z.enum(QUESTION_TYPES)).min(1),
    difficulty: z.enum(DIFFICULTIES),
    focus: z.enum(['geral', 'artigos', 'jurisprudencia', 'conceitos']).default('geral'),
    board: z.enum(BOARDS).nullable().optional(),
  }),
});

/** Item do quiz → questão do banco (o banco não tem "lacunas": vira múltipla escolha com o _____). */
export function toBankQuestion(it: QuizItem, subjectId: string, importId: string) {
  const optionNotes = it.optionExplanations.map((e, i) => `${LETTERS[i]}) ${e}`).join('\n');
  const source = it.sourceQuote ? `Fonte: “${it.sourceQuote}” (${it.sourceMaterialTitle ?? ''}${it.sourcePage ? `, p. ${it.sourcePage}` : ''})` : '';
  return {
    subjectId,
    topicId: it.topicId,
    statement: it.statement,
    type: it.type === 'lacunas' ? 'multipla' : it.type,
    options: it.options,
    correctAnswer: it.correctAnswer,
    explanation: [it.explanation, optionNotes, source].filter(Boolean).join('\n\n'),
    explanationByAi: true,
    source: 'ia',
    externalUrl: '',
    difficulty: it.difficulty,
    importId,
  };
}

export async function startQuestionGeneration(db: Firestore, uid: string, input: z.infer<typeof generateSchema>, onFail: () => Promise<void>) {
  const subject = await userCol(db, uid, 'subjects').doc(input.source.subjectId).get();
  if (!subject.exists) throw new HttpError(404, 'Matéria não encontrada.');
  const ref = userCol(db, uid, 'questionImports').doc();
  const title = input.source.type === 'tema' ? `Questões com IA: ${input.source.theme}` : `Questões com IA: ${subject.get('name')}`;
  await ref.set({
    origin: 'ia',
    subjectId: input.source.subjectId,
    materialId: null,
    title,
    status: 'processando',
    progress: { done: 0, total: 1 },
    meta: { board: null, year: null, institution: null, role: null },
    questions: [],
    jobStartedAt: Date.now(),
    createdAt: FieldValue.serverTimestamp(),
  });

  const run = async () => {
    const r = await generateQuiz(db, uid, { source: input.source, config: { ...input.config, mode: 'treino', timerSec: null } });
    const batch = db.batch();
    for (const it of r.items) batch.set(userCol(db, uid, 'questions').doc(), { ...toBankQuestion(it, input.source.subjectId, ref.id), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    batch.update(ref, { status: 'salvo', savedCount: r.items.length, progress: { done: 1, total: 1 }, title: r.title ? `Questões com IA: ${r.title}` : title });
    await batch.commit();
    return r.items.length;
  };

  run()
    .then((n) => notifyUser(db, uid, { title: `${n} questões novas no seu banco`, body: `${title}. Já dá para resolver.`, url: '/questoes', tag: `gen-${ref.id}` }))
    .catch(async (err) => {
      const error = jobErrorMessage(err, 'Não foi possível gerar as questões.');
      await ref.update({ status: 'erro', error }).catch(() => {});
      await onFail().catch(() => {});
      await notifyUser(db, uid, { title: 'As questões não foram geradas', body: error, url: '/questoes', tag: `gen-${ref.id}` });
    });
  return ref.id;
}
