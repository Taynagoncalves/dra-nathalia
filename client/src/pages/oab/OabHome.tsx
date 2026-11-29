import { useQueryClient } from '@tanstack/react-query';
import { updateDoc } from 'firebase/firestore';
import { Bot, BookMarked, ChevronRight, FileText, Library, ListChecks, Pencil, Scale, Target } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { BarList } from '@/components/charts/BarList';
import { axisProps, chartColors, gridProps, tooltipProps } from '@/components/charts/chartTheme';
import { PageHeader } from '@/components/layout/PageHeader';
import { OabSetupModal, type SetupMode } from '@/components/oab/OabSetupModal';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Breadcrumb } from '@/components/ui/Breadcrumb';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/Feedback';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ErrorBlock, LoadingBlock } from '@/components/ui/States';
import { useAuth } from '@/contexts/AuthContext';
import { useOabTrainings } from '@/hooks/useOab';
import { useAiStatus } from '@/hooks/useQuizzes';
import { useUid } from '@/hooks/useUid';
import { cn } from '@/lib/cn';
import { friendlyError } from '@/lib/firebaseErrors';
import { AREA_LABELS, CATEGORY_LABELS, DEFAULT_CUTOFF, KIND_LABELS, OAB_AREAS, pieceBank, pts, smartPlan, weakestInsight, categoryStats, evolution } from '@/lib/oab';
import { getDb } from '@/services/firebase/app';
import { createTraining } from '@/services/oab';
import { doc } from 'firebase/firestore';
import type { OabArea, OabTraining } from '@/types/models';

const MODALITIES: { mode: SetupMode | 'oficial'; icon: typeof Scale; title: string; text: string }[] = [
  { mode: 'oficial', icon: FileText, title: 'Prova oficial FGV', text: 'Provas anteriores da 2ª fase, com o padrão de resposta oficial. O enunciado não é alterado.' },
  { mode: 'simulado', icon: Bot, title: 'Simulado estilo FGV', text: 'Caso inédito no padrão da FGV: peça, questões, prova completa ou identificação.' },
  { mode: 'peca', icon: Scale, title: 'Treino de peça', text: 'Escolha a matéria (e a peça, se quiser). Você identifica a peça e redige.' },
  { mode: 'discursivas', icon: ListChecks, title: 'Questões discursivas', text: 'Questões no padrão da 2ª fase, com itens A e B pontuados.' },
  { mode: 'identificacao', icon: Target, title: 'Identificação de peça', text: 'Casos curtos: diga qual é a peça cabível e justifique.' },
];

const fmtDate = (t: OabTraining) => t.createdAt?.toDate?.().toLocaleDateString('pt-BR') ?? '';
const fmtTime = (s?: number) => (s ? `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ''}${Math.round((s % 3600) / 60)} min` : '—');

/** 2ª fase da OAB: modalidades, histórico, evolução, pontos fracos, banco de peças e treino inteligente. */
export default function OabHome() {
  const trainings = useOabTrainings();
  const ai = useAiStatus();
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const [setup, setSetup] = useState<SetupMode | null>(null);
  const [bankArea, setBankArea] = useState<OabArea>('administrativo');
  const [cutoffOpen, setCutoffOpen] = useState(false);
  const navigate = useNavigate();
  const cutoff = profile?.settings?.oabCutoff ?? DEFAULT_CUTOFF;

  // "Novo treino" vindo do resultado
  useEffect(() => {
    if (params.get('novo')) {
      setSetup('simulado');
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const list = trainings.data ?? [];
  const done = list.filter((t) => t.status === 'corrigida' && t.correction);
  const lastArea = (done[0]?.area ?? list[0]?.area ?? 'administrativo') as OabArea;
  useEffect(() => setBankArea(lastArea), [lastArea]);
  const stats = useMemo(() => categoryStats(done), [done]);
  const insight = useMemo(() => weakestInsight(done), [done]);
  const evo = useMemo(() => evolution(done), [done]);
  const bank = useMemo(() => pieceBank(done, bankArea), [done, bankArea]);
  const plan = useMemo(() => smartPlan(done, lastArea), [done, lastArea]);
  const average = done.length ? done.reduce((s, t) => s + t.correction!.score10, 0) / done.length : null;

  return (
    <>
      <Breadcrumb items={[{ label: 'Simulador Jurídico', to: '/simulador' }, { label: '2ª fase OAB' }]} />
      <PageHeader
        title="⚖️ 2ª fase OAB"
        description="Treine para a 2ª fase da OAB com provas anteriores, simulados no estilo FGV, peças profissionais e questões discursivas. Resolva, envie sua resposta e receba uma correção detalhada."
        actions={
          <Button variant="ghost" size="sm" onClick={() => setCutoffOpen(true)}>
            <Pencil className="size-4" /> Nota de corte: {pts(cutoff)}
          </Button>
        }
      />
      {ai.data && !ai.data.configured && (
        <Alert variant="warning" className="mb-4">
          Falta a chave da IA no servidor (GEMINI_API_KEY).
        </Alert>
      )}

      {/* Modalidades */}
      <h2 className="mb-2 text-sm font-semibold text-text">Escolha o treino</h2>
      <ul className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MODALITIES.map((m) => (
          <li key={m.mode}>
            <button
              type="button"
              onClick={() => (m.mode === 'oficial' ? navigate('/simulador/oab/provas') : setSetup(m.mode))}
              className="flex h-full w-full flex-col gap-2 rounded-xl border border-border bg-surface p-4 text-left transition-shadow hover:shadow-card"
            >
              <span className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary-text">
                  <m.icon className="size-4.5" aria-hidden />
                </span>
                <span className="font-semibold text-text">{m.title}</span>
              </span>
              <span className="text-sm text-text-muted">{m.text}</span>
            </button>
          </li>
        ))}
        <li>
          <SmartCard plan={plan} doneCount={done.length} />
        </li>
      </ul>

      {trainings.isLoading ? (
        <LoadingBlock />
      ) : trainings.isError ? (
        <ErrorBlock error={trainings.error} onRetry={() => trainings.refetch()} />
      ) : !list.length ? (
        <Card>
          <EmptyState icon={Scale} title="Nenhum treino ainda" description="Escolha uma modalidade acima. A correção vem pontuada critério a critério, no padrão da FGV." />
        </Card>
      ) : (
        <div className="space-y-6">
          {done.length > 0 && (
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Evolução */}
              <Card className="p-5">
                <CardTitle>Evolução</CardTitle>
                <CardDescription className="mb-3">
                  Nota (0 a 10) de cada treino corrigido{average !== null ? ` · média ${pts(average)}` : ''}.
                </CardDescription>
                <div className="h-56" role="img" aria-label={`Notas dos treinos: ${evo.map((e) => pts(e.score)).join(', ')}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={evo} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="n" {...axisProps} />
                      <YAxis domain={[0, 10]} {...axisProps} />
                      <Tooltip {...tooltipProps} formatter={(v) => [pts(Number(v)), 'Nota']} labelFormatter={(n) => `Treino ${n}`} />
                      <ReferenceLine y={cutoff} stroke={chartColors.success} strokeDasharray="4 4" label={{ value: `corte ${pts(cutoff)}`, fill: 'var(--text-muted)', fontSize: 11, position: 'insideTopRight' }} />
                      <Line type="monotone" dataKey="score" stroke={chartColors.primary} strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              {/* Onde perde pontos */}
              <Card className="p-5">
                <CardTitle>📊 Onde você está perdendo pontos</CardTitle>
                <CardDescription className="mb-3">Aproveitamento por item avaliado, do mais fraco ao mais forte.</CardDescription>
                <BarList aria-label="Aproveitamento por item avaliado" max={100} items={stats.map((s) => ({ key: s.category, label: CATEGORY_LABELS[s.category], value: s.pct, display: `${s.pct}%` }))} />
                {insight && <p className="mt-3 rounded-lg bg-primary-soft/60 p-3 text-sm text-text">{insight}</p>}
              </Card>
            </div>
          )}

          {/* Meus treinos */}
          <Card className="p-0">
            <div className="flex items-center gap-2 border-b border-border p-4">
              <BookMarked className="size-4 text-primary-text" />
              <CardTitle>📚 Meus treinos</CardTitle>
            </div>
            <ul className="divide-y divide-border">
              {list.map((t) => (
                <li key={t.id}>
                  <Link to={`/simulador/oab/treinos/${t.id}`} className="flex items-center gap-3 p-4 hover:bg-primary-soft/40">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-text">
                        {fmtDate(t)} — {AREA_LABELS[t.area].replace('Direito ', '')}
                        {t.status === 'corrigida' && t.pieceName ? ` · ${t.pieceName}` : ''}
                      </span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        <Badge variant={t.source === 'oficial' ? 'success' : 'neutral'}>{t.source === 'oficial' ? 'Prova oficial' : KIND_LABELS[t.kind]}</Badge>
                        {t.status === 'corrigida' && <Badge variant="neutral">{fmtTime(t.timeSpentSec)}</Badge>}
                        {t.status === 'corrigida' && t.correction && <Badge variant="neutral">{Math.round((t.correction.total / t.correction.maxTotal) * 100)}% de aproveitamento</Badge>}
                        {t.status === 'gerando' && <Badge variant="info">Montando…</Badge>}
                        {t.status === 'corrigindo' && <Badge variant="info">Corrigindo…</Badge>}
                        {t.status === 'pronto' && <Badge variant="warning">Em andamento</Badge>}
                        {t.status === 'erro' && <Badge variant="error">Falhou</Badge>}
                      </span>
                    </span>
                    {t.status === 'corrigida' && t.correction && (
                      <span className={cn('text-lg font-bold tabular-nums', t.correction.score10 >= cutoff ? 'text-success' : 'text-error')}>{pts(t.correction.score10)}/10</span>
                    )}
                    <ChevronRight className="size-4 shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>

          {/* Banco de peças */}
          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Library className="size-4 text-primary-text" /> Banco de peças
              </CardTitle>
              <Select value={bankArea} onChange={(e) => setBankArea(e.target.value as OabArea)} aria-label="Matéria do banco de peças" className="h-9 w-auto">
                {OAB_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {AREA_LABELS[a]}
                  </option>
                ))}
              </Select>
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {bank.map((p) => (
                <li key={p.piece} className="flex items-center gap-2 text-sm">
                  <span aria-hidden>{p.level === 'bom' ? '🟢' : p.level === 'pouco' ? '🟡' : '🔴'}</span>
                  <span className="flex-1 text-text">{p.piece}</span>
                  <span className="text-xs text-text-muted">{p.count ? `treinada ${p.count}x` : 'nunca treinada'}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {setup && <OabSetupModal open onClose={() => setSetup(null)} mode={setup} defaultArea={lastArea} />}
      <CutoffModal open={cutoffOpen} onClose={() => setCutoffOpen(false)} value={cutoff} />
    </>
  );
}

function SmartCard({ plan, doneCount }: { plan: ReturnType<typeof smartPlan>; doneCount: number }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const uid = useUid();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const r = await createTraining({ mode: 'inteligente', area: plan.area, kind: plan.kind, difficulty: 'fgv', timer: true, hints: false, piece: plan.piece, focus: plan.focus, reason: plan.reason, questions: 2 });
      qc.invalidateQueries({ queryKey: ['oabTrainings', uid] });
      navigate(`/simulador/oab/treinos/${r.id}`);
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível começar.'));
      setBusy(false);
    }
  };
  return (
    <div className={cn('flex h-full flex-col gap-2 rounded-xl border p-4', plan ? 'border-primary/50 bg-primary-soft/40' : 'border-dashed border-border')}>
      <span className="flex items-center gap-2 font-semibold text-text">🤖 Treino inteligente</span>
      {plan ? (
        <>
          <span className="text-sm text-text">{plan.reason}</span>
          <Button size="sm" className="mt-auto self-start" onClick={start} loading={busy}>
            Começar ({KIND_LABELS[plan.kind]} · {AREA_LABELS[plan.area].replace('Direito ', '')})
          </Button>
        </>
      ) : (
        <span className="text-sm text-text-muted">Disponível depois de 3 treinos corrigidos ({doneCount}/3). A IA analisa seus erros e escolhe o próximo exercício.</span>
      )}
    </div>
  );
}

function CutoffModal({ open, onClose, value }: { open: boolean; onClose: () => void; value: number }) {
  const { refreshProfile } = useAuth();
  const uid = useUid();
  const [v, setV] = useState(pts(value));
  const [saving, setSaving] = useState(false);
  useEffect(() => setV(pts(value)), [value, open]);
  const save = async () => {
    const n = Number(v.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 10) return toast.error('Use um número de 0 a 10.');
    setSaving(true);
    try {
      await updateDoc(doc(getDb(), 'users', uid), { 'settings.oabCutoff': Math.round(n * 100) / 100 });
      await refreshProfile();
      toast.success('Nota de corte salva.');
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nota de corte"
      description="Usada no resultado da prova completa (aprovado ou abaixo da nota de corte). Na OAB é 6,00."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <Input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" aria-label="Nota de corte" />
    </Modal>
  );
}
