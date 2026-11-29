import { describe, expect, it } from 'vitest';
import type { OabCriterionResult, OabTraining } from '@/types/models';
import { categoryStats, estimateLines, evolution, pieceBank, pts, smartPlan, weakestInsight } from './oab';

const crit = (category: OabCriterionResult['category'], score: number, max: number): OabCriterionResult => ({
  id: category + max,
  label: category,
  category,
  subItem: null,
  max,
  score,
  status: score >= max ? 'total' : score <= 0 ? 'zero' : 'parcial',
  expected: '',
  studentExcerpt: '',
  analysis: '',
});

let clock = 0;
const training = (pieceName: string, crits: OabCriterionResult[], area: OabTraining['area'] = 'administrativo'): OabTraining =>
  ({
    id: String(++clock),
    status: 'corrigida',
    area,
    kind: 'peca',
    pieceName,
    createdAt: { toMillis: () => clock } as OabTraining['createdAt'],
    correction: { items: [{ criteria: crits }], total: 0, maxTotal: 5, score10: crits.reduce((s, c) => s + c.score, 0) * 2, cutoff: 6, passed: null, official: false },
  }) as unknown as OabTraining;

describe('formatação e linhas', () => {
  it('mostra pontos com vírgula', () => expect(pts(3.8)).toBe('3,80'));
  it('estima linhas (~70 caracteres)', () => {
    expect(estimateLines('a'.repeat(140))).toBe(2);
    expect(estimateLines('linha 1\n\nlinha 2')).toBe(2);
  });
});

describe('estatísticas', () => {
  const list = [
    training('Mandado de Segurança', [crit('pedidos', 0, 0.5), crit('identificacao', 0.5, 0.5)]),
    training('Mandado de Segurança', [crit('pedidos', 0.1, 0.5), crit('identificacao', 0.5, 0.5)]),
    training('Apelação', [crit('pedidos', 0.5, 0.5), crit('identificacao', 0.5, 0.5)]),
  ];

  it('aproveitamento por categoria, do pior para o melhor', () => {
    const s = categoryStats(list);
    expect(s[0]).toMatchObject({ category: 'pedidos', pct: 40, misses: 2, seen: 3 });
    expect(s[1]).toMatchObject({ category: 'identificacao', pct: 100 });
  });

  it('frase sobre o ponto fraco', () => {
    expect(weakestInsight(list)).toContain('pedidos');
    expect(weakestInsight(list)).toContain('2 de 3');
  });

  it('evolução em ordem', () => expect(evolution(list).map((e) => e.n)).toEqual([1, 2, 3]));

  it('banco de peças', () => {
    const bank = pieceBank(list, 'administrativo');
    expect(bank.find((p) => p.piece === 'Mandado de Segurança')).toMatchObject({ count: 2, level: 'pouco' });
    expect(bank.find((p) => p.piece === 'Ação Popular')).toMatchObject({ count: 0, level: 'nunca' });
  });

  it('treino inteligente: precisa de 3 treinos e foca na peça nunca treinada', () => {
    expect(smartPlan(list.slice(0, 2), 'civil')).toBeNull();
    const plan = smartPlan(list, 'civil')!;
    expect(plan.kind).toBe('peca');
    expect(plan.area).toBe('administrativo');
    expect(plan.piece).toBe('Ação Popular');
    expect(plan.focus).toBe('pedidos');
  });

  it('treino inteligente: dificuldade em identificar a peça → identificação', () => {
    const weakId = [1, 2, 3].map(() => training('Apelação', [crit('identificacao', 0, 0.5), crit('pedidos', 0.5, 0.5)]));
    expect(smartPlan(weakId, 'civil')?.kind).toBe('identificacao');
  });
});
