import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../features/auth/session/authenticatedApi'
import { readStudentLive } from '../../features/student/studentLiveReads'
import { useLiveRevision, type Topic } from '../../lib/useLiveRevision'

type NoticeTopic = Topic | 'score_reminder' | 'attendance_reminder'
type Links = Partial<Record<NoticeTopic, readonly [string, string]>>
type Notice = { title?: string | null; body?: string | null; href?: string | null; id: number; topic: NoticeTopic; created_at: string; is_read: boolean }
type History = { items: Notice[]; unread: boolean; more: boolean }
export function useNotificationHistory(uid: number | undefined, links: Links, batchStudentReads = false) {
    const topics = links.exams ? Object.keys(links).filter(key => !key.endsWith('_reminder')) as Topic[] : []
    const live = useLiveRevision(Boolean(uid), 'notices', ...topics)
    const [onlyUnread, setOnlyUnread] = useState(false)
    const [cursor, setCursor] = useState<{ uid: number; before: number }>()
    const before = uid && cursor?.uid === uid ? cursor.before : undefined
    const [snapshot, setSnapshot] = useState<{ uid: number; before?: number; onlyUnread: boolean; data: History }>()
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
                setFailed(false)
            })
            .catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [uid, before, onlyUnread, live, reload, batchStudentReads])

    async function mark(ids: number[]) {
        if (!uid || saving || !ids.length) return
        setSaving(true)
        setSaveFailed(false)
        try {
            await authenticatedApi.put('/notifications/read', { ids })
            retry()
        } catch {
            setSaveFailed(true)
        } finally {
            setSaving(false)
        }
    }

    const own = uid && snapshot?.uid === uid ? snapshot : undefined
    const data = own && own.before === before && own.onlyUnread === onlyUnread ? own.data : undefined
    return {
        onlyUnread,
        filterUnread(value: boolean) {
            setCursor(undefined)
            setOnlyUnread(value)
            setFailed(false)
        },
        enabled: Boolean(uid), unread: own?.data.unread, data, links, failed, retry, saving, saveFailed, mark,
        older: data?.more && uid ? () => setCursor({ uid, before: data.items[data.items.length - 1].id }) : undefined,
        latest: before ? () => setCursor(undefined) : undefined,
    }
}
