export type ReadQueue = { uid: number; ids: number[]; failures: number }

// /notifications/read nhận tối đa một trang. Gom các nhãn hiện cùng lúc trước khi gửi.
export const readBatchSize = 20
const delaysMs: readonly number[] = [100, 2000, 5000, 15000]

export function readDelay(failures: number): number | undefined {
  return delaysMs[failures]
}

export function enqueueReads(queue: ReadQueue | undefined, uid: number, ids: number[]): ReadQueue {
  const current = queue?.uid === uid ? queue : undefined
  const failures = current && readDelay(current.failures) !== undefined ? current.failures : 0
  return { uid, ids: Array.from(new Set([...(current?.ids ?? []), ...ids])), failures }
}

export function finishReads(queue: ReadQueue | undefined, uid: number, sent: number[], saved: boolean) {
  if (!queue || queue.uid !== uid) return queue
  if (!saved) return { ...queue, failures: queue.failures + 1 }
  // Trong lúc đợi máy chủ, học sinh có thể đã xem thêm tin khác.
  const ids = queue.ids.filter(id => !sent.includes(id))
  return ids.length ? { uid, ids, failures: 0 } : undefined
}
