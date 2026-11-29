import type { OabArea, OabCategory, OabDifficulty, OabKind, OabMode, OabTraining } from '@/types/models';

/** 2ª fase da OAB: listas (iguais às de server/src/ai/oab/constants.ts) e estatísticas. */

export const OAB_AREAS: OabArea[] = ['administrativo', 'constitucional', 'civil', 'penal', 'trabalho', 'tributario', 'empresarial'];

export const AREA_LABELS: Record<OabArea, string> = {
  administrativo: 'Direito Administrativo',
  constitucional: 'Direito Constitucional',
  civil: 'Direito Civil',
  penal: 'Direito Penal',
  trabalho: 'Direito do Trabalho',
  tributario: 'Direito Tributário',
  empresarial: 'Direito Empresarial',
};

export const PIECES: Record<OabArea, string[]> = {
  administrativo: ['Mandado de Segurança', 'Ação Popular', 'Ação Civil Pública', 'Ação pelo procedimento comum', 'Contestação', 'Apelação', 'Agravo de Instrumento', 'Recurso Ordinário Constitucional', 'Recurso Especial', 'Recurso Extraordinário'],
  constitucional: ['Ação Direta de Inconstitucionalidade', 'Ação Declaratória de Constitucionalidade', 'Arguição de Descumprimento de Preceito Fundamental', 'Mandado de Segurança', 'Mandado de Injunção', 'Habeas Data', 'Ação Popular', 'Reclamação Constitucional', 'Recurso Ordinário Constitucional', 'Recurso Extraordinário'],
  civil: ['Petição Inicial', 'Contestação', 'Apelação', 'Agravo de Instrumento', 'Embargos de Declaração', 'Recurso Especial', 'Ação Monitória', 'Embargos à Execução', 'Ação de Alimentos', 'Contrarrazões'],
  penal: ['Resposta à Acusação', 'Memoriais', 'Apelação', 'Recurso em Sentido Estrito', 'Habeas Corpus', 'Pedido de Relaxamento de Prisão ou Liberdade Provisória', 'Revisão Criminal', 'Agravo em Execução', 'Queixa-crime', 'Contrarrazões'],
  trabalho: ['Reclamação Trabalhista', 'Contestação', 'Recurso Ordinário', 'Recurso de Revista', 'Agravo de Petição', 'Embargos à Execução', 'Mandado de Segurança', 'Contrarrazões', 'Ação de Consignação em Pagamento', 'Inquérito para Apuração de Falta Grave'],
  tributario: ['Mandado de Segurança', 'Ação Declaratória', 'Ação Anulatória', 'Ação de Repetição de Indébito', 'Embargos à Execução Fiscal', 'Exceção de Pré-executividade', 'Ação de Consignação em Pagamento', 'Apelação', 'Agravo de Instrumento', 'Recurso Especial'],
  empresarial: ['Petição Inicial', 'Contestação', 'Pedido de Falência', 'Pedido de Recuperação Judicial', 'Habilitação ou Impugnação de Crédito', 'Ação de Dissolução Parcial de Sociedade', 'Embargos de Terceiro', 'Apelação', 'Agravo de Instrumento', 'Ação Renovatória'],
};

export const CATEGORY_LABELS: Record<OabCategory, string> = {
  identificacao: 'Identificação da peça',
  enderecamento: 'Endereçamento e competência',
  legitimidade: 'Legitimidade',
  cabimento: 'Cabimento e tempestividade',
  fundamentos: 'Fundamentação legal',
  teses: 'Teses e mérito',
  jurisprudencia: 'Jurisprudência',
  preliminares: 'Preliminares',
  pedidos: 'Pedidos',
  fechamento: 'Fechamento',
  questoes: 'Questões discursivas',
};

export const KIND_LABELS: Record<OabKind, string> = { peca: 'Peça', discursivas: 'Questões', completa: 'Prova completa', identificacao: 'Identificação de peça' };
export const MODE_LABELS: Record<OabMode, string> = {
  oficial: 'Prova oficial FGV',
  simulado: 'Simulado estilo FGV',
  peca: 'Treino de peça',
  discursivas: 'Questões discursivas',
  identificacao: 'Identificação de peça',
  completa: 'Prova completa',
  inteligente: 'Treino inteligente',
};
export const DIFFICULTY_LABELS: Record<OabDifficulty, string> = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil', fgv: 'Nível FGV' };

export const DEFAULT_CUTOFF = 6;

/** "3,80" */
export const pts = (n: number) => n.toFixed(2).replace('.', ',');

/** Contagem aproximada de linhas da folha de resposta (~70 caracteres por linha manuscrita). */
export function estimateLines(text: string) {
  return text
    .split(/\n/)
    .reduce((n, para) => n + Math.max(para.trim() ? 1 : 0, Math.ceil(para.trim().length / 70)), 0);
}

/** Limite de linhas da FGV: peça 150; questão 30. */
export const LINE_LIMIT = { peca: 150, questao: 30, identificacao: 30 } as const;

/* ── Estatísticas ────────────────────────────────────────────────── */

type Done = Pick<OabTraining, 'status' | 'correction' | 'area' | 'pieceName' | 'kind' | 'createdAt'>;
const corrected = <T extends Done>(list: T[]) => list.filter((t) => t.status === 'corrigida' && t.correction);
const time = (t: Done) => t.createdAt?.toMillis?.() ?? 0;

/** Aproveitamento por categoria de critério (soma dos pontos obtidos / possíveis). */
export function categoryStats(list: Done[]) {
  const map = new Map<OabCategory, { got: number; max: number; misses: number; seen: number }>();
  for (const t of corrected(list)) {
    const perTraining = new Map<OabCategory, { got: number; max: number }>();
    for (const it of t.correction!.items)
      for (const c of it.criteria) {
        const a = perTraining.get(c.category) ?? { got: 0, max: 0 };
        a.got += c.score;
        a.max += c.max;
        perTraining.set(c.category, a);
      }
    for (const [cat, a] of perTraining) {
      const m = map.get(cat) ?? { got: 0, max: 0, misses: 0, seen: 0 };
      m.got += a.got;
      m.max += a.max;
      m.seen += 1;
      if (a.got < a.max * 0.5) m.misses += 1;
      map.set(cat, m);
    }
  }
  return [...map]
    .filter(([, m]) => m.max > 0)
    .map(([category, m]) => ({ category, pct: Math.round((m.got / m.max) * 100), misses: m.misses, seen: m.seen }))
    .sort((a, b) => a.pct - b.pct);
}

/** Frase sobre o principal ponto fraco (nas últimas `n` atividades corrigidas). */
export function weakestInsight(list: Done[], n = 5): string | null {
  const recent = corrected(list).sort((a, b) => time(b) - time(a)).slice(0, n);
  const stats = categoryStats(recent).filter((s) => s.seen >= 1 && s.pct < 80);
  const w = stats[0];
  if (!w) return null;
  const label = CATEGORY_LABELS[w.category].toLowerCase();
  return `Seu principal ponto de atenção agora é ${label} (${w.pct}% de aproveitamento). Nas últimas ${recent.length} atividades, você deixou de pontuar bem nesse item em ${w.misses} de ${w.seen}.`;
}

/** Notas (0 a 10) em ordem cronológica, para o gráfico de evolução. */
export function evolution(list: Done[]) {
  return corrected(list)
    .sort((a, b) => time(a) - time(b))
    .map((t, i) => ({ n: i + 1, score: t.correction!.score10, label: `Treino ${i + 1}` }));
}

/** Banco de peças: quantas vezes cada peça da matéria foi treinada. */
export function pieceBank(list: Done[], area: OabArea) {
  const count = new Map<string, number>();
  for (const t of corrected(list)) if (t.area === area && t.pieceName) count.set(t.pieceName, (count.get(t.pieceName) ?? 0) + 1);
  const known = PIECES[area];
  const extra = [...count.keys()].filter((p) => !known.includes(p));
  return [...known, ...extra].map((piece) => {
    const n = count.get(piece) ?? 0;
    return { piece, count: n, level: n >= 3 ? 'bom' : n >= 1 ? 'pouco' : 'nunca' } as const;
  });
}

export interface SmartPlan {
  kind: OabKind;
  area: OabArea;
  piece: string | null;
  focus: OabCategory | null;
  reason: string;
}

/** Treino inteligente: escolhe o próximo exercício a partir do histórico (mínimo de 3 treinos corrigidos). */
export function smartPlan(list: Done[], fallbackArea: OabArea): SmartPlan | null {
  const done = corrected(list);
  if (done.length < 3) return null;
  const areaCount = new Map<OabArea, number>();
  for (const t of done) areaCount.set(t.area, (areaCount.get(t.area) ?? 0) + 1);
  const area = [...areaCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallbackArea;
  const mine = done.filter((t) => t.area === area);
  const stats = categoryStats(mine);
  const weak = stats[0];
  if (weak && weak.category === 'identificacao' && weak.pct < 70) {
    return { kind: 'identificacao', area, piece: null, focus: 'identificacao', reason: `Você teve dificuldade em identificar a peça cabível (${weak.pct}% de aproveitamento). Por isso, o próximo treino é de identificação de peça.` };
  }
  if (weak && weak.category === 'questoes' && weak.pct < 70) {
    return { kind: 'discursivas', area, piece: null, focus: 'questoes', reason: `Suas questões discursivas estão com ${weak.pct}% de aproveitamento. O próximo treino é um bloco de questões.` };
  }
  const bank = pieceBank(mine, area);
  const never = bank.find((p) => p.level === 'nunca');
  const piece = never?.piece ?? bank.sort((a, b) => a.count - b.count)[0]?.piece ?? null;
  const focus = weak && weak.pct < 80 ? weak.category : null;
  const why = [
    never ? `Você ainda não treinou ${never.piece}.` : piece ? `${piece} é a peça que você menos treinou.` : '',
    focus ? `O caso também vai cobrar bastante ${CATEGORY_LABELS[focus].toLowerCase()}, onde você está com ${weak!.pct}%.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { kind: 'peca', area, piece, focus, reason: why || 'Próxima peça escolhida a partir do seu histórico.' };
}
