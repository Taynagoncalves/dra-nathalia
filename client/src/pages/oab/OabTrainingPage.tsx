import { useQueryClient } from '@tanstack/react-query';
import { updateDoc } from 'firebase/firestore';
import { Clock, FileImage, Lightbulb, Loader2, Paperclip, Plus, Send, Trash2, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AnswerEditor } from '@/components/oab/AnswerEditor';
import { CorrectionReport } from '@/components/oab/CorrectionReport';
import { AiProgress, isStaleJob } from '@/components/ui/AiProgress';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Breadcrumb } from '@/components/ui/Breadcrumb';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ErrorBlock, LoadingBlock } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { useOabTraining } from '@/hooks/useOab';
import { useUid } from '@/hooks/useUid';
import { cn } from '@/lib/cn';
import { friendlyError } from '@/lib/firebaseErrors';
import { AREA_LABELS, DIFFICULTY_LABELS, LINE_LIMIT, MODE_LABELS, pts } from '@/lib/oab';
import { uploadToCloudinary } from '@/services/cloudinary/upload';
import { userDoc } from '@/services/firebase/db';
import { deleteTraining, getHint, submitTraining, transcribeAnswer } from '@/services/oab';
import type { OabAnswer, OabItem, OabTraining } from '@/types/models';
import NotFound from '../NotFound';

const clock = (s: number) => {
  const a = Math.abs(s);
  const h = Math.floor(a / 3600);
  const m = Math.floor((a % 3600) / 60);
  const sec = a % 60;
  return `${s < 0 ? '-' : ''}${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

export default function OabTrainingPage() {
  const { trainingId = '' } = useParams();
  const navigate = useNavigate();
  const t = useOabTraining(trainingId);

  if (t.isLoading) return <LoadingBlock label="Abrindo o treino…" />;
  if (t.isError) return <ErrorBlock error={t.error} onRetry={() => t.refetch()} />;
  if (!t.data) return <NotFound />;
  const d = t.data;
  const crumbs = <Breadcrumb items={[{ label: 'Simulador Jurídico', to: '/simulador' }, { label: '2ª fase OAB', to: '/simulador/oab' }, { label: d.status === 'gerando' ? 'Novo treino' : d.title }]} />;

  if (d.status === 'gerando' && !isStaleJob(d.jobStartedAt)) {
    return (
      <>
        {crumbs}
        <AiProgress
          title="Montando o seu exercício…"
          startedAt={d.jobStartedAt}
          typicalSec={d.kind === 'completa' ? 120 : 60}
          steps={['Escolhendo o tema e a medida cabível…', 'Criando o espelho de correção e a pontuação…', 'Escrevendo o caso no estilo FGV…', 'Conferindo se o enunciado não entrega a peça…']}
        />
      </>
    );
  }
  if (d.status === 'erro' || d.status === 'gerando') {
    return (
      <>
        {crumbs}
        <Card className="mx-auto mt-6 max-w-lg space-y-3 p-6">
          <Alert variant="error" title="O exercício não foi montado">
            {d.error ?? 'A geração demorou demais e foi interrompida.'} O uso da IA foi devolvido.
          </Alert>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              onClick={async () => {
                await deleteTraining(d.id).catch(() => {});
                navigate('/simulador/oab');
              }}
            >
              <Trash2 className="size-4" /> Descartar e voltar
            </Button>
          </div>
        </Card>
      </>
    );
  }
  if (d.status === 'corrigindo' && !isStaleJob(d.jobStartedAt)) {
    return (
      <>
        {crumbs}
        <AiProgress
          title="Corrigindo a sua prova…"
          startedAt={d.jobStartedAt}
          typicalSec={d.kind === 'completa' ? 180 : 80}
          steps={['Lendo a sua resposta…', 'Comparando com o espelho de correção…', 'Pontuando critério por critério…', 'Explicando cada ponto perdido…']}
        />
      </>
    );
  }
  if (d.status === 'corrigida' && d.correction) {
    return (
      <>
        {crumbs}
        <Header training={d} />
        <CorrectionReport training={d} />
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <ButtonLink to="/simulador/oab" variant="secondary">
            Meus treinos
          </ButtonLink>
          <ButtonLink to="/simulador/oab?novo=1">Novo treino</ButtonLink>
        </div>
      </>
    );
  }
  return (
    <>
      {crumbs}
      <ExamView training={d} onSubmitted={() => t.refetch()} />
    </>
  );
}

function Header({ training: d, right }: { training: OabTraining; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-bold tracking-wide text-text uppercase sm:text-xl">2ª fase OAB — {AREA_LABELS[d.area]}</h1>
        <div className="mt-1 flex flex-wrap gap-1.5">
          <Badge variant={d.source === 'oficial' ? 'success' : 'primary'}>{d.source === 'oficial' ? `Prova oficial anterior · ${d.examLabel ?? 'OAB/FGV'}` : MODE_LABELS[d.mode]}</Badge>
          {d.source !== 'oficial' && <Badge variant="neutral">{DIFFICULTY_LABELS[d.difficulty]}</Badge>}
          <Badge variant="neutral">Vale {pts(d.maxTotal ?? 0)} pontos</Badge>
        </div>
      </div>
      {right}
    </div>
  );
}

/** A prova: enunciado, área de resposta (com salvamento automático), cronômetro e envio. */
function ExamView({ training: d, onSubmitted }: { training: OabTraining; onSubmitted: () => void }) {
  const uid = useUid();
  const qc = useQueryClient();
  const [tab, setTab] = useState('0');
  const [answers, setAnswers] = useState<Record<string, OabAnswer>>(() => d.answers ?? {});
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [saveState, setSaveState] = useState<'salvo' | 'salvando' | 'erro'>('salvo');
  const [hints, setHints] = useState<Record<number, string>>({});
  const [hintLoading, setHintLoading] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(Date.now());
  const timers = useRef(new Map<string, number>());
  const latest = useRef(answers);
  latest.current = answers;
  const startedAt = useRef(d.startedAt ?? Date.now());

  // marca o início (para o cronômetro e o tempo gasto)
  useEffect(() => {
    if (!d.startedAt) updateDoc(userDoc(uid, 'oabTrainings', d.id), { startedAt: startedAt.current }).catch(() => {});
    const i = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(i);
  }, [d.id, d.startedAt, uid]);

  const save = useCallback(
    (key: string) => {
      window.clearTimeout(timers.current.get(key));
      timers.current.set(
        key,
        window.setTimeout(async () => {
          setSaveState('salvando');
          try {
            await updateDoc(userDoc(uid, 'oabTrainings', d.id), { [`answers.${key}`]: latest.current[key] ?? {} });
            setSaveState('salvo');
          } catch {
            setSaveState('erro');
          }
        }, 1200),
      );
    },
    [uid, d.id],
  );

  const setAnswer = (key: string, patch: Partial<OabAnswer>) => {
    setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch } }));
    save(key);
  };

  const flushAll = async () => {
    for (const t of timers.current.values()) window.clearTimeout(t);
    await updateDoc(userDoc(uid, 'oabTrainings', d.id), Object.fromEntries(Object.entries(latest.current).map(([k, v]) => [`answers.${k}`, v])));
  };

  const elapsed = Math.round((now - startedAt.current) / 1000);
  const remaining = d.durationMin * 60 - elapsed;

  const askHint = async (i: number) => {
    setHintLoading(i);
    try {
      const r = await getHint(d.id, i);
      setHints((h) => ({ ...h, [i]: r.hint }));
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setHintLoading(null);
    }
  };

  const submit = async () => {
    setSending(true);
    try {
      await flushAll();
      await submitTraining(d.id, elapsed);
      qc.invalidateQueries({ queryKey: ['oabTrainings', uid] });
      onSubmitted();
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível enviar.'));
      setSending(false);
    }
  };

  const items = d.items;
  const current = Number(tab);
  const item = items[current]!;

  return (
    <>
      <Header
        training={d}
        right={
          <div className="flex items-center gap-3">
            <span className="text-xs text-text-muted" aria-live="polite">
              {saveState === 'salvando' ? 'Salvando…' : saveState === 'erro' ? 'Erro ao salvar' : 'Resposta salva'}
            </span>
            {d.timer && (
              <span className={cn('flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums', remaining < 0 ? 'border-error text-error' : remaining < 600 ? 'border-warning text-warning' : 'border-border text-text')} aria-label="Tempo restante">
                <Clock className="size-4" /> {clock(remaining)}
              </span>
            )}
          </div>
        }
      />
      {d.reason && <Alert variant="info" title="Treino inteligente" className="mb-4">{d.reason}</Alert>}
      {d.correctionError && (
        <Alert variant="error" title="A correção não terminou" className="mb-4">
          {d.correctionError} Suas respostas continuam salvas: é só enviar de novo.
        </Alert>
      )}
      {d.timer && remaining < 0 && (
        <Alert variant="warning" className="mb-4">
          O tempo da prova acabou ({d.durationMin} min). Você ainda pode terminar e enviar; o tempo gasto aparece no histórico.
        </Alert>
      )}

      {items.length > 1 && (
        <Tabs
          className="mb-4"
          value={tab}
          onChange={setTab}
          items={items.map((it, i) => ({ value: String(i), label: it.kind === 'peca' ? 'Peça' : `Questão ${it.number}` }))}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card className="h-fit space-y-3 p-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <p className="text-xs font-semibold tracking-wide text-text-muted uppercase">
            {item.kind === 'peca' ? `Peça profissional · ${pts(item.maxPoints)} pontos` : item.kind === 'identificacao' ? 'Identificação de peça' : `Questão ${item.number} · ${pts(item.maxPoints)} pontos`}
          </p>
          <div className="text-[15px] leading-relaxed whitespace-pre-line text-text">{item.statement}</div>
          {item.subItems.length > 0 && (
            <ol className="space-y-2 border-t border-border pt-3 text-sm">
              {item.subItems.map((s) => (
                <li key={s.label} className="text-text">
                  <strong>
                    {s.label})
                  </strong>{' '}
                  {s.prompt} <span className="text-xs text-text-muted">({pts(s.points)})</span>
                </li>
              ))}
            </ol>
          )}
          {d.hints && (
            <div className="border-t border-border pt-3">
              {hints[current] ? (
                <Alert variant="info" title="Dica">
                  {hints[current]}
                </Alert>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => askHint(current)} loading={hintLoading === current}>
                  <Lightbulb className="size-4" /> Pedir uma dica
                </Button>
              )}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          {item.kind === 'questao' ? (
            item.subItems.map((s) => (
              <AnswerBlock
                key={`${current}${s.label}-${versions[`${current}${s.label}`] ?? 0}`}
                answerKey={`${current}${s.label}`}
                label={`Resposta do item ${s.label}`}
                answer={answers[`${current}${s.label}`] ?? {}}
                lineLimit={15}
                onChange={setAnswer}
                onReplaced={(k) => setVersions((v) => ({ ...v, [k]: (v[k] ?? 0) + 1 }))}
              />
            ))
          ) : (
            <AnswerBlock
              key={`${current}-${versions[String(current)] ?? 0}`}
              answerKey={String(current)}
              label={item.kind === 'peca' ? 'Sua peça' : 'Qual é a peça cabível? Justifique.'}
              answer={answers[String(current)] ?? {}}
              lineLimit={LINE_LIMIT[item.kind]}
              placeholder={item.kind === 'peca' ? 'Excelentíssimo(a) Senhor(a)… — escreva a peça completa (sem se identificar, como na prova).' : 'Ex.: A peça cabível é… porque…'}
              minHeight={item.kind === 'peca' ? '55vh' : '20vh'}
              onChange={setAnswer}
              onReplaced={(k) => setVersions((v) => ({ ...v, [k]: (v[k] ?? 0) + 1 }))}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {items.length > 1 ? (
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={current === 0} onClick={() => setTab(String(current - 1))}>
                  Anterior
                </Button>
                <Button variant="secondary" size="sm" disabled={current === items.length - 1} onClick={() => setTab(String(current + 1))}>
                  Próximo
                </Button>
              </div>
            ) : (
              <span />
            )}
            <Button onClick={() => setConfirm(true)} loading={sending}>
              <Send className="size-4" /> Finalizar e enviar para correção
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Finalizar a prova?"
        description={<UnansweredNote items={items} answers={answers} />}
        confirmLabel="Finalizar e enviar"
        onConfirm={() => {
          setConfirm(false);
          void submit();
        }}
      />
    </>
  );
}

function UnansweredNote({ items, answers }: { items: OabItem[]; answers: Record<string, OabAnswer> }) {
  const blank = items.flatMap((it, i) => (it.kind === 'questao' ? it.subItems.filter((s) => !answers[`${i}${s.label}`]?.text?.trim()).map((s) => `Questão ${it.number}, item ${s.label}`) : !answers[String(i)]?.text?.trim() ? [it.kind === 'peca' ? 'a peça' : 'a resposta'] : []));
  return (
    <>
      <p>Tem certeza que deseja finalizar? Após o envio, sua resposta será encaminhada para correção.</p>
      {blank.length > 0 && <p className="mt-2 text-warning">Em branco: {blank.join('; ')} (vale zero).</p>}
    </>
  );
}

/** Uma área de resposta: editor + anexos (foto/PDF) com transcrição pela IA. */
function AnswerBlock({
  answerKey,
  label,
  answer,
  lineLimit,
  placeholder,
  minHeight = '16vh',
  onChange,
  onReplaced,
}: {
  answerKey: string;
  label: string;
  answer: OabAnswer;
  lineLimit: number;
  placeholder?: string;
  minHeight?: string;
  onChange: (key: string, patch: Partial<OabAnswer>) => void;
  onReplaced: (key: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [transcribing, setTranscribing] = useState<string | null>(null);
  const files = answer.files ?? [];

  const attach = async (f: File | undefined) => {
    if (!f) return;
    const mime = f.type === 'application/pdf' ? 'application/pdf' : ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) ? f.type : null;
    if (!mime) return toast.error('Envie uma foto (JPG, PNG, WebP) ou um PDF.');
    if (f.size > 12 * 1024 * 1024) return toast.error('O arquivo passa de 12 MB.');
    setUploading(true);
    try {
      const asset = await uploadToCloudinary(f, { purpose: 'oab' });
      onChange(answerKey, { files: [...files, { url: asset.url, name: f.name, mimeType: mime }] });
      toast.success('Arquivo anexado. Toque em "Transcrever" para a IA ler a sua resposta.');
    } catch (err) {
      toast.error(friendlyError(err, 'Falha ao anexar.'));
    } finally {
      setUploading(false);
    }
  };

  const transcribe = async (url: string, mimeType: string) => {
    setTranscribing(url);
    try {
      const r = await transcribeAnswer(url, mimeType);
      if (!r.legible) toast.warning('A IA teve dificuldade para ler a letra. Confira a transcrição com atenção.');
      const html = `${answer.html ?? ''}${r.text
        .split(/\n+/)
        .filter((l) => l.trim())
        .map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`)
        .join('')}`;
      const text = `${answer.text ? `${answer.text}\n` : ''}${r.text}`;
      onChange(answerKey, { html, text });
      onReplaced(answerKey);
      toast.success(r.notes ? `Transcrito. ${r.notes}` : 'Transcrito! Confira o texto antes de enviar.');
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível transcrever.'));
    } finally {
      setTranscribing(null);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-text">{label}</p>
      <AnswerEditor initialHtml={answer.html ?? ''} onChange={(html, text) => onChange(answerKey, { html, text })} lineLimit={lineLimit} ariaLabel={label} placeholder={placeholder} minHeight={minHeight} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => input.current?.click()} loading={uploading}>
          <Paperclip className="size-4" /> Anexar foto ou PDF (resposta à mão)
        </Button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => (attach(e.target.files?.[0]), (e.target.value = ''))} />
        {files.map((f) => (
          <span key={f.url} className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-xs text-text">
            <FileImage className="size-3.5 text-primary-text" aria-hidden />
            <a href={f.url} target="_blank" rel="noopener noreferrer" className="max-w-[10rem] truncate hover:underline">
              {f.name}
            </a>
            <button type="button" onClick={() => transcribe(f.url, f.mimeType)} disabled={!!transcribing} className="flex items-center gap-1 font-medium text-primary-text hover:underline disabled:opacity-50">
              {transcribing === f.url ? <Loader2 className="size-3 animate-spin" /> : <Wand2 className="size-3" />} Transcrever
            </button>
            <button type="button" onClick={() => onChange(answerKey, { files: files.filter((x) => x.url !== f.url) })} aria-label={`Remover ${f.name}`} className="text-text-muted hover:text-error">
              <Plus className="size-3 rotate-45" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
