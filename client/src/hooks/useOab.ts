import { useQuery } from '@tanstack/react-query';
import { getDoc, getDocs, orderBy, query } from 'firebase/firestore';
import { docsWithId, docWithId, userCol, userDoc } from '@/services/firebase/db';
import type { OabExam, OabTraining } from '@/types/models';
import { useUid } from './useUid';

const busy = (s: string | undefined) => s === 'gerando' || s === 'corrigindo' || s === 'processando';

export function useOabTrainings() {
  const uid = useUid();
  return useQuery({
    queryKey: ['oabTrainings', uid],
    queryFn: async () => docsWithId<OabTraining>(await getDocs(query(userCol(uid, 'oabTrainings'), orderBy('createdAt', 'desc')))),
    refetchInterval: (q) => (q.state.data?.some((t) => busy(t.status)) ? 5000 : false),
  });
}

export function useOabTraining(id: string) {
  const uid = useUid();
  return useQuery({
    queryKey: ['oabTraining', uid, id],
    queryFn: async () => docWithId<OabTraining>(await getDoc(userDoc(uid, 'oabTrainings', id))),
    // enquanto a IA monta ou corrige, relê a cada 4 s
    refetchInterval: (q) => (busy(q.state.data?.status) ? 4000 : false),
  });
}

export function useOabExams() {
  const uid = useUid();
  return useQuery({
    queryKey: ['oabExams', uid],
    queryFn: async () => docsWithId<OabExam>(await getDocs(query(userCol(uid, 'oabExams'), orderBy('createdAt', 'desc')))),
    refetchInterval: (q) => (q.state.data?.some((e) => busy(e.status)) ? 5000 : false),
  });
}
