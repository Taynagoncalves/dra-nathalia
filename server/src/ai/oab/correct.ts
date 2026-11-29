import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { userCol } from '../../lib/firestoreAdmin.js';
import { jobErrorMessage, notifyUser } from '../../lib/notify.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { generateStructured } from '../client.js';
import { AREA_NAME, LEGAL_RULES, round2, type OabArea } from './constants.js';
import type { Criterion, ItemKey, TrainingItem } from './generate.js';

/**
 * Correção pontuada no padrão da FGV: compara a resposta com o espelho
 * (oficial, quando a prova é oficial; próprio, quando o exercício foi criado
 * pela IA) e dá a nota de cada critério. Roda em segundo plano.
 */

const STALE_MS = 10 * 60_000;
const DEFAULT_CUTOFF = 6;

const Result = z.object({
  pieceIdentified: z.string().nullable(),
  results: z.array(z.object({ id: z.string(), score: z.number(), studentExcerpt: z.string(), analysis: z.string() })),
  comment: z.string(),
});

const CORRECTOR = (official: boolean) => `Você é corretor(a) experiente da 2ª fase da OAB (FGV). Corrija a resposta do(a) examinando(a) critério a critério, comparando com o espelho de correção ${
  official ? 'OFICIAL (padrão de resposta publicado pela FGV para esta prova)' : 'criado para este exercício (inspirado no padrão FGV; não é um critério oficial da FGV)'
}.

${LEGAL_RULES}

Como corrigir (obrigatório):
1. Avalie juridicamente a resposta e compare com o "expected" de cada critério.
2. Para cada critério, dê score entre 0 e o valor do critério. Pontuação parcial quando o conteúdo exigido estiver só em parte (ex.: indicou o órgão, mas sem o fundamento).
3. NÃO dê pontos por argumentos que não tenham relação com o critério avaliado.
4. NÃO retire pontos só porque a redação é diferente da resposta esperada: aceite sinônimos e outras fundamentações tecnicamente adequadas que atendam ao critério.
5. Diferencie erro jurídico de mera diferença de redação.
6. studentExcerpt: o trecho (curto, literal) da resposta que corresponde ao critério; "" se não houver.
7. analysis: 1 a 3 frases dizendo por que ganhou ou perdeu ponto e, se perdeu, o que faltou.
8. Se houver controvérsia jurídica relevante no ponto, diga isso na analysis e não penalize uma posição defensável.
9. pieceIdentified: qual peça o(a) examinando(a) fez (pelo conteúdo), ou null em questões discursivas.
10. Na FGV, peça inadequada (erro grosseiro de identificação) zera a peça: se a peça feita não for a cabível nem uma fungível aceita, dê 0 em todos os critérios da peça e explique.
11. comment: 2 a 4 frases com a visão geral do item.
Devolva um resultado para CADA id do espelho.`;

const statusOf = (score: number, max: number) => (score >= max - 0.001 ? 'total' : score <= 0.001 ? 'zero' : 'parcial');
const clampScore = (n: number, max: number) => round2(Math.max(0, Math.min(max, Math.round((Number.isFinite(n) ? n : 0) / 0.05) * 0.05)));

interface Answer {
  text?: string;
}

async function correctItem(area: OabArea, item: TrainingItem, key: ItemKey, answers: Record<string, Answer>, index: number, official: boolean) {
  const isQuestion = item.kind === 'questao';
  const criteria: (Criterion & { subItem: string | null })[] = isQuestion
    ? key.subItems.flatMap((s) => s.criteria.map((c) => ({ ...c, subItem: s.label })))
    : key.criteria.map((c) => ({ ...c, subItem: null }));
  const answerText = isQuestion
    ? item.subItems.map((s) => `ITEM ${s.label}) ${answers[`${index}${s.label}`]?.text?.trim() || '(em branco)'}`).join('\n\n')
    : answers[String(index)]?.text?.trim() ?? '';
  const blank = isQuestion ? item.subItems.every((s) => !answers[`${index}${s.label}`]?.text?.trim()) : !answerText;

  let r: z.infer<typeof Result> = { pieceIdentified: null, results: [], comment: 'Resposta em branco.' };
  if (!blank) {
    r = await generateStructured({
      schema: Result,
      system: CORRECTOR(official),
      effort: 'high',
      maxTokens: 12000,
      content: [
        {
          text: [
            `Matéria: ${AREA_NAME[area]}.`,
            `ENUNCIADO (${item.kind === 'peca' ? 'peça profissional' : item.kind === 'identificacao' ? 'identificação de peça' : `questão ${item.number}`}):\n${item.statement}`,
            isQuestion ? item.subItems.map((s) => `Item ${s.label} (${s.points.toFixed(2)}): ${s.prompt}`).join('\n') : '',
            key.pieceName ? `PEÇA CABÍVEL (do espelho): ${key.pieceName}` : '',
            `ESPELHO DE CORREÇÃO:\n${criteria.map((c) => `[${c.id}]${c.subItem ? ` (item ${c.subItem})` : ''} ${c.label} — vale ${c.points.toFixed(2)}\n   Esperado: ${c.expected}`).join('\n')}`,
            `RESPOSTA DO(A) EXAMINANDO(A):\n${answerText.slice(0, 40_000)}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
    });
  }
  const byId = new Map(r.results.map((x) => [x.id.trim(), x]));
  const out = criteria.map((c) => {
    const got = blank ? undefined : byId.get(c.id);
    const score = clampScore(got?.score ?? 0, c.points);
    return {
      id: c.id,
      label: c.label,
      category: c.category,
      subItem: c.subItem,
      max: c.points,
      score,
      status: statusOf(score, c.points),
      expected: c.expected,
      studentExcerpt: got?.studentExcerpt ?? '',
      analysis: got?.analysis ?? (blank ? 'Não respondido.' : 'O corretor não encontrou este ponto na resposta.'),
    };
  });
  const score = round2(out.reduce((s, c) => s + c.score, 0));
  return {
    index,
    kind: item.kind,
    number: item.number,
    title: item.title,
    max: item.maxPoints,
    score,
    pieceExpected: key.pieceName,
    pieceIdentified: r.pieceIdentified,
    comment: r.comment,
    modelOutline: key.modelOutline,
    criteria: out,
  };
}

export const submitSchema = z.object({ timeSpentSec: z.number().int().min(0).max(24 * 3600).default(0) });

export async function startOabCorrection(db: Firestore, uid: string, trainingId: string, timeSpentSec: number, onFail: () => Promise<void>) {
  const ref = userCol(db, uid, 'oabTrainings').doc(trainingId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, 'Treino não encontrado.');
  const t = snap.data()!;
  if (t.status === 'corrigida') throw new HttpError(409, 'Este treino já foi corrigido.');
  if (t.status === 'gerando' || t.status === 'erro') throw new HttpError(409, 'Este exercício não ficou pronto.');
  if (t.status === 'corrigindo' && Date.now() - Number(t.jobStartedAt ?? 0) < STALE_MS) throw new HttpError(409, 'A correção já está em andamento.');
  const answers = (t.answers ?? {}) as Record<string, Answer>;
  if (!Object.values(answers).some((a) => a?.text?.trim())) throw new HttpError(422, 'Escreva (ou anexe e transcreva) pelo menos uma resposta antes de enviar.');

  await ref.update({ status: 'corrigindo', jobStartedAt: Date.now(), correctionError: FieldValue.delete(), timeSpentSec, submittedAt: FieldValue.serverTimestamp() });

  const run = async () => {
    const keySnap = await userCol(db, uid, 'oabKeys').doc(trainingId).get();
    if (!keySnap.exists) throw new HttpError(500, 'O espelho deste exercício não foi encontrado.');
    const keys = keySnap.get('items') as ItemKey[];
    const official = keySnap.get('source') === 'oficial';
    const items = t.items as TrainingItem[];
    // até 2 correções ao mesmo tempo (a peça é a mais demorada)
    const results: Awaited<ReturnType<typeof correctItem>>[] = new Array(items.length);
    let next = 0;
    await Promise.all(
      [0, 1].map(async () => {
        while (next < items.length) {
          const i = next++;
          results[i] = await correctItem(t.area, items[i]!, keys[i]!, answers, i, official);
        }
      }),
    );
    const total = round2(results.reduce((s, r) => s + r.score, 0));
    const maxTotal = round2(results.reduce((s, r) => s + r.max, 0));
    const score10 = maxTotal ? round2((total / maxTotal) * 10) : 0;
    const user = await db.collection('users').doc(uid).get();
    const cutoff = Number(user.get('settings.oabCutoff') ?? DEFAULT_CUTOFF) || DEFAULT_CUTOFF;
    const pieceKey = keys.find((k) => k.pieceName)?.pieceName ?? null;
    const correction = { items: results, total, maxTotal, score10, cutoff, passed: t.kind === 'completa' ? total >= cutoff : null, official };
    await ref.update({ status: 'corrigida', correction, score10, pieceName: pieceKey, finishedAt: FieldValue.serverTimestamp() });
    return { total, maxTotal };
  };

  const url = `/simulador/oab/treinos/${trainingId}`;
  const fmt = (n: number) => n.toFixed(2).replace('.', ',');
  run()
    .then(({ total, maxTotal }) => notifyUser(db, uid, { title: `Correção pronta: ${fmt(total)} / ${fmt(maxTotal)}`, body: `${t.title}. Veja os pontos de cada critério e o espelho.`, url, tag: `oab-${trainingId}` }))
    .catch(async (err) => {
      const error = jobErrorMessage(err, 'Não foi possível corrigir agora.');
      await ref.update({ status: 'pronto', correctionError: error }).catch(() => {});
      await onFail().catch(() => {});
      await notifyUser(db, uid, { title: 'A correção não terminou', body: `${error} Suas respostas continuam salvas.`, url, tag: `oab-${trainingId}` });
    });
}
