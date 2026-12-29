import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../features/auth/session/authenticatedApi'
import { readStudentLive } from '../../features/student/studentLiveReads'
import { useLiveRevision, type Topic } from '../../lib/useLiveRevision'

type NoticeTopic = Topic | 'score_reminder' | 'attendance_reminder'
type Links = Partial<Record<NoticeTopic, readonly [string, string]>>
export type Notice = { title?: string | null; body?: string | null; href?: string | null; id: number; topic: NoticeTopic; created_at: string; is_read: boolean }
export type History = { items: Notice[]; unread: number; more: boolean }
// Dùng ngay dữ liệu chuông. Chỉ đọc thêm khi còn tin chưa đọc ngoài trang hiện tại.
export async function unreadPages(signal: AbortSignal) {
  const result: Notice[] = []
  let before: number | undefined
  while (!signal.aborted) {
    const { data }: { data: History } = await authenticatedApi.get<History>('/notifications', {
      params: { unread_only: true, before }, signal,
    })
    result.push(...data.items)
    const last = data.items.at(-1)?.id
    if (!data.more || !last || (before && last >= before)) break
    before = last
  }
  return result
}

export function useNotificationHistory(uid: number | undefined, links: Links, batchStudentReads = false) {
    const topics = links.exams ? Object.keys(links).filter(key => !key.endsWith('_reminder')) as Topic[] : []
    const live = useLiveRevision(Boolean(uid), 'notices', ...topics)
    const [onlyUnread, setOnlyUnread] = useState(false)
    const [cursor, setCursor] = useState<{ uid: number; before: number }>()
    const before = uid && cursor?.uid === uid ? cursor.before : undefined
    const [snapshot, setSnapshot] = useState<{ uid: number; before?: number; onlyUnread: boolean; data: History }>()
    const [newest, setNewest] = useState<{ uid: number; id: number }>()
    // Các tin mới nhất ở trang đầu, giữ nguyên khi người dùng lật trang hoặc lọc trong chuông.
    const [recent, setRecent] = useState<{ uid: number; items: Notice[] }>()
    const [failed, setFailed] = useState(false)
    const [saving, setSaving] = useState(false)
    const [saveFailed, setSaveFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const retry = () => setReload(n => n + 1)

    useEffect(() => {
        if (!uid) return
        const controller = new AbortController()
        const load = () => authenticatedApi.get<History>('/notifications', { params: { before, unread_only: onlyUnread || undefined }, signal: controller.signal })
            .then(({ data }) => data)
        const history = batchStudentReads && !onlyUnread && before === undefined
            ? readStudentLive('notifications', load, controller.signal)
            : load()
        history.then(data => {
                if (controller.signal.aborted) return
                setSnapshot({ uid, before, onlyUnread, data })
                if (before === undefined && !onlyUnread) setRecent({ uid, items: data.items })
                const id = before === undefined ? data.items[0]?.id : undefined
                if (id) setNewest(old => old?.uid === uid && old.id > id ? old : { uid, id })
                setFailed(false)
            })
            .catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [uid, before, onlyUnread, live, reload, batchStudentReads])

    async function save(body: { ids: number[] } | { up_to: number }) {
        if (!uid || saving) return false
        setSaving(true)
        setSaveFailed(false)
        try {
            await authenticatedApi.put('/notifications/read', body)
            setRecent(old => old && { ...old, items: old.items.map(item => ('ids' in body ? body.ids.includes(item.id) : item.id <= body.up_to) ? { ...item, is_read: true } : item) })
            retry()
            return true
        } catch {
            setSaveFailed(true)
            return false
        } finally {
            setSaving(false)
        }
    }

    const own = uid && snapshot?.uid === uid ? snapshot : undefined
    const data = own && own.before === before && own.onlyUnread === onlyUnread ? own.data : undefined
    return {
        uid, onlyUnread, snapshot: own?.data,
        recent: uid && recent?.uid === uid ? recent.items : undefined,
        filterUnread(value: boolean) {
            setCursor(undefined)
            setOnlyUnread(value)
            setFailed(false)
        },
        enabled: Boolean(uid), unread: own?.data.unread, data, links, failed, retry, saving, saveFailed,
        markIds: (ids: number[]) => save({ ids }),
        mark: (id: number) => save({ ids: [id] }),
        // Chỉ tới thông báo mới nhất đã tải, để tin vừa đến sau đó vẫn báo chưa đọc.
        markAll: newest && newest.uid === uid ? () => save({ up_to: newest.id }) : undefined,
        older: data?.more && uid ? () => setCursor({ uid, before: data.items[data.items.length - 1].id }) : undefined,
        latest: before ? () => setCursor(undefined) : undefined,
    }
}
