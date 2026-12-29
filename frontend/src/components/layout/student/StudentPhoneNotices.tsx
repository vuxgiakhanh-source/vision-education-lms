'use client'

import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { usePhone } from '../../../lib/usePhone'
import { unreadPages, type History, type Notice, type useNotificationHistory } from '../NotificationHistory'
import { destination, type StudentNotice } from './studentNoticeTargets'
import { enqueueReads, finishReads, readBatchSize, readDelay, type ReadQueue } from './studentNoticeQueue'

const Notices = createContext<StudentNotice[]>([])
const NoticeHistory = createContext<ReturnType<typeof useNotificationHistory> | undefined>(undefined)
const Seen = createContext<(ids: number[]) => void>(() => {})

export function useStudentNotices() {
  return useContext(Notices)
}

export function useStudentNoticeHistory() {
  return useContext(NoticeHistory)
}

export function StudentNoticeProvider({ history, children }: {
  history: ReturnType<typeof useNotificationHistory>
  children: ReactNode
}) {
  const phone = usePhone()
  const { uid, snapshot, saving, markIds } = history
  const [extra, setExtra] = useState<{ source: History; items: Notice[] }>()
  const [queue, setQueue] = useState<ReadQueue>()
  const unread = snapshot?.items.filter(item => !item.is_read) ?? []
  const incomplete = Boolean(snapshot && snapshot.unread > unread.length)
  useEffect(() => {
    if (!phone || !snapshot || !incomplete) return
    const controller = new AbortController()
    void unreadPages(controller.signal).then(items => {
      if (!controller.signal.aborted) setExtra({ source: snapshot, items })
    }).catch(() => { /* Mất mạng vẫn dùng được trang chuông đã tải. */ })
    return () => controller.abort()
  }, [phone, snapshot, incomplete])

  const notices = phone ? (extra && extra.source === snapshot ? extra.items : unread).flatMap(destination) : []
  function enqueue(ids: number[]) {
    if (!uid) return
    setQueue(old => enqueueReads(old, uid, ids))
  }
  const flush = useEffectEvent(async () => {
    if (!uid || !queue || queue.uid !== uid || saving || !navigator.onLine) return
    const ids = queue.ids.slice(0, readBatchSize)
    const saved = await markIds(ids)
    setQueue(current => finishReads(current, uid, ids, saved))
  })
  useEffect(() => {
    if (!queue || queue.uid !== uid || saving) return
    const delay = readDelay(queue.failures)
    const timer = delay === undefined ? undefined : window.setTimeout(flush, delay)
    const reconnect = () => {
      window.clearTimeout(timer)
      void flush()
    }
    window.addEventListener('online', reconnect)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', reconnect)
    }
  }, [queue, saving, uid])

  return <Notices value={notices}>
    <NoticeHistory value={history}>
      <Seen value={enqueue}>{children}</Seen>
    </NoticeHistory>
  </Notices>
}

// Khi chuông gộp nhiều tệp hoặc mục gốc không còn, hiện đúng nội dung tin thay vì đánh dấu nhầm.
export function StudentNoticeSummary({ matches }: { matches: (item: StudentNotice) => boolean }) {
  const path = usePathname()
  const notice = useStudentNotices().find(item => item.path === path && matches(item))
  if (!notice) return null
  return <div className="mb-3 rounded-2xl bg-[#edf6ff] px-4 py-3 text-sm text-[#123862]">
    <strong>{notice.title}</strong> <StudentNewLabel matches={item => item.id === notice.id} />
    {notice.body && <p className="mt-1 wrap-anywhere">{notice.body}</p>}
  </div>
}

export const studentHighlight = ' has-[[data-student-new]]:bg-[#edf6ff]! max-sm:motion-safe:transition-colors max-sm:motion-safe:duration-700'

// IntersectionObserver vẫn báo nhãn nằm trong màn hình khi hộp thoại hoặc chuông che nó.
function labelExposed(label: HTMLElement) {
  const box = label.getBoundingClientRect()
  return label.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
}

export function StudentNewLabel({ matches }: { matches: (item: StudentNotice) => boolean }) {
  const path = usePathname()
  const ids = useStudentNotices().filter(item => item.path === path && matches(item)).map(item => item.id).join(',')
  const ref = useRef<HTMLSpanElement>(null)
  const seen = useContext(Seen)
  const acknowledge = useEffectEvent(() => seen(ids.split(',').map(Number)))

  useEffect(() => {
    const label = ref.current
    if (!label || !ids) return
    let timer: number | undefined
    let visible = false
    let acknowledged = false
    function update() {
      window.clearTimeout(timer)
      if (acknowledged || !visible || document.hidden || !label) return
      if (!labelExposed(label)) {
        timer = window.setTimeout(update, 1000)
        return
      }
      timer = window.setTimeout(() => {
        if (document.hidden || !labelExposed(label)) return update()
        acknowledged = true
        acknowledge()
      }, 3000)
    }
    // Không đánh dấu các mục dưới nếp gấp hoặc sau thanh điều hướng.
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.9
      update()
    }, { threshold: 0.9, rootMargin: '0px 0px -76px' })
    observer.observe(label)
    document.addEventListener('visibilitychange', update)
    document.addEventListener('toggle', update, true)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
      document.removeEventListener('toggle', update, true)
    }
  }, [ids])
  return ids ? <span key={ids} ref={ref} data-student-new="" className="inline-flex shrink-0 items-center rounded-full bg-[#d9ebff] px-2 py-1 align-middle text-[11px] leading-none font-bold text-[#1258a9] motion-safe:transition-colors motion-safe:duration-[1600ms] motion-safe:starting:bg-[#1966bd] motion-safe:starting:text-white">Mới</span> : null
}
