import { CheckCircle2, Circle, ExternalLink, FileUp, ListChecks, Loader2, Pencil, Play, Plus, RotateCcw, Search, Shuffle, Sparkles, Trash2, X, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ActionMenuButton } from '@/components/ui/ActionMenu';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/Feedback';
import { Input, Select } from '@/components/ui/Field';
import { ErrorBlock, LoadingBlock } from '@/components/ui/States';
import { SubjectSelect } from '@/components/ui/SubjectSelect';
import { useQueryClient } from '@tanstack/react-query';
import { useQuestionImports } from '@/hooks/useQuestionImports';
import { questionKeys, useLastResults, useQuestionMutations, useQuestions } from '@/hooks/useQuestions';
import { useUid } from '@/hooks/useUid';
import { examMeta } from '@/lib/boards';
import { friendlyError } from '@/lib/firebaseErrors';
import { commentQuestionAi } from '@/services/questionsAi';
import { useAllSubjects, useAllTopics, useProjects } from '@/hooks/useStudyData';
import { cn } from '@/lib/cn';
import {
  DIFFICULTY_LABELS,
  EMPTY_QUESTION_FILTERS,
  filterQuestions,
  QUESTION_TYPE_LABELS,
  shuffle,
  type LastResult,
  type QuestionFilters,
} from '@/lib/questions';
import { isUnfinished, loadSession, newSession } from '@/lib/solveSession';
import type { Difficulty, Question, QuestionType } from '@/types/models';
import { deleteDoc } from 'firebase/firestore';
import { userDoc } from '@/services/firebase/db';
import { GenerateQuestionsModal } from './GenerateQuestionsModal';
import { ImportQuestionsModal } from './ImportQuestionsModal';
import { QuestionFormModal } from './QuestionFormModal';

const PAGE = 30;

const RESULT_META: Record<LastResult, { label: string; icon: typeof Circle; className: string }> = {
  acertou: { label: 'Acertou na última', icon: CheckCircle2, className: 'text-success' },
  errou: { label: 'Errou na última', icon: XCircle, className: 'text-error' },
  nunca: { label: 'Nunca resolvida', icon: Circle, className: 'text-text-muted' },
};

/**
 * Banco de questões com filtros, resolução e "refazer as erradas".
 * Com `fixedSubjectId`, vira a aba "Questões" de uma matéria.
 */
export function QuestionBank({ fixedSubjectId }: { fixedSubjectId?: string }) {
  const navigate = useNavigate();
  const questions = useQuestions();
  const last = useLastResults();
  const subjects = useAllSubjects();
  const topics = useAllTopics();
  const projects = useProjects();
  const { remove } = useQuestionMutations();
  const imports = useQuestionImports();
  const uid = useUid();
  const qc = useQueryClient();
  const [importOpen, setImportOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [commenting, setCommenting] = useState<string | null>(null);

  const [filters, setFilters] = useState<QuestionFilters>({ ...EMPTY_QUESTION_FILTERS, subjectId: fixedSubjectId ?? '' });
  const [shuffled, setShuffled] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const [form, setForm] = useState<{ question?: Question } | null>(null);
  const [deleting, setDeleting] = useState<Question | null>(null);
  const pending = loadSession();

  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
  const subjectProject = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s.projectId])), [subjects.data]);
  const topicById = useMemo(() => new Map((topics.data ?? []).map((t) => [t.id, t])), [topics.data]);

  const all = questions.data ?? [];
  const filtered = useMemo(() => filterQuestions(all, filters, subjectProject, last), [all, filters, subjectProject, last]);
  const wrong = useMemo(
    () => filterQuestions(all, { ...filters, status: 'errou' }, subjectProject, last),
    [all, filters, subjectProject, last],
  );
  const topicOptions = (topics.data ?? []).filter((t) => t.subjectId === filters.subjectId);
  // bancas e anos que aparecem nas questões (para os filtros)
  const boards = useMemo(() => [...new Set(all.map((q) => q.examBoard).filter((b): b is string => !!b))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [all]);
  const years = useMemo(() => [...new Set(all.map((q) => q.examYear).filter((y): y is number => !!y))].sort((a, b) => b - a), [all]);
  const openImports = (imports.data ?? []).filter((i) => i.status === 'processando' || i.status === 'revisar');
  const failedGenerations = (imports.data ?? []).filter((i) => i.origin === 'ia' && i.status === 'erro');
  // quando uma geração com IA termina, as questões novas já estão no banco: recarrega a lista
  const running = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set((imports.data ?? []).filter((i) => i.status === 'processando').map((i) => i.id));
    if ([...running.current].some((id) => !now.has(id))) qc.invalidateQueries({ queryKey: questionKeys.questions(uid) });
    running.current = now;
  }, [imports.data, qc, uid]);

  const comment = async (q: Question) => {
    setCommenting(q.id);
    try {
      const r = await commentQuestionAi(q.id, !!q.explanation?.trim());
      await qc.invalidateQueries({ queryKey: questionKeys.questions(uid) });
      toast.success(r.disagrees ? 'Comentário pronto — a IA desconfia do gabarito: confira.' : 'Comentário da IA salvo na questão.');
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível comentar agora.'));
    } finally {
      setCommenting(null);
    }
  };
  const set = <K extends keyof QuestionFilters>(k: K, v: QuestionFilters[K]) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setLimit(PAGE);
  };
  const activeFilters = Object.entries(filters).some(([k, v]) => v && !(k === 'subjectId' && fixedSubjectId));
  const returnTo = fixedSubjectId ? `/materias/${fixedSubjectId}?aba=questoes` : '/questoes';

  const start = (list: Question[], title: string) => {
    if (!list.length) return;
    const ids = (shuffled ? shuffle(list) : list).map((q) => q.id);
    newSession(ids, title, returnTo);
    navigate('/questoes/resolver');
  };

  if (questions.isLoading) return <LoadingBlock label="Carregando questões…" />;
  if (questions.isError) return <ErrorBlock error={questions.error} onRetry={() => questions.refetch()} />;

  return (
    <div className="space-y-4">
      {isUnfinished(pending) && (
        <Alert variant="info" title="Resolução em andamento">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {pending!.title}: {pending!.results.length} de {pending!.ids.length} respondidas.
            </span>
            <Button size="sm" onClick={() => navigate('/questoes/resolver')}>
              Continuar
            </Button>
          </div>
        </Alert>
      )}

      {openImports.filter((i) => i.origin === 'ia').map((i) => (
        <Alert key={i.id} variant="info" title="Gerando questões com IA">
          <span className="flex items-center gap-1.5">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {i.title} — elas entram no banco sozinhas; você recebe um aviso quando terminar.
          </span>
        </Alert>
      ))}
      {failedGenerations.map((i) => (
        <Alert key={i.id} variant="error" title="As questões não foram geradas">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{i.error ?? 'A IA não respondeu.'} O uso da IA foi devolvido.</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await deleteDoc(userDoc(uid, 'questionImports', i.id)).catch(() => {});
                qc.invalidateQueries({ queryKey: ['questionImports', uid] });
              }}
            >
              Fechar
            </Button>
          </div>
        </Alert>
      ))}
      {openImports.filter((i) => i.origin !== 'ia').map((i) => (
        <Alert key={i.id} variant="info" title={i.status === 'processando' ? 'Importando questões' : 'Questões importadas esperando revisão'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              {i.status === 'processando' && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {i.title}
              {i.status === 'processando' ? ` · parte ${Math.min(i.progress.done + 1, i.progress.total)} de ${i.progress.total}` : ` · ${i.questions.length} questões`}
            </span>
            <Button size="sm" variant="secondary" onClick={() => navigate(`/questoes/importar/${i.id}`)}>
              {i.status === 'processando' ? 'Acompanhar' : 'Revisar'}
            </Button>
          </div>
        </Alert>
      ))}

      {/* Ações */}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setGenerateOpen(true)}>
          <Sparkles className="size-4" /> Gerar questões com IA
        </Button>
        <Button variant="secondary" onClick={() => setForm({})}>
          <Plus className="size-4" /> Nova questão
        </Button>
        <Button variant="secondary" onClick={() => setImportOpen(true)}>
          <FileUp className="size-4" /> Importar prova
        </Button>
        <Button variant="secondary" disabled={!filtered.length} onClick={() => start(filtered, activeFilters ? 'Questões filtradas' : 'Todas as questões')}>
          <Play className="size-4" /> Resolver {filtered.length ? `(${filtered.length})` : ''}
        </Button>
        <Button variant="secondary" disabled={!wrong.length} onClick={() => start(wrong, 'Refazer as erradas')}>
          <RotateCcw className="size-4" /> Refazer erradas {wrong.length ? `(${wrong.length})` : ''}
        </Button>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={shuffled} onChange={(e) => setShuffled(e.target.checked)} className="accent-(--primary)" />
          <Shuffle className="size-4" /> Embaralhar
        </label>
      </div>

      {/* Filtros */}
      <Card className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <Input value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Buscar no enunciado…" aria-label="Buscar questões" className="pl-9" />
        </div>
        {!fixedSubjectId && (
          <>
            <Select value={filters.projectId} onChange={(e) => setFilters((f) => ({ ...f, projectId: e.target.value, subjectId: '', topicId: '' }))} aria-label="Projeto">
              <option value="">Todos os projetos</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <SubjectSelect
              value={filters.subjectId}
              projectId={filters.projectId || undefined}
              emptyLabel="Todas as matérias"
              aria-label="Matéria"
              onChange={(v) => setFilters((f) => ({ ...f, subjectId: v, topicId: '' }))}
            />
          </>
        )}
        <Select value={filters.topicId} onChange={(e) => set('topicId', e.target.value)} disabled={!topicOptions.length} aria-label="Assunto">
          <option value="">{filters.subjectId ? 'Todos os assuntos' : 'Assunto (escolha a matéria)'}</option>
          {topicOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <Select value={filters.difficulty} onChange={(e) => set('difficulty', e.target.value as Difficulty | '')} aria-label="Dificuldade">
          <option value="">Qualquer dificuldade</option>
          {(Object.keys(DIFFICULTY_LABELS) as Difficulty[]).map((d) => (
            <option key={d} value={d}>
              {DIFFICULTY_LABELS[d]}
            </option>
          ))}
        </Select>
        <Select value={filters.type} onChange={(e) => set('type', e.target.value as QuestionType | '')} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
        <Select value={filters.status} onChange={(e) => set('status', e.target.value as LastResult | '')} aria-label="Situação">
          <option value="">Qualquer situação</option>
          {(Object.keys(RESULT_META) as LastResult[]).map((r) => (
            <option key={r} value={r}>
              {RESULT_META[r].label}
            </option>
          ))}
        </Select>
        <Select value={filters.board} onChange={(e) => set('board', e.target.value)} aria-label="Banca">
          <option value="">Todas as bancas</option>
          {boards.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
          <option value="_sem">Sem banca (questões minhas)</option>
        </Select>
        <Select value={filters.year} onChange={(e) => set('year', e.target.value)} disabled={!years.length} aria-label="Ano da prova">
          <option value="">Qualquer ano</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </Select>
        <Input value={filters.institution} onChange={(e) => set('institution', e.target.value)} placeholder="Órgão (OAB, TJSP…)" aria-label="Órgão" />
        {activeFilters && (
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => setFilters({ ...EMPTY_QUESTION_FILTERS, subjectId: fixedSubjectId ?? '' })}
          >
            <X className="size-3.5" /> Limpar filtros
          </Button>
        )}
      </Card>

      {/* Lista */}
      {all.length === 0 || (fixedSubjectId && !filtered.length && !activeFilters) ? (
        <Card>
          <EmptyState
            icon={ListChecks}
            title="Nenhuma questão ainda"
            description="Gere questões com a IA, importe uma prova oficial ou cadastre as suas. Ao resolver, cada resposta fica registrada no seu desempenho."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setGenerateOpen(true)}>
                  <Sparkles className="size-4" /> Gerar questões com IA
                </Button>
                <Button variant="secondary" onClick={() => setForm({})}>
                  <Plus className="size-4" /> Criar uma questão
                </Button>
              </div>
            }
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState icon={Search} title="Nenhuma questão com esses filtros" />
        </Card>
      ) : (
        <>
          <p className="text-xs text-text-muted">
            {filtered.length} {filtered.length === 1 ? 'questão' : 'questões'}
          </p>
          <ul className="space-y-2">
            {filtered.slice(0, limit).map((q) => {
              const result = RESULT_META[last.get(q.id)?.result ?? 'nunca'];
              const ResultIcon = result.icon;
              const subject = subjectById.get(q.subjectId);
              const topic = q.topicId ? topicById.get(q.topicId) : undefined;
              return (
                <li key={q.id}>
                  <Card className="flex gap-3 p-4">
                    <ResultIcon className={cn('mt-0.5 size-5 shrink-0', result.className)} aria-label={result.label} />
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="line-clamp-3 text-sm whitespace-pre-line text-text">{q.statement}</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {!fixedSubjectId && subject && <Badge variant="primary">{subject.name}</Badge>}
                        {topic && <Badge variant="neutral">{topic.name}</Badge>}
                        <Badge variant="neutral">{QUESTION_TYPE_LABELS[q.type]}</Badge>
                        <Badge variant={q.difficulty === 'dificil' ? 'warning' : 'neutral'}>{DIFFICULTY_LABELS[q.difficulty]}</Badge>
                        {examMeta(q) && <Badge variant="info">{examMeta(q)}</Badge>}
                        {commenting === q.id && (
                          <span className="inline-flex items-center gap-1 text-xs text-text-muted">
                            <Loader2 className="size-3 animate-spin" /> comentando…
                          </span>
                        )}
                        {q.externalUrl && (
                          <a href={q.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary-text hover:underline">
                            <ExternalLink className="size-3" /> link
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-start gap-1">
                      <Button variant="ghost" size="icon" className="size-8" aria-label="Resolver esta questão" onClick={() => start([q], 'Questão avulsa')}>
                        <Play className="size-4" />
                      </Button>
                      <ActionMenuButton
                        label="Ações da questão"
                        actions={[
                          { label: 'Resolver', icon: <Play className="size-4" />, onSelect: () => start([q], 'Questão avulsa') },
                          { label: 'Editar', icon: <Pencil className="size-4" />, onSelect: () => setForm({ question: q }) },
                          {
                            label: q.explanation?.trim() ? 'Refazer comentário com IA' : 'Comentar com IA',
                            icon: <Sparkles className="size-4" />,
                            onSelect: () => void comment(q),
                          },
                          { label: 'Excluir', icon: <Trash2 className="size-4" />, onSelect: () => setDeleting(q), danger: true, separator: true },
                        ]}
                      />
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
          {filtered.length > limit && (
            <div className="text-center">
              <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>
                Mostrar mais ({filtered.length - limit})
              </Button>
            </div>
          )}
        </>
      )}

      <QuestionFormModal
        open={!!form}
        onClose={() => setForm(null)}
        question={form?.question}
        defaultSubjectId={fixedSubjectId ?? (filters.subjectId || undefined)}
      />
      <GenerateQuestionsModal open={generateOpen} onClose={() => setGenerateOpen(false)} defaultSubjectId={fixedSubjectId ?? (filters.subjectId || undefined)} />
      <ImportQuestionsModal open={importOpen} onClose={() => setImportOpen(false)} defaultSubjectId={fixedSubjectId ?? (filters.subjectId || undefined)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Excluir esta questão?"
        description="As tentativas já feitas continuam contando no seu desempenho."
        confirmLabel="Excluir"
        danger
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id, { onSuccess: () => toast.success('Questão excluída.') });
          setDeleting(null);
        }}
      />
    </div>
  );
}
