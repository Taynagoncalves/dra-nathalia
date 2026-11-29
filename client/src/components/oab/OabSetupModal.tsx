import { useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Field, Select } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUid } from '@/hooks/useUid';
import { cn } from '@/lib/cn';
import { friendlyError } from '@/lib/firebaseErrors';
import { AREA_LABELS, DIFFICULTY_LABELS, KIND_LABELS, MODE_LABELS, OAB_AREAS, PIECES } from '@/lib/oab';
import { createTraining } from '@/services/oab';
import type { OabArea, OabDifficulty, OabKind, OabMode } from '@/types/models';

export type SetupMode = Exclude<OabMode, 'oficial' | 'inteligente' | 'completa'>;

/** Tipo de exercício que cada modalidade permite. */
const KINDS_BY_MODE: Record<SetupMode, OabKind[]> = {
  simulado: ['peca', 'discursivas', 'completa', 'identificacao'],
  peca: ['peca'],
  discursivas: ['discursivas'],
  identificacao: ['identificacao'],
};

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-text">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors', value === o.value ? 'border-primary bg-primary text-on-primary' : 'border-border text-text hover:bg-primary-soft')}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Configuração do treino antes de começar: matéria, tipo, cronômetro, dificuldade e dicas. */
export function OabSetupModal({ open, onClose, mode, defaultArea }: { open: boolean; onClose: () => void; mode: SetupMode; defaultArea: OabArea }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const uid = useUid();
  const [area, setArea] = useState<OabArea>(defaultArea);
  const [kind, setKind] = useState<OabKind>(KINDS_BY_MODE[mode][0]!);
  const [difficulty, setDifficulty] = useState<OabDifficulty>('fgv');
  const [timer, setTimer] = useState(true);
  const [hints, setHints] = useState(false);
  const [piece, setPiece] = useState('');
  const [questions, setQuestions] = useState(4);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setKind(KINDS_BY_MODE[mode][0]!);
      setArea(defaultArea);
      setPiece('');
    }
  }, [open, mode, defaultArea]);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await createTraining({ mode, area, kind, difficulty, timer, hints, piece: kind === 'peca' && piece ? piece : null, questions });
      qc.invalidateQueries({ queryKey: ['oabTrainings', uid] });
      onClose();
      navigate(`/simulador/oab/treinos/${r.id}`);
    } catch (err) {
      toast.error(friendlyError(err, 'Não foi possível começar o treino.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={MODE_LABELS[mode]}
      description={mode === 'simulado' ? 'A IA cria um caso inédito no padrão da FGV e o espelho de correção antes de você começar.' : 'A IA cria o exercício e o espelho de correção. A peça nunca é revelada antes da sua resposta.'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={busy}>
            <Sparkles className="size-4" /> {busy ? 'Enviando…' : 'Começar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Matéria">
          {(id) => (
            <Select id={id} value={area} onChange={(e) => (setArea(e.target.value as OabArea), setPiece(''))}>
              {OAB_AREAS.map((a) => (
                <option key={a} value={a}>
                  {AREA_LABELS[a]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {KINDS_BY_MODE[mode].length > 1 && (
          <Choice label="Tipo de exercício" value={kind} onChange={setKind} options={KINDS_BY_MODE[mode].map((k) => ({ value: k, label: KIND_LABELS[k] }))} />
        )}
        {kind === 'completa' && <p className="-mt-2 text-xs text-text-muted">Como na prova: peça profissional (5,00) + 4 questões discursivas (1,25 cada), 5 horas.</p>}
        {kind === 'peca' && mode === 'peca' && (
          <Field label="Peça" hint="Deixe a IA escolher para treinar a identificação da peça também.">
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={piece} onChange={(e) => setPiece(e.target.value)}>
                <option value="">A IA escolhe (não revela qual)</option>
                {PIECES[area].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {kind === 'discursivas' && (
          <Choice label="Quantas questões" value={String(questions)} onChange={(v) => setQuestions(Number(v))} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))} />
        )}
        <Choice label="Dificuldade" value={difficulty} onChange={setDifficulty} options={(Object.keys(DIFFICULTY_LABELS) as OabDifficulty[]).map((d) => ({ value: d, label: DIFFICULTY_LABELS[d] }))} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Choice label="Cronômetro" value={timer ? 'sim' : 'nao'} onChange={(v) => setTimer(v === 'sim')} options={[{ value: 'sim', label: 'Com cronômetro' }, { value: 'nao', label: 'Sem cronômetro' }]} />
          <Choice label="Dicas" value={hints ? 'sim' : 'nao'} onChange={(v) => setHints(v === 'sim')} options={[{ value: 'nao', label: 'Sem dicas' }, { value: 'sim', label: 'Só se eu pedir' }]} />
        </div>
      </div>
    </Modal>
  );
}
