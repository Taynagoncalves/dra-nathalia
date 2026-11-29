import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { userCol } from '../../lib/firestoreAdmin.js';
import { jobErrorMessage, notifyUser } from '../../lib/notify.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { generateStructured, type ContentPart } from '../client.js';
import { extractSegments } from '../extract.js';
import { AREA_NAME, CATEGORIES, DURATION_MIN, OAB_AREAS, round2 } from './constants.js';
import { assertOwnedUrl, canonicalPiece, type ItemKey, type TrainingItem } from './generate.js';

/**
 * Banco de provas oficiais da 2ª fase: a pessoa baixa no site da FGV o PDF da
 * prova (caderno da sua matéria) e o padrão de resposta, e envia os dois.
 * A IA COPIA o enunciado (sem alterar) e monta o espelho com a pontuação oficial
 * do padrão de resposta. Nada é inventado: se não estiver nos PDFs, não entra.
 */

export const examSchema = z.object({
  area: z.enum(OAB_AREAS),
  examNumber: z.number().int().min(1).max(99),
  year: z.number().int().min(2010).max(2100).nullable().optional(),
  provaUrl: z.string().url(),
  padraoUrl: z.string().url(),
});

const ProvaOut = z.object({
  piece: z.object({ statement: z.string() }).nullable(),
  questions: z.array(z.object({ number: z.number().int(), statement: z.string(), subItems: z.array(z.object({ label: z.string(), prompt: z.string() })) })),
});

const Crit = z.object({ label: z.string(), category: z.enum(CATEGORIES), points: z.number(), expected: z.string() });
const PadraoOut = z.object({
  piece: z.object({ pieceName: z.string(), answerPattern: z.string(), criteria: z.array(Crit) }).nullable(),
  questions: z.array(z.object({ number: z.number().int(), subItems: z.array(z.object({ label: z.string(), criteria: z.array(Crit) })) })),
});

const MAX_BYTES = 15 * 1024 * 1024;

/** Texto do PDF; se for escaneado (pouco texto), manda o próprio PDF para a IA ler. */
async function pdfContent(uid: string, url: string, label: string): Promise<ContentPart> {
  assertOwnedUrl(uid, url);
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(422, `Não consegui baixar ${label} (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new HttpError(422, `${label} passa de 15 MB.`);
  const segments = await extractSegments(buf, 'pdf').catch(() => []);
  const text = segments.map((s) => `[${s.label}] ${s.text}`).join('\n');
  if (text.replace(/\s/g, '').length > 800) return { text: `${label.toUpperCase()} (texto extraído do PDF):\n${text.slice(0, 120_000)}` };
  return { text: '', inline: { mimeType: 'application/pdf', data: buf.toString('base64') } };
}

export async function startOfficialExam(db: Firestore, uid: string, input: z.infer<typeof examSchema>, onFail: () => Promise<void>) {
  assertOwnedUrl(uid, input.provaUrl);
  assertOwnedUrl(uid, input.padraoUrl);
  const ref = userCol(db, uid, 'oabExams').doc();
  const title = `OAB ${input.examNumber}º Exame — ${AREA_NAME[input.area]}`;
  await ref.set({
    area: input.area,
    examNumber: input.examNumber,
    year: input.year ?? null,
    title,
    provaUrl: input.provaUrl,
    padraoUrl: input.padraoUrl,
    items: [],
    status: 'processando',
    jobStartedAt: Date.now(),
    createdAt: FieldValue.serverTimestamp(),
  });

  const run = async () => {
    const [prova, padrao] = await Promise.all([pdfContent(uid, input.provaUrl, 'a prova'), pdfContent(uid, input.padraoUrl, 'o padrão de resposta')]);
    const p = await generateStructured({
      schema: ProvaOut,
      system: `Você recebe a prova da 2ª fase da OAB (FGV) de ${AREA_NAME[input.area]}. Separe a peça profissional e as questões discursivas.
- COPIE O TEXTO LITERALMENTE: não resuma, não reescreva, não corrija o conteúdo. Só junte linhas quebradas pelo PDF e retire cabeçalhos/rodapés/números de página.
- piece.statement: o enunciado completo da peça profissional (ou null se não houver).
- questions: cada questão com number, statement (o caso) e subItems (A, B…) com o texto literal de cada pergunta.`,
      effort: 'low',
      maxTokens: 24000,
      content: [prova],
    });
    const g = await generateStructured({
      schema: PadraoOut,
      system: `Você recebe o PADRÃO DE RESPOSTA oficial da FGV (2ª fase da OAB, ${AREA_NAME[input.area]}). Transforme-o em espelho de correção, sem inventar nada.
- piece.pieceName: a peça indicada no padrão. piece.answerPattern: o texto do gabarito comentado da peça (resumo fiel, até 400 palavras).
- piece.criteria e questions[].subItems[].criteria: um critério por linha da tabela de "distribuição dos pontos", com label (o item avaliado), points (o valor máximo OFICIAL daquele item, em número; se houver faixas como "0,00/0,10/0,20", use o maior), expected (o que o padrão exige naquele item, literal ou fiel) e category (a categoria que melhor descreve o item).
- Use somente o que está no padrão de resposta. Se uma questão ou item não estiver no padrão, deixe de fora.`,
      effort: 'low',
      maxTokens: 24000,
      content: [padrao],
    });

    const items: TrainingItem[] = [];
    const keys: ItemKey[] = [];
    if (p.piece && g.piece) {
      const crit = g.piece.criteria.map((c, i) => ({ id: `P${i + 1}`, label: c.label.trim(), category: c.category, points: round2(Math.max(0, c.points)), expected: c.expected.trim() }));
      items.push({ kind: 'peca', number: 0, title: 'Peça profissional', statement: p.piece.statement.trim(), maxPoints: round2(crit.reduce((s, c) => s + c.points, 0)), subItems: [] });
      keys.push({ pieceName: canonicalPiece(input.area, g.piece.pieceName), criteria: crit, modelOutline: g.piece.answerPattern, hint: '', subItems: [] });
    }
    for (const q of p.questions) {
      const gq = g.questions.find((x) => x.number === q.number);
      if (!gq) continue;
      const subs = q.subItems
        .map((s) => {
          const gs = gq.subItems.find((x) => x.label.trim().toUpperCase().startsWith(s.label.trim().toUpperCase().slice(0, 1)));
          if (!gs || !gs.criteria.length) return null;
          const label = s.label.trim().toUpperCase().slice(0, 1);
          const criteria = gs.criteria.map((c, i) => ({ id: `Q${q.number}${label}${i + 1}`, label: c.label.trim(), category: c.category, points: round2(Math.max(0, c.points)), expected: c.expected.trim() }));
          return { label, prompt: s.prompt.trim(), points: round2(criteria.reduce((t, c) => t + c.points, 0)), criteria };
        })
        .filter((x): x is NonNullable<typeof x> => !!x);
      if (!subs.length) continue;
      items.push({ kind: 'questao', number: q.number, title: `Questão ${q.number}`, statement: q.statement.trim(), maxPoints: round2(subs.reduce((t, s) => t + s.points, 0)), subItems: subs.map(({ label, prompt, points }) => ({ label, prompt, points })) });
      keys.push({ pieceName: null, criteria: [], modelOutline: '', hint: '', subItems: subs.map(({ label, criteria }) => ({ label, criteria })) });
    }
    if (!items.length) throw new HttpError(422, 'Não consegui casar a prova com o padrão de resposta. Confira se os dois PDFs são da mesma matéria e do mesmo exame.');
    const batch = db.batch();
    batch.set(userCol(db, uid, 'oabKeys').doc(`exam_${ref.id}`), { items: keys, source: 'oficial', createdAt: FieldValue.serverTimestamp() });
    batch.update(ref, { items, status: 'pronto', pieces: items.filter((i) => i.kind === 'peca').length, questions: items.filter((i) => i.kind === 'questao').length });
    await batch.commit();
    return items.length;
  };

  run()
    .then((n) => notifyUser(db, uid, { title: 'Prova oficial pronta para treinar', body: `${title}: ${n} itens com o espelho oficial.`, url: '/simulador/oab/provas', tag: `oabexam-${ref.id}` }))
    .catch(async (err) => {
      const error = jobErrorMessage(err, 'Não foi possível ler a prova.');
      await ref.update({ status: 'erro', error }).catch(() => {});
      await onFail().catch(() => {});
      await notifyUser(db, uid, { title: 'A prova não foi importada', body: error, url: '/simulador/oab/provas', tag: `oabexam-${ref.id}` });
    });
  return ref.id;
}

export const trainOfficialSchema = z.object({
  part: z.enum(['completa', 'peca', 'questao']),
  questionNumber: z.number().int().optional(),
  timer: z.boolean().default(false),
});

/** Começa um treino com a prova oficial (inteira, só a peça ou uma questão). Não usa a IA. */
export async function trainFromOfficial(db: Firestore, uid: string, examId: string, input: z.infer<typeof trainOfficialSchema>) {
  const exam = await userCol(db, uid, 'oabExams').doc(examId).get();
  if (!exam.exists || exam.get('status') !== 'pronto') throw new HttpError(404, 'Prova não encontrada ou ainda não pronta.');
  const key = await userCol(db, uid, 'oabKeys').doc(`exam_${examId}`).get();
  const allItems = exam.get('items') as TrainingItem[];
  const allKeys = key.get('items') as ItemKey[];
  const pick = allItems
    .map((item, i) => ({ item, key: allKeys[i]! }))
    .filter(({ item }) => (input.part === 'completa' ? true : input.part === 'peca' ? item.kind === 'peca' : item.kind === 'questao' && item.number === input.questionNumber));
  if (!pick.length) throw new HttpError(404, 'Esta parte não existe nesta prova.');
  const kind = input.part === 'completa' ? 'completa' : input.part === 'peca' ? 'peca' : 'discursivas';
  const ref = userCol(db, uid, 'oabTrainings').doc();
  const items = pick.map((x) => x.item);
  const batch = db.batch();
  batch.set(userCol(db, uid, 'oabKeys').doc(ref.id), { items: pick.map((x) => x.key), source: 'oficial', examId, createdAt: FieldValue.serverTimestamp() });
  batch.set(ref, {
    mode: 'oficial',
    source: 'oficial',
    examId,
    examLabel: exam.get('title'),
    area: exam.get('area'),
    kind,
    difficulty: 'fgv',
    timer: input.timer,
    durationMin: kind === 'completa' ? DURATION_MIN.completa : kind === 'peca' ? DURATION_MIN.peca : DURATION_MIN.discursivas,
    hints: false,
    hintsUsed: [],
    title: input.part === 'completa' ? exam.get('title') : input.part === 'peca' ? `${exam.get('title')} — Peça` : `${exam.get('title')} — Questão ${input.questionNumber}`,
    items,
    maxTotal: round2(items.reduce((s, i) => s + i.maxPoints, 0)),
    answers: {},
    status: 'pronto',
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return ref.id;
}
