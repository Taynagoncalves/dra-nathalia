import { useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { readyForAi } from '@/components/materials/MaterialCard';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { SubjectSelect } from '@/components/ui/SubjectSelect';
import { useMaterials } from '@/hooks/useMaterials';
import { useAiStatus } from '@/hooks/useQuizzes';
import { useTopics } from '@/hooks/useStudyData';
import { useUid } from '@/hooks/useUid';
import { BOARDS } from '@/lib/boards';
import { cn } from '@/lib/cn';
import { friendlyError } from '@/lib/firebaseErrors';
import { generateQuestions } from '@/services/questionsAi';
import type { QuizDifficulty, QuizFocus, QuizQuestionType, QuizSource } from '@/types/models';

type Origin = 'materia' | 'material' | 'tema' | 'erros';

const TYPES: { value: QuizQuestionType; label: string }[] = [
  { value: 'multipla', label: 'Múltipla escolha' },
  { value: 'certo_errado', label: 'Certo/errado' },
  { value: 'discursiva', label: 'Discursiva' },
  { value: 'lacunas', label: 'Lacunas' },
];
const DIFFICULTIES: { value: QuizDifficulty; label: string }[] = [
  { value: 'facil', label: 'Fácil' },
  { value: 'medio', label: 'Médio' },
  { value: 'dificil', label: 'Difícil' },
  { value: 'pegadinha', label: 'Pegadinha' },
  { value: 'oab', label: 'Nível OAB' },
  { value: 'concurso', label: 'Nível concurso' },
];
const ORIGINS: { value: Origin; label: string }[] = [
  { value: 'materia', label: 'Matéria ou assunto' },
  { value: 'material', label: 'Um material meu' },
  { value: 'tema', label: 'Tema livre' },
  { value: 'erros', label: 'Meus erros' },
];

const chip = (on: boolean) => cn('rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors', on ? 'border-primary bg-primary text-on-primary' : 'border-border text-text hover:bg-primary-soft');

/** "Gerar questões com IA": cria as questões e salva direto no banco (em segundo plano). */
export function GenerateQuestionsModal({ open, onClose, defaultSubjectId }: { open: boolean; onClose: () => void; defaultSubjectId?: string }) {
  const uid = useUid();
  const qc = useQueryClient();
  const ai = useAiStatus();
  const [subjectId, setSubjectId] = useState(defaultSubjectId ?? '');
  const [origin, setOrigin] = useState<Origin>('materia');
  const [topicId, setTopicId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [theme, setTheme] = useState('');
  const [count, setCount] = useState(10);
  const [types, setTypes] = useState<QuizQuestionType[]>(['multipla']);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('medio');
  const [focus, setFocus] = useState<QuizFocus>('geral');
  const [board, setBoard] = useState('');
  const [busy, setBusy] = useState(false);
  const topics = useTopics(subjectId || undefined);
  const materials = useMaterials(subjectId);
  const ready = (materials.data ?? []).filter(readyForAi);

  useEffect(() => {
    if (open && defaultSubjectId) setSubjectId(defaultSubjectId);
  }, [open, defaultSubjectId]);

  const source = (): QuizSource | null => {
    if (!subjectId) return null;
    if (origin === 'materia') return { type: 'subject', subjectId, topicId: topicId || null };
    if (origin === 'material') return materialId ? { type: 'material', subjectId, materialIds: [materialId] } : null;
    if (origin === 'tema') return theme.trim().length >= 3 ? { type: 'tema', subjectId, theme: theme.trim() } : null;
    return { type: 'errors', subjectId };
  };

  const submit = async () => {
    const s = source();
    if (!s) return;
    setBusy(true);
    try {
      await generateQuestions({ source: s, config: { count, types, difficulty, focus, board: board || null } });
      qc.invalidateQueries({ queryKey: ['questionImports', uid] });
      toast.success('Gerando as questões. Elas entram no banco sozinhas e você recebe um aviso.');
      onClose();
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível gerar as questões.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title="Gerar questões com IA"
      description="A IA cria questões com gabarito comentado (por que cada alternativa está certa ou errada) e salva direto no seu banco."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={busy} disabled={!source() || !types.length}>
            <Sparkles className="size-4" /> Gerar {count} questões
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {ai.data && !ai.data.configured && <Alert variant="warning">Falta a chave da IA no servidor (GEMINI_API_KEY).</Alert>}
        <Field label="Matéria">
          {(id) => <SubjectSelect id={id} value={subjectId} emptyLabel="Escolha…" onChange={(v) => (setSubjectId(v), setTopicId(''), setMaterialId(''))} />}
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-text">Com base em</legend>
          <div className="flex flex-wrap gap-1.5">
            {ORIGINS.map((o) => (
              <button key={o.value} type="button" aria-pressed={origin === o.value} onClick={() => setOrigin(o.value)} className={chip(origin === o.value)}>
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>

        {origin === 'materia' && (
          <Field label="Assunto (opcional)" hint="Usa os materiais prontos para a IA da matéria; sem materiais, usa o conhecimento jurídico consolidado.">
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!topics.data?.length}>
                <option value="">Matéria inteira</option>
                {topics.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {origin === 'material' &&
          (!subjectId ? (
            <p className="text-sm text-text-muted">Escolha a matéria para ver os materiais.</p>
          ) : !ready.length ? (
            <p className="text-sm text-text-muted">Nenhum material pronto para a IA nesta matéria (PDF, Word, PowerPoint ou anotação).</p>
          ) : (
            <Field label="Material">
              {(id) => (
                <Select id={id} value={materialId} onChange={(e) => setMaterialId(e.target.value)}>
                  <option value="">Escolha…</option>
                  {ready.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ))}
        {origin === 'tema' && (
          <Field label="Tema">{(id) => <Input id={id} value={theme} maxLength={300} onChange={(e) => setTheme(e.target.value)} placeholder="Ex.: Responsabilidade civil do Estado" />}</Field>
        )}
        {origin === 'erros' && <p className="text-sm text-text-muted">Questões novas sobre os assuntos em que você mais erra nesta matéria (caderno de erros).</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-text">Quantidade</legend>
            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 15, 20, 30].map((n) => (
                <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={chip(count === n)}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-text">Tipos</legend>
            <div className="flex flex-wrap gap-1.5">
              {TYPES.map((t) => {
                const on = types.includes(t.value);
                return (
                  <button key={t.value} type="button" aria-pressed={on} onClick={() => setTypes((l) => (on ? l.filter((x) => x !== t.value) : [...l, t.value]))} className={chip(on)}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Dificuldade">
            {(id) => (
              <Select id={id} value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuizDifficulty)}>
                {DIFFICULTIES.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Foco">
            {(id) => (
              <Select id={id} value={focus} onChange={(e) => setFocus(e.target.value as QuizFocus)}>
                <option value="geral">Geral</option>
                <option value="artigos">Só artigos de lei</option>
                <option value="jurisprudencia">Só jurisprudência</option>
                <option value="conceitos">Só conceitos</option>
              </Select>
            )}
          </Field>
          <Field label="Estilo da banca">
            {(id) => (
              <Select id={id} value={board} onChange={(e) => setBoard(e.target.value)}>
                <option value="">Sem banca</option>
                {BOARDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </div>
    </Modal>
  );
}
