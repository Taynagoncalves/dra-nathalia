import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { userCol } from '../../lib/firestoreAdmin.js';
import { jobErrorMessage, notifyUser } from '../../lib/notify.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { generateStructured } from '../client.js';
import {
  AREA_NAME,
  CATEGORIES,
  CATEGORY_TEXT,
  DIFFICULTIES,
  DIFFICULTY_TEXT,
  DURATION_MIN,
  IDENTIFICATION_POINTS,
  LEGAL_RULES,
  MODES,
  OAB_AREAS,
  PIECE_POINTS,
  PIECES,
  QUESTION_POINTS,
  round2,
  type Category,
  type OabArea,
} from './constants.js';

/**
 * Geração dos exercícios da 2ª fase (simulado da IA, treino de peça,
 * discursivas, identificação de peça e prova completa).
 * O espelho de correção é criado JUNTO e ANTES do enunciado ser mostrado,
 * e fica em oabKeys/{id} (só o server lê). O aluno vê só o caso.
 */

export const KINDS = ['peca', 'discursivas', 'completa', 'identificacao'] as const;
export type Kind = (typeof KINDS)[number];

export const createSchema = z.object({
  mode: z.enum(MODES).exclude(['oficial']),
  area: z.enum(OAB_AREAS),
  kind: z.enum(KINDS),
  difficulty: z.enum(DIFFICULTIES),
  timer: z.boolean().default(false),
  hints: z.boolean().default(false),
  /** treino de peça: uma peça específica (senão a IA escolhe) */
  piece: z.string().max(120).nullable().optional(),
  /** discursivas: quantas questões (1 a 4) */
  questions: z.number().int().min(1).max(4).default(4),
  /** treino inteligente: no que focar e por quê */
  focus: z.enum(CATEGORIES).nullable().optional(),
  reason: z.string().max(400).nullable().optional(),
});
export type CreateInput = z.infer<typeof createSchema>;

/* ── Formatos pedidos à IA ──────────────────────────────────────── */

const CriterionOut = z.object({ label: z.string(), category: z.enum(CATEGORIES), points: z.number(), expected: z.string() });

const PieceOut = z.object({
  pieceName: z.string(),
  criteria: z.array(CriterionOut),
  modelOutline: z.string(),
  hint: z.string(),
  title: z.string(),
  statement: z.string(),
});

const QuestionsOut = z.object({
  questions: z.array(
    z.object({
      statement: z.string(),
      subItems: z.array(z.object({ label: z.string(), prompt: z.string(), points: z.number(), criteria: z.array(CriterionOut) })),
      hint: z.string(),
    }),
  ),
});

const IdentificationOut = z.object({
  pieceName: z.string(),
  reasoning: z.string(),
  criteria: z.array(CriterionOut),
  hint: z.string(),
  title: z.string(),
  statement: z.string(),
});

const EXAMINER = `Você é examinador(a) experiente da 2ª fase da OAB (FGV) e elabora exercícios inéditos para treino, inspirados no padrão da FGV — sem copiar provas reais.

${LEGAL_RULES}`;

const NO_SPOILER = `PROIBIDO no enunciado (statement) e no título (title): dizer qual é a peça, a ação ou o recurso (não escreva "elabore um mandado de segurança", "redija a apelação" etc.). Termine com uma instrução neutra, como: "Na qualidade de advogado(a) de X, elabore a peça processual cabível, apresentando todos os fundamentos e argumentos pertinentes." O título descreve o caso, não a peça.`;

/** Um item do treino (o que o aluno vê) e o espelho dele (só o server lê). */
export interface TrainingItem {
  kind: 'peca' | 'questao' | 'identificacao';
  number: number;
  title: string;
  statement: string;
  maxPoints: number;
  subItems: { label: string; prompt: string; points: number }[];
}
export interface ItemKey {
  pieceName: string | null;
  criteria: Criterion[];
  modelOutline: string;
  hint: string;
  subItems: { label: string; criteria: Criterion[] }[];
}
export interface Part {
  item: TrainingItem;
  key: ItemKey;
}

/* ── Ajuste de pontos: os critérios somam exatamente o valor do item ── */

export interface Criterion {
  id: string;
  label: string;
  category: Category;
  points: number;
  expected: string;
}

/** Redistribui os pontos para somarem `total` (múltiplos de 0,05), sem zerar critério. */
export function fitPoints(list: { points: number }[], total: number): number[] {
  if (!list.length) return [];
  const raw = list.map((c) => Math.max(0.05, Number.isFinite(c.points) ? c.points : 0.1));
  const sum = raw.reduce((a, b) => a + b, 0);
  const scaled = raw.map((p) => Math.max(0.05, Math.round(((p / sum) * total) / 0.05) * 0.05));
  let diff = round2(total - scaled.reduce((a, b) => a + b, 0));
  // corrige o arredondamento no(s) maior(es) critério(s)
  const order = scaled.map((_, i) => i).sort((a, b) => scaled[b]! - scaled[a]!);
  for (let k = 0; Math.abs(diff) >= 0.049 && k < 200; k++) {
    const i = order[k % order.length]!;
    const step = diff > 0 ? 0.05 : -0.05;
    if (scaled[i]! + step >= 0.05) {
      scaled[i] = round2(scaled[i]! + step);
      diff = round2(diff - step);
    }
  }
  return scaled.map(round2);
}

const toCriteria = (list: z.infer<typeof CriterionOut>[], total: number, prefix: string): Criterion[] => {
  const pts = fitPoints(list, total);
  return list.map((c, i) => ({ id: `${prefix}${i + 1}`, label: c.label.trim(), category: c.category, points: pts[i]!, expected: c.expected.trim() }));
};

/** Casa o nome devolvido pela IA com a lista de peças da matéria. */
export function canonicalPiece(area: OabArea, name: string) {
  const n = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = PIECES[area];
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return list.find((p) => norm(p) === n) ?? list.find((p) => n.includes(norm(p)) || norm(p).includes(n)) ?? name.trim().slice(0, 120);
}

/* ── Geração de cada tipo de item ───────────────────────────────── */

const focusText = (focus: Category | null | undefined) =>
  focus ? `Treino direcionado: o aluno tem perdido pontos em ${CATEGORY_TEXT[focus]}. Monte o caso de forma que esse ponto seja decisivo e tenha peso relevante no espelho.` : '';

async function genPiece(input: CreateInput, avoid: string[]): Promise<Part> {
  const pieces = PIECES[input.area];
  const r = await generateStructured({
    schema: PieceOut,
    system: `${EXAMINER}

Monte UMA peça profissional da 2ª fase, nesta ordem:
1. pieceName: a peça cabível, escolhida EXATAMENTE desta lista: ${pieces.join(' | ')}.
2. criteria (o espelho de correção, criado antes do enunciado): 8 a 14 critérios pontuáveis, como no padrão de resposta da FGV, cobrindo o que se aplica — identificação da peça/medida cabível, endereçamento/competência, legitimidade, cabimento/tempestividade, fundamentos constitucionais e legais, cada tese jurídica (um critério por tese), jurisprudência/súmulas consolidadas, preliminares, pedidos/requerimentos e fechamento. points: peso de cada um (o total será ajustado para ${PIECE_POINTS},00), distribuído como a FGV costuma fazer: itens formais (endereçamento, qualificação, valor da causa, fechamento) valem 0,10 a 0,20 cada; cabimento/fundamento legal da peça 0,20 a 0,40; o grosso dos pontos (cerca de 60% a 70%) fica nas teses e fundamentos de mérito (0,40 a 1,00 cada); cada pedido 0,10 a 0,30. expected: o que o examinador espera ver para dar o ponto (com o fundamento).
3. modelOutline: roteiro da peça-modelo (estrutura e conteúdo essencial de cada parte), 250 a 500 palavras.
4. hint: uma dica sutil que ajuda a pensar, SEM revelar a peça.
5. title e statement: o caso prático (enunciado) no estilo FGV: 2 a 5 parágrafos com datas, valores, decisões e detalhes que importam para competência, prazo e teses.
${NO_SPOILER}`,
    effort: 'medium',
    maxTokens: 16000,
    content: [
      {
        text: [
          `Matéria: ${AREA_NAME[input.area]}.`,
          `Dificuldade: ${DIFFICULTY_TEXT[input.difficulty]}.`,
          input.piece ? `A peça cabível deve ser: ${input.piece}.` : `Escolha a peça; evite repetir as últimas treinadas: ${avoid.join(', ') || 'nenhuma'}.`,
          focusText(input.focus),
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ],
  });
  const pieceName = input.piece ? canonicalPiece(input.area, input.piece) : canonicalPiece(input.area, r.pieceName);
  return {
    item: { kind: 'peca' as const, number: 0, title: r.title.slice(0, 150), statement: r.statement.trim(), maxPoints: PIECE_POINTS, subItems: [] as { label: string; prompt: string; points: number }[] },
    key: { pieceName, criteria: toCriteria(r.criteria, PIECE_POINTS, 'P'), modelOutline: r.modelOutline, hint: r.hint, subItems: [] as { label: string; criteria: Criterion[] }[] },
  };
}

async function genQuestions(input: CreateInput, count: number): Promise<Part[]> {
  const r = await generateStructured({
    schema: QuestionsOut,
    system: `${EXAMINER}

Monte ${count} questão(ões) discursiva(s) da 2ª fase, no padrão FGV: cada uma com um caso curto (statement, 1 a 2 parágrafos) e dois itens (subItems A e B), cada item com uma pergunta objetiva (prompt) que exige resposta fundamentada. Pontos: cada questão vale ${QUESTION_POINTS.toFixed(2).replace('.', ',')} (A ≈ 0,60 e B ≈ 0,65).
Para cada item, crie ANTES o espelho (criteria): 1 a 3 critérios com category "questoes" (ou a categoria mais específica, como "fundamentos"), points e expected (a resposta esperada com o fundamento legal/jurisprudencial).
hint: uma dica sutil por questão, sem entregar a resposta.
As questões devem tratar de pontos diferentes da matéria.`,
    effort: 'medium',
    maxTokens: 14000,
    content: [{ text: [`Matéria: ${AREA_NAME[input.area]}.`, `Dificuldade: ${DIFFICULTY_TEXT[input.difficulty]}.`, focusText(input.focus)].filter(Boolean).join('\n') }],
  });
  return r.questions.slice(0, count).map((q, qi) => {
    const subs = q.subItems.slice(0, 3);
    const subPts = fitPoints(subs.length ? subs : [{ points: 0.6 }, { points: 0.65 }], QUESTION_POINTS);
    const labels = subs.map((_, i) => String.fromCharCode(65 + i));
    return {
      item: {
        kind: 'questao' as const,
        number: qi + 1,
        title: `Questão ${qi + 1}`,
        statement: q.statement.trim(),
        maxPoints: QUESTION_POINTS,
        subItems: subs.map((s, i) => ({ label: labels[i]!, prompt: s.prompt.trim(), points: subPts[i]! })),
      },
      key: {
        pieceName: null,
        criteria: [] as Criterion[],
        modelOutline: '',
        hint: q.hint,
        subItems: subs.map((s, i) => ({ label: labels[i]!, criteria: toCriteria(s.criteria.length ? s.criteria : [{ label: `Resposta do item ${labels[i]}`, category: 'questoes', points: 1, expected: s.prompt }], subPts[i]!, `Q${qi + 1}${labels[i]}`) })),
      },
    };
  });
}

async function genIdentification(input: CreateInput, avoid: string[]): Promise<Part> {
  const r = await generateStructured({
    schema: IdentificationOut,
    system: `${EXAMINER}

Monte um exercício curto de IDENTIFICAÇÃO DE PEÇA:
1. pieceName: a peça cabível, EXATAMENTE desta lista: ${PIECES[input.area].join(' | ')}.
2. reasoning: o raciocínio para chegar à peça (momento processual, quem é o cliente, o que se pede, por que não cabem as alternativas parecidas), 4 a 8 frases.
3. criteria (espelho): exatamente 3 critérios — "Peça cabível" (category identificacao, points 6), "Fundamento legal do cabimento" (category cabimento, points 2) e "Justificativa (momento processual e pedido)" (category fundamentos, points 2); expected de cada um.
4. hint: uma dica sutil, sem revelar a peça.
5. title e statement: um caso prático CURTO (1 a 2 parágrafos) com os elementos necessários para identificar a medida.
${NO_SPOILER.replace('elabore a peça processual cabível, apresentando todos os fundamentos e argumentos pertinentes', 'indique a peça processual cabível e justifique')}`,
    effort: 'medium',
    maxTokens: 6000,
    content: [{ text: [`Matéria: ${AREA_NAME[input.area]}.`, `Dificuldade: ${DIFFICULTY_TEXT[input.difficulty]}.`, `Evite repetir: ${avoid.join(', ') || 'nenhuma'}.`].join('\n') }],
  });
  return {
    item: { kind: 'identificacao' as const, number: 0, title: r.title.slice(0, 150), statement: r.statement.trim(), maxPoints: IDENTIFICATION_POINTS, subItems: [] as { label: string; prompt: string; points: number }[] },
    key: { pieceName: canonicalPiece(input.area, r.pieceName), criteria: toCriteria(r.criteria, IDENTIFICATION_POINTS, 'I'), modelOutline: r.reasoning, hint: r.hint, subItems: [] as { label: string; criteria: Criterion[] }[] },
  };
}

/* ── Criação do treino (em segundo plano) ───────────────────────── */

export async function startTraining(db: Firestore, uid: string, input: CreateInput, onFail: () => Promise<void>) {
  const ref = userCol(db, uid, 'oabTrainings').doc();
  const durationMin =
    input.kind === 'discursivas' ? DURATION_MIN.discursivas * input.questions : DURATION_MIN[input.kind as keyof typeof DURATION_MIN];
  await ref.set({
    mode: input.mode,
    source: 'ia',
    area: input.area,
    kind: input.kind,
    difficulty: input.difficulty,
    timer: input.timer,
    durationMin,
    hints: input.hints,
    hintsUsed: [],
    reason: input.reason ?? null,
    focus: input.focus ?? null,
    title: 'Preparando o exercício…',
    items: [],
    answers: {},
    status: 'gerando',
    jobStartedAt: Date.now(),
    createdAt: FieldValue.serverTimestamp(),
  });

  const run = async () => {
    // peças treinadas por último (para variar)
    const recent = await userCol(db, uid, 'oabTrainings').orderBy('createdAt', 'desc').limit(30).get().catch(() => null);
    const avoid = [...new Set((recent?.docs ?? []).filter((d) => d.get('area') === input.area).map((d) => d.get('pieceName')).filter(Boolean) as string[])].slice(0, 4);

    let parts: Part[] = [];
    if (input.kind === 'peca') parts = [await genPiece(input, avoid)];
    else if (input.kind === 'identificacao') parts = [await genIdentification(input, avoid)];
    else if (input.kind === 'discursivas') parts = await genQuestions(input, input.questions);
    else {
      const [piece, questions] = await Promise.all([genPiece(input, avoid), genQuestions(input, 4)]);
      parts = [piece, ...questions];
    }
    const items = parts.map((p) => p.item);
    const keys = parts.map((p) => p.key);
    const title =
      input.kind === 'completa' ? `Prova completa — ${AREA_NAME[input.area]}` : input.kind === 'discursivas' ? `${items.length} questões discursivas` : items[0]!.title;
    const batch = db.batch();
    batch.set(userCol(db, uid, 'oabKeys').doc(ref.id), { items: keys, source: 'ia', createdAt: FieldValue.serverTimestamp() });
    batch.update(ref, { items, title, maxTotal: round2(items.reduce((s, i) => s + i.maxPoints, 0)), status: 'pronto' });
    await batch.commit();
    return title;
  };

  const url = `/simulador/oab/treinos/${ref.id}`;
  run()
    .then((title) => notifyUser(db, uid, { title: 'Seu exercício de 2ª fase está pronto', body: title, url, tag: `oab-${ref.id}` }))
    .catch(async (err) => {
      const error = jobErrorMessage(err, 'Não foi possível montar o exercício.');
      await ref.update({ status: 'erro', error }).catch(() => {});
      await onFail().catch(() => {});
      await notifyUser(db, uid, { title: 'O exercício não foi montado', body: error, url: '/simulador/oab', tag: `oab-${ref.id}` });
    });
  return ref.id;
}

export function assertOwnedUrl(uid: string, url: string) {
  if (!/^https:\/\/res\.cloudinary\.com\//.test(url) || !url.includes(`/estudos/${uid}/oab/`)) throw new HttpError(403, 'Arquivo inválido.');
}
