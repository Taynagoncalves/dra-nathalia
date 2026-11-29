import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Loader2, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/PageHeader';
import { isStaleJob } from '@/components/ui/AiProgress';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Breadcrumb } from '@/components/ui/Breadcrumb';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ErrorBlock, LoadingBlock } from '@/components/ui/States';
import { useOabExams } from '@/hooks/useOab';
import { useUid } from '@/hooks/useUid';
import { friendlyError } from '@/lib/firebaseErrors';
import { AREA_LABELS, OAB_AREAS, pts } from '@/lib/oab';
import { uploadToCloudinary } from '@/services/cloudinary/upload';
import { deleteOfficialExam, importOfficialExam, trainOfficial } from '@/services/oab';
import type { OabArea, OabExam } from '@/types/models';

/** Página oficial da FGV com as provas e os padrões de resposta do Exame de Ordem. */
const FGV_URL = 'https://oab.fgv.br/';

type TypeFilter = '' | 'peca' | 'questao' | 'completa';

/** Banco de provas oficiais da 2ª fase (enviadas pela pessoa, com o padrão de resposta da FGV). */
export default function OabExamsPage() {
  const exams = useOabExams();
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState<OabArea | ''>('');
  const [type, setType] = useState<TypeFilter>('');
  const [deleting, setDeleting] = useState<OabExam | null>(null);
  const qc = useQueryClient();
  const uid = useUid();

  const list = useMemo(
    () =>
      (exams.data ?? [])
        .filter((e) => !area || e.area === area)
        .filter((e) => !type || e.status !== 'pronto' || (type === 'peca' ? (e.pieces ?? 0) > 0 : type === 'questao' ? (e.questions ?? 0) > 0 : (e.pieces ?? 0) > 0 && (e.questions ?? 0) > 0))
        .sort((a, b) => b.examNumber - a.examNumber),
    [exams.data, area, type],
  );

  return (
    <>
      <Breadcrumb items={[{ label: 'Simulador Jurídico', to: '/simulador' }, { label: '2ª fase OAB', to: '/simulador/oab' }, { label: 'Provas oficiais' }]} />
      <PageHeader
        title="📝 Provas oficiais FGV"
        description="Provas anteriores da 2ª fase, corrigidas com o padrão de resposta oficial. O enunciado é usado como está na prova."
        actions={
          <>
            <a href={FGV_URL} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary')}>
              <ExternalLink className="size-4" /> Site da FGV (provas)
            </a>
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" /> Adicionar prova
            </Button>
          </>
        }
      />
      <Alert variant="info" className="mb-4">
        Baixe no site da FGV o <strong>caderno de prova</strong> da 2ª fase da sua matéria e o <strong>padrão de resposta</strong> do mesmo exame, e envie os dois. A plataforma não inventa enunciados nem critérios oficiais: tudo vem desses dois PDFs.
      </Alert>

      <Card className="mb-4 grid gap-2 p-3 sm:grid-cols-2">
        <Select value={area} onChange={(e) => setArea(e.target.value as OabArea | '')} aria-label="Matéria">
          <option value="">Todas as matérias</option>
          {OAB_AREAS.map((a) => (
            <option key={a} value={a}>
              {AREA_LABELS[a]}
            </option>
          ))}
        </Select>
        <Select value={type} onChange={(e) => setType(e.target.value as TypeFilter)} aria-label="Tipo">
          <option value="">Peça, questões e prova completa</option>
          <option value="peca">Com peça</option>
          <option value="questao">Com questões</option>
          <option value="completa">Prova completa</option>
        </Select>
      </Card>

      {exams.isLoading ? (
        <LoadingBlock />
      ) : exams.isError ? (
        <ErrorBlock error={exams.error} onRetry={() => exams.refetch()} />
      ) : !list.length ? (
        <Card>
          <EmptyState
            icon={FileText}
            title={exams.data?.length ? 'Nenhuma prova com esses filtros' : 'Nenhuma prova oficial ainda'}
            description="Adicione a prova e o padrão de resposta de um exame anterior (ex.: OAB 45, Direito Administrativo)."
            action={
              <Button onClick={() => setOpen(true)}>
                <Plus className="size-4" /> Adicionar prova
              </Button>
            }
          />
        </Card>
      ) : (
        <ul className="space-y-3">
          {list.map((e) => (
            <li key={e.id}>
              <ExamCard exam={e} onDelete={() => setDeleting(e)} />
            </li>
          ))}
        </ul>
      )}

      <AddExamModal open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Excluir esta prova do banco?"
        description="Os treinos já feitos com ela continuam no histórico."
        confirmLabel="Excluir"
        danger
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteOfficialExam(deleting.id);
            qc.invalidateQueries({ queryKey: ['oabExams', uid] });
          } catch (err) {
            toast.error(friendlyError(err));
          }
          setDeleting(null);
        }}
      />
    </>
  );
}

function ExamCard({ exam: e, onDelete }: { exam: OabExam; onDelete: () => void }) {
  const navigate = useNavigate();
  const [timer, setTimer] = useState(true);
  const [starting, setStarting] = useState<string | null>(null);
  const processing = e.status === 'processando' && !isStaleJob(e.jobStartedAt);
  const failed = e.status === 'erro' || (e.status === 'processando' && !processing);
  const piece = e.items.find((i) => i.kind === 'peca');
  const questions = e.items.filter((i) => i.kind === 'questao');

  const start = async (key: string, part: 'completa' | 'peca' | 'questao', questionNumber?: number) => {
    setStarting(key);
    try {
      const r = await trainOfficial(e.id, { part, questionNumber, timer });
      navigate(`/simulador/oab/treinos/${r.id}`);
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível começar.'));
      setStarting(null);
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text">
            OAB {e.examNumber}º Exame{e.year ? ` (${e.year})` : ''} — {AREA_LABELS[e.area]}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge variant="success">Prova oficial anterior · OAB/FGV</Badge>
            {processing && (
              <Badge variant="info">
                <Loader2 className="mr-1 size-3 animate-spin" /> Lendo a prova e o padrão…
              </Badge>
            )}
            {failed && <Badge variant="error">Falhou</Badge>}
            {piece && <Badge variant="neutral">Peça ({pts(piece.maxPoints)})</Badge>}
            {questions.length > 0 && <Badge variant="neutral">{questions.length} questões</Badge>}
          </div>
        </div>
        <Button variant="ghost" size="icon" className="size-8" onClick={onDelete} aria-label="Excluir prova">
          <Trash2 className="size-4" />
        </Button>
      </div>
      {failed && <Alert variant="error">{e.error ?? 'A leitura demorou demais e foi interrompida.'} O uso da IA foi devolvido; exclua e envie de novo.</Alert>}
      {e.status === 'pronto' && (
        <div className="flex flex-wrap items-center gap-2">
          {piece && questions.length > 0 && (
            <Button size="sm" onClick={() => start('completa', 'completa')} loading={starting === 'completa'}>
              <Play className="size-4" /> Prova completa
            </Button>
          )}
          {piece && (
            <Button size="sm" variant="secondary" onClick={() => start('peca', 'peca')} loading={starting === 'peca'}>
              Só a peça
            </Button>
          )}
          {questions.map((q) => (
            <Button key={q.number} size="sm" variant="secondary" onClick={() => start(`q${q.number}`, 'questao', q.number)} loading={starting === `q${q.number}`}>
              Questão {q.number}
            </Button>
          ))}
          <label className="ml-auto flex items-center gap-2 text-sm text-text-muted">
            <input type="checkbox" checked={timer} onChange={(ev) => setTimer(ev.target.checked)} className="accent-(--primary)" /> Com cronômetro
          </label>
        </div>
      )}
    </Card>
  );
}

function PdfPicker({ label, file, onPick }: { label: string; file: File | null; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex w-full items-center gap-2 rounded-lg border-2 border-dashed border-border p-3 text-left text-sm transition-colors hover:border-primary hover:bg-primary-soft/40"
      >
        <Upload className="size-4 shrink-0 text-primary-text" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-text">{file ? file.name : label}</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) f.type === 'application/pdf' ? onPick(f) : toast.error('Envie um PDF.');
          e.target.value = '';
        }}
      />
    </>
  );
}

function AddExamModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const uid = useUid();
  const [area, setArea] = useState<OabArea>('administrativo');
  const [examNumber, setExamNumber] = useState('');
  const [year, setYear] = useState('');
  const [prova, setProva] = useState<File | null>(null);
  const [padrao, setPadrao] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const submit = async () => {
    const n = Number(examNumber);
    if (!Number.isInteger(n) || n < 1) return toast.error('Informe o número do exame (ex.: 45).');
    if (!prova || !padrao) return toast.error('Envie os dois PDFs: a prova e o padrão de resposta.');
    try {
      setBusy('Enviando a prova…');
      const a = await uploadToCloudinary(prova, { purpose: 'oab' });
      setBusy('Enviando o padrão de resposta…');
      const b = await uploadToCloudinary(padrao, { purpose: 'oab' });
      setBusy('Começando a leitura…');
      await importOfficialExam({ area, examNumber: n, year: year ? Number(year) : null, provaUrl: a.url, padraoUrl: b.url });
      qc.invalidateQueries({ queryKey: ['oabExams', uid] });
      toast.success('Lendo a prova e o padrão de resposta. Você recebe um aviso quando estiver pronta.');
      onClose();
      setProva(null);
      setPadrao(null);
      setExamNumber('');
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível adicionar a prova.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title="Adicionar prova oficial"
      description="Baixe os dois PDFs no site da FGV (oab.fgv.br): o caderno da 2ª fase da sua matéria e o padrão de resposta."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={!!busy}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={!!busy}>
            {busy ?? 'Adicionar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Matéria">
            {(id) => (
              <Select id={id} value={area} onChange={(e) => setArea(e.target.value as OabArea)}>
                {OAB_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {AREA_LABELS[a].replace('Direito ', '')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Exame (número)">{(id) => <Input id={id} inputMode="numeric" value={examNumber} onChange={(e) => setExamNumber(e.target.value.replace(/\D/g, ''))} placeholder="45" maxLength={2} />}</Field>
          <Field label="Ano (opcional)">{(id) => <Input id={id} inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} placeholder="2025" maxLength={4} />}</Field>
        </div>
        <PdfPicker label="PDF da prova (caderno da 2ª fase)" file={prova} onPick={setProva} />
        <PdfPicker label="PDF do padrão de resposta" file={padrao} onPick={setPadrao} />
      </div>
    </Modal>
  );
}
