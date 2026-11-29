import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { userCol } from '../../lib/firestoreAdmin.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { generateStructured } from '../client.js';
import { assertOwnedUrl, type ItemKey } from './generate.js';

/* ── Resposta manuscrita: foto ou PDF → texto (para conferir e corrigir) ── */

export const transcribeSchema = z.object({ url: z.string().url(), mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) });

const Transcription = z.object({ text: z.string(), legible: z.boolean(), notes: z.string().nullable() });

export async function transcribeAnswer(uid: string, input: z.infer<typeof transcribeSchema>) {
  assertOwnedUrl(uid, input.url);
  const res = await fetch(input.url);
  if (!res.ok) throw new HttpError(422, `Não consegui baixar o arquivo (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 12 * 1024 * 1024) throw new HttpError(422, 'O arquivo passa de 12 MB. Tire uma foto com menos resolução.');
  return generateStructured({
    schema: Transcription,
    system: `Você transcreve, palavra por palavra, uma resposta manuscrita (ou digitalizada) de prova da 2ª fase da OAB.
- Transcreva EXATAMENTE o que está escrito, na ordem, mantendo parágrafos. Não corrija, não complete e não melhore o texto.
- Palavras ilegíveis: escreva [ilegível].
- legible: false se a maior parte não der para ler. notes: observações curtas (ex.: "página 2 cortada"), ou null.`,
    effort: 'low',
    maxTokens: 16000,
    content: [{ text: '', inline: { mimeType: input.mimeType, data: buf.toString('base64') } }],
  });
}

/* ── Dica (só se o treino permitir) ─────────────────────────────── */

export async function trainingHint(db: Firestore, uid: string, trainingId: string, index: number) {
  const ref = userCol(db, uid, 'oabTrainings').doc(trainingId);
  const t = await ref.get();
  if (!t.exists) throw new HttpError(404, 'Treino não encontrado.');
  if (!t.get('hints')) throw new HttpError(403, 'Este treino foi configurado sem dicas.');
  if (t.get('status') === 'corrigida') throw new HttpError(409, 'O treino já foi corrigido.');
  const key = await userCol(db, uid, 'oabKeys').doc(trainingId).get();
  const k = (key.get('items') as ItemKey[] | undefined)?.[index];
  if (!k?.hint) throw new HttpError(404, 'Não há dica para este item.');
  await ref.update({ hintsUsed: FieldValue.arrayUnion(index) });
  return { hint: k.hint };
}

/** Exclui o treino e o espelho dele. */
export async function deleteTraining(db: Firestore, uid: string, trainingId: string) {
  const batch = db.batch();
  batch.delete(userCol(db, uid, 'oabTrainings').doc(trainingId));
  batch.delete(userCol(db, uid, 'oabKeys').doc(trainingId));
  await batch.commit();
}

export async function deleteExam(db: Firestore, uid: string, examId: string) {
  const batch = db.batch();
  batch.delete(userCol(db, uid, 'oabExams').doc(examId));
  batch.delete(userCol(db, uid, 'oabKeys').doc(`exam_${examId}`));
  await batch.commit();
}
