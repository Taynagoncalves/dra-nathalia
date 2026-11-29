import { BookOpen, CheckCircle2, CircleMinus, Scale, Trophy, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { pts } from '@/lib/oab';
import type { OabCriterionResult, OabItemResult, OabTraining } from '@/types/models';

const STATUS = {
  total: { icon: CheckCircle2, className: 'text-success', label: 'Pontuou integralmente' },
  parcial: { icon: CircleMinus, className: 'text-warning', label: 'Pontuação parcial' },
  zero: { icon: XCircle, className: 'text-error', label: 'Não pontuou' },
} as const;

const scoreTone = (score: number, max: number) => (score >= max * 0.7 ? 'text-success' : score >= max * 0.5 ? 'text-warning' : 'text-error');

/** Resultado da correção pontuada (padrão FGV), com o espelho de cada item. */
export function CorrectionReport({ training }: { training: OabTraining }) {
  const c = training.correction!;
  const isFull = training.kind === 'completa';
  return (
    <div className="space-y-5">
      <Card className="space-y-4 p-5">
        <CardTitle className="flex items-center gap-2">
          <Trophy className="size-5 text-primary-text" /> Resultado
        </CardTitle>
        {isFull && (
          <dl className="grid gap-1 text-sm sm:max-w-sm">
            {c.items.map((it) => (
              <div key={it.index} className="flex justify-between gap-3">
                <dt className="text-text">{it.kind === 'peca' ? 'Nota da peça' : `Questão ${it.number}`}</dt>
                <dd className={cn('font-semibold tabular-nums', scoreTone(it.score, it.max))}>
                  {pts(it.score)}/{pts(it.max)}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-text-muted uppercase">{isFull ? 'Nota final' : 'Nota'}</p>
            <p className={cn('text-4xl font-bold tabular-nums', scoreTone(c.total, c.maxTotal))}>
              {pts(c.total)} <span className="text-lg text-text-muted">/ {pts(c.maxTotal)}</span>
            </p>
            {!isFull && c.maxTotal !== 10 && <p className="text-xs text-text-muted">Equivale a {pts(c.score10)} em 10 ({Math.round((c.total / c.maxTotal) * 100)}% de aproveitamento)</p>}
          </div>
          {isFull && c.passed !== null && (
            <Badge variant={c.passed ? 'success' : 'error'} className="px-3 py-1.5 text-sm">
              {c.passed ? `🟢 APROVADO — acima de ${pts(c.cutoff)}` : `🔴 ABAIXO DA NOTA DE CORTE (${pts(c.cutoff)})`}
            </Badge>
          )}
        </div>
        <Alert variant="info">
          {c.official ? (
            <>
              Correção baseada no <strong>padrão de resposta oficial da FGV</strong> desta prova{training.examLabel ? ` (${training.examLabel})` : ''}.
            </>
          ) : (
            <>
              Correção baseada em um <strong>espelho próprio criado para este exercício</strong>, inspirado no padrão da FGV. Os critérios não são oficiais da FGV.
            </>
          )}{' '}
          A correção é feita por IA e é educacional.
        </Alert>
        {training.hintsUsed?.length > 0 && <p className="text-xs text-text-muted">Você usou dica em {training.hintsUsed.length} item(ns).</p>}
      </Card>

      {c.items.map((it) => (
        <ItemReport key={it.index} item={it} />
      ))}
    </div>
  );
}

function ItemReport({ item }: { item: OabItemResult }) {
  const [mirror, setMirror] = useState(false);
  const isPiece = item.kind !== 'questao';
  const groups = item.kind === 'questao' ? [...new Set(item.criteria.map((c) => c.subItem ?? ''))] : [''];
  let n = 0;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-text-muted uppercase">{item.kind === 'peca' ? 'Correção da peça' : item.kind === 'identificacao' ? 'Identificação de peça' : `Questão ${item.number}`}</p>
          <p className={cn('text-2xl font-bold tabular-nums', scoreTone(item.score, item.max))}>
            {pts(item.score)} / {pts(item.max)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setMirror((m) => !m)} aria-expanded={mirror}>
          <BookOpen className="size-4" /> {mirror ? 'Esconder o espelho' : 'Ver espelho de correção'}
        </Button>
      </div>

      {isPiece && item.pieceExpected && (
        <div className="rounded-lg border border-border p-3 text-sm">
          <p className="flex items-center gap-1.5 text-text">
            <Scale className="size-4 text-primary-text" aria-hidden /> Peça cabível: <strong>{item.pieceExpected}</strong>
          </p>
          {item.pieceIdentified && <p className="mt-0.5 text-text-muted">Você fez: {item.pieceIdentified}</p>}
        </div>
      )}
      {item.comment && <p className="text-sm text-text">{item.comment}</p>}

      {groups.map((g) => {
        const list = item.criteria.filter((c) => (c.subItem ?? '') === g);
        const got = list.reduce((s, c) => s + c.score, 0);
        const max = list.reduce((s, c) => s + c.max, 0);
        return (
          <div key={g || 'unico'} className="space-y-2">
            {g && (
              <p className="flex justify-between text-sm font-semibold text-text">
                <span>
                  Item {g} — {pts(max)}
                </span>
                <span className={cn('tabular-nums', scoreTone(got, max))}>
                  {pts(got)}/{pts(max)}
                </span>
              </p>
            )}
            <ol className="space-y-2">
              {list.map((c) => (
                <CriterionRow key={c.id} n={++n} c={c} mirror={mirror} />
              ))}
            </ol>
          </div>
        );
      })}

      {mirror && item.modelOutline && (
        <div className="rounded-lg bg-primary-soft/50 p-3">
          <p className="mb-1 text-xs font-semibold tracking-wide text-text-muted uppercase">
            {item.kind === 'identificacao' ? 'Raciocínio para chegar à peça' : item.kind === 'peca' ? 'Roteiro da resposta esperada' : 'Resposta esperada'}
          </p>
          <p className="text-sm whitespace-pre-line text-text">{item.modelOutline}</p>
        </div>
      )}
    </Card>
  );
}

function CriterionRow({ n, c, mirror }: { n: number; c: OabCriterionResult; mirror: boolean }) {
  const s = STATUS[c.status];
  return (
    <li className={cn('rounded-lg border p-3 text-sm', c.status === 'total' ? 'border-success/30' : c.status === 'parcial' ? 'border-warning/40' : 'border-error/30')}>
      <div className="flex items-start gap-2">
        <s.icon className={cn('mt-0.5 size-4 shrink-0', s.className)} aria-label={s.label} />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text">
            {n}. {c.label} — {pts(c.max)} ponto
          </p>
          <p className="text-text-muted">{c.analysis}</p>
        </div>
        <span className={cn('shrink-0 font-semibold tabular-nums', s.className)}>
          {pts(c.score)}/{pts(c.max)}
        </span>
      </div>
      {mirror && (
        <dl className="mt-2 space-y-1.5 border-t border-border pt-2">
          <div>
            <dt className="text-xs font-semibold text-text-muted">Resposta esperada</dt>
            <dd className="text-text">{c.expected}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-text-muted">Sua resposta</dt>
            <dd className="text-text italic">{c.studentExcerpt ? `“${c.studentExcerpt}”` : '— (não encontrado na sua resposta)'}</dd>
          </div>
        </dl>
      )}
    </li>
  );
}
