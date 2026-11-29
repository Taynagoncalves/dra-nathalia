/**
 * 2ª fase da OAB (FGV): matérias, peças de cada matéria, categorias dos
 * critérios de correção e a estrutura de pontos da prova.
 * (Mesmas listas em client/src/lib/oab.ts.)
 */

export const OAB_AREAS = ['administrativo', 'constitucional', 'civil', 'penal', 'trabalho', 'tributario', 'empresarial'] as const;
export type OabArea = (typeof OAB_AREAS)[number];

export const AREA_NAME: Record<OabArea, string> = {
  administrativo: 'Direito Administrativo',
  constitucional: 'Direito Constitucional',
  civil: 'Direito Civil',
  penal: 'Direito Penal',
  trabalho: 'Direito do Trabalho',
  tributario: 'Direito Tributário',
  empresarial: 'Direito Empresarial',
};

/** Peças mais cobradas em cada matéria (a IA escolhe sempre um destes nomes). */
export const PIECES: Record<OabArea, string[]> = {
  administrativo: ['Mandado de Segurança', 'Ação Popular', 'Ação Civil Pública', 'Ação pelo procedimento comum', 'Contestação', 'Apelação', 'Agravo de Instrumento', 'Recurso Ordinário Constitucional', 'Recurso Especial', 'Recurso Extraordinário'],
  constitucional: ['Ação Direta de Inconstitucionalidade', 'Ação Declaratória de Constitucionalidade', 'Arguição de Descumprimento de Preceito Fundamental', 'Mandado de Segurança', 'Mandado de Injunção', 'Habeas Data', 'Ação Popular', 'Reclamação Constitucional', 'Recurso Ordinário Constitucional', 'Recurso Extraordinário'],
  civil: ['Petição Inicial', 'Contestação', 'Apelação', 'Agravo de Instrumento', 'Embargos de Declaração', 'Recurso Especial', 'Ação Monitória', 'Embargos à Execução', 'Ação de Alimentos', 'Contrarrazões'],
  penal: ['Resposta à Acusação', 'Memoriais', 'Apelação', 'Recurso em Sentido Estrito', 'Habeas Corpus', 'Pedido de Relaxamento de Prisão ou Liberdade Provisória', 'Revisão Criminal', 'Agravo em Execução', 'Queixa-crime', 'Contrarrazões'],
  trabalho: ['Reclamação Trabalhista', 'Contestação', 'Recurso Ordinário', 'Recurso de Revista', 'Agravo de Petição', 'Embargos à Execução', 'Mandado de Segurança', 'Contrarrazões', 'Ação de Consignação em Pagamento', 'Inquérito para Apuração de Falta Grave'],
  tributario: ['Mandado de Segurança', 'Ação Declaratória', 'Ação Anulatória', 'Ação de Repetição de Indébito', 'Embargos à Execução Fiscal', 'Exceção de Pré-executividade', 'Ação de Consignação em Pagamento', 'Apelação', 'Agravo de Instrumento', 'Recurso Especial'],
  empresarial: ['Petição Inicial', 'Contestação', 'Pedido de Falência', 'Pedido de Recuperação Judicial', 'Habilitação ou Impugnação de Crédito', 'Ação de Dissolução Parcial de Sociedade', 'Embargos de Terceiro', 'Apelação', 'Agravo de Instrumento', 'Ação Renovatória'],
};

/** Categorias dos critérios (para "Onde você está perdendo pontos"). */
export const CATEGORIES = [
  'identificacao',
  'enderecamento',
  'legitimidade',
  'cabimento',
  'fundamentos',
  'teses',
  'jurisprudencia',
  'preliminares',
  'pedidos',
  'fechamento',
  'questoes',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_TEXT: Record<Category, string> = {
  identificacao: 'identificação da peça (medida cabível)',
  enderecamento: 'endereçamento e competência',
  legitimidade: 'legitimidade e qualificação das partes',
  cabimento: 'cabimento e tempestividade',
  fundamentos: 'fundamentos constitucionais e legais',
  teses: 'teses jurídicas e mérito',
  jurisprudencia: 'súmulas e jurisprudência',
  preliminares: 'preliminares',
  pedidos: 'pedidos e requerimentos',
  fechamento: 'fechamento e estrutura formal',
  questoes: 'respostas às questões discursivas',
};

export const MODES = ['simulado', 'peca', 'discursivas', 'identificacao', 'completa', 'oficial', 'inteligente'] as const;
export type Mode = (typeof MODES)[number];

export const DIFFICULTIES = ['facil', 'medio', 'dificil', 'fgv'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_TEXT: Record<Difficulty, string> = {
  facil: 'fácil (uma tese principal, fatos diretos)',
  medio: 'médio (duas ou três teses, um detalhe processual)',
  dificil: 'difícil (preliminares, teses concorrentes, detalhes de competência e prazo)',
  fgv: 'nível FGV (extensão, linguagem e armadilhas típicas das provas reais da 2ª fase)',
};

/** Pontuação da prova da 2ª fase: peça 5,00 + 4 questões de 1,25 (itens A e B). */
export const PIECE_POINTS = 5;
export const QUESTION_POINTS = 1.25;
export const IDENTIFICATION_POINTS = 10;

/** Duração padrão (minutos) do cronômetro. */
export const DURATION_MIN: Record<'peca' | 'discursivas' | 'identificacao' | 'completa', number> = {
  completa: 300,
  peca: 180,
  discursivas: 30,
  identificacao: 15,
};

export const LEGAL_RULES = `Regras obrigatórias:
- Nunca invente número de artigo, lei, súmula, tema ou julgado. Cite só o que é amplamente consolidado; se houver dúvida, não cite o número.
- Quando houver controvérsia relevante (doutrina/jurisprudência divergentes ou mudança recente), diga que há controvérsia em vez de afirmar como absoluto.
- Português do Brasil, linguagem jurídica técnica e clara.`;

export const round2 = (n: number) => Math.round(n * 100) / 100;
