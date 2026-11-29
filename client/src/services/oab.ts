import type { OabArea, OabCategory, OabDifficulty, OabKind, OabMode } from '@/types/models';
import { apiFetch } from './api';

/** 2ª fase da OAB: tudo que usa a IA ou o espelho escondido passa pelo /server. */

export interface CreateTrainingInput {
  mode: Exclude<OabMode, 'oficial'>;
  area: OabArea;
  kind: OabKind;
  difficulty: OabDifficulty;
  timer: boolean;
  hints: boolean;
  piece?: string | null;
  questions?: number;
  focus?: OabCategory | null;
  reason?: string | null;
}

export const createTraining = (input: CreateTrainingInput) => apiFetch<{ id: string }>('/oab/trainings', { method: 'POST', json: input });
export const submitTraining = (id: string, timeSpentSec: number) => apiFetch<{ ok: true }>(`/oab/trainings/${id}/submit`, { method: 'POST', json: { timeSpentSec } });
export const getHint = (id: string, index: number) => apiFetch<{ hint: string }>(`/oab/trainings/${id}/hint`, { method: 'POST', json: { index } });
export const deleteTraining = (id: string) => apiFetch<{ ok: true }>(`/oab/trainings/${id}`, { method: 'DELETE' });
export const transcribeAnswer = (url: string, mimeType: string) =>
  apiFetch<{ text: string; legible: boolean; notes: string | null }>('/oab/transcribe', { method: 'POST', json: { url, mimeType } });

export const importOfficialExam = (input: { area: OabArea; examNumber: number; year?: number | null; provaUrl: string; padraoUrl: string }) =>
  apiFetch<{ id: string }>('/oab/exams', { method: 'POST', json: input });
export const trainOfficial = (examId: string, input: { part: 'completa' | 'peca' | 'questao'; questionNumber?: number; timer: boolean }) =>
  apiFetch<{ id: string }>(`/oab/exams/${examId}/train`, { method: 'POST', json: input });
export const deleteOfficialExam = (id: string) => apiFetch<{ ok: true }>(`/oab/exams/${id}`, { method: 'DELETE' });
