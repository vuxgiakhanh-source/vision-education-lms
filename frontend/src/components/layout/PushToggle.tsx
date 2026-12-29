import { useEffect, useRef, useState } from 'react'
import { BellRing } from 'lucide-react'
import { getAccessToken } from '../../features/auth/session/accessToken'
import { authenticatedApi } from '../../features/auth/session/authenticatedApi'
import { disablePush, enablePush, syncAppBadge, syncPush, type PushState } from '../../lib/pushDevice'
import type { useNotificationHistory } from './NotificationHistory'

const row = 'flex flex-none items-center gap-[10px] border-b border-[#e5ebf4] bg-[#f4f8ff] py-[10px] pr-[14px] pl-[20px] text-[13px] text-[#405775]'
const button = 'ml-auto min-h-[36px] flex-none rounded-[18px] px-[14px] font-semibold disabled:opacity-60'

/** Khớp chuông trong LMS với biểu tượng và thanh thông báo của điện thoại. */
function usePhoneNotices({ uid, unread, data, retry }: ReturnType<typeof useNotificationHistory>) {
    const items = data?.items
    useEffect(() => {
        if (unread !== undefined) void syncAppBadge(unread, items?.filter(item => item.is_read).map(item => item.id) ?? [])
    }, [unread, items])

    const reload = useRef(retry)
    useEffect(() => { reload.current = retry })

    // Mở từ thông báo trên điện thoại: đánh dấu đã đọc như khi bấm trong chuông.
    useEffect(() => {
        if (!uid) return
        const read = (id: number) => authenticatedApi.put('/notifications/read', { ids: [id] })
            .then(() => reload.current()).catch(() => undefined)
        const url = new URL(window.location.href)
        const opened = Number(url.searchParams.get('notice'))
        if (Number.isSafeInteger(opened) && opened > 0) {
            url.searchParams.delete('notice')
            window.history.replaceState(window.history.state, '', url)
            void read(opened)
        }
        async function open(event: MessageEvent) {
            const notice = event.data as { type?: string; id?: number; href?: string } | null
            if (notice?.type !== 'open-notice' || !notice.href?.startsWith('/')) return
            // Đang thi thì chỉ đưa LMS lên trước, không rời bài.
            if (document.querySelector('[data-student-exam-active]')) return
            if (notice.id) await read(notice.id)
            window.location.assign(notice.href)
        }
        navigator.serviceWorker?.addEventListener('message', open)
        return () => navigator.serviceWorker?.removeEventListener('message', open)
    }, [uid])
}

/** Trạng thái thông báo đẩy của máy đang dùng, chung cho chuông và thẻ nhắc. */
export function usePush(history: ReturnType<typeof useNotificationHistory>) {
    usePhoneNotices(history)
    return useDevicePush(history.uid)
}

export function useDevicePush(uid: number | null | undefined) {
    const [push, setPush] = useState<{ state: PushState; publicKey?: string }>({ state: 'unsupported' })
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const { state, publicKey } = push

    useEffect(() => {
        const token = getAccessToken()
        if (!uid || !token) return
        const controller = new AbortController()
        syncPush(token, controller.signal)
            .then(result => { if (!controller.signal.aborted) setPush(result) })
            .catch(() => { /* Lần mở LMS sau thử lại. */ })
        return () => controller.abort()
    }, [uid])

    async function change(action: (token: string) => Promise<PushState>) {
        const token = getAccessToken()
        if (!token || busy) return
        setBusy(true)
        setFailed(false)
        try {
            const next = await action(token)
            setPush(old => ({ ...old, state: next }))
        } catch {
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return {
        state, busy, failed,
        enable: publicKey ? () => change(token => enablePush(token, publicKey)) : undefined,
        disable: () => change(disablePush),
    }
}

/** Bật hoặc tắt thông báo đẩy trên máy đang dùng. Ẩn khi trình duyệt hoặc máy chủ chưa hỗ trợ. */
export function PushToggle({ push }: { push: ReturnType<typeof usePush> }) {
    const { state, busy, failed, enable, disable } = push
    if (state === 'unsupported') return null
    if (state === 'install') return <p className={row}><BellRing size={18} className="flex-none" aria-hidden="true" />
        Thêm LMS vào Màn hình chính rồi mở từ biểu tượng để bật thông báo.</p>
    if (state === 'blocked') return <p className={row}><BellRing size={18} className="flex-none" aria-hidden="true" />
        Thông báo đang bị chặn. Mở cài đặt của điện thoại để cho phép.</p>
    return <div className={row}>
        <BellRing size={18} className="flex-none text-[#0c60bc]" aria-hidden="true" />
        <span role="status">{failed ? 'Chưa thực hiện được. Vui lòng thử lại.'
            : state === 'on' ? 'Máy này đang nhận thông báo.' : 'Nhận thông báo trên máy này.'}</span>
        {state === 'on'
            ? <button type="button" className={button + ' text-[#546781] hover:underline'} disabled={busy} onClick={disable}>Tắt</button>
            : enable && <button type="button" className={button + ' bg-[#0c60bc] text-white hover:bg-[#0a529f]'} disabled={busy}
                onClick={enable}>{busy ? 'Đang bật…' : 'Bật'}</button>}
    </div>
}
