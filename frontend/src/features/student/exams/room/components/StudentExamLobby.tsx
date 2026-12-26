'use client'

import { Clock3 } from 'lucide-react'
import { isAxiosError } from 'axios'
import { useEffect, useState } from 'react'
import { preparePdfViewer } from '../../../../../components/exams/ExamPdf'
import { loadLobby, preloadLobbyPdf, watchLobby } from '../services/studentExamRoomService'
import { StudentPhoneTitle } from '../../../../../components/layout/student/StudentPhoneTitle'
import type { LobbyState } from '../types/studentExamRoomTypes'
import * as ui from '../../../../../components/exams/studentExamClasses'

type LobbyProps = {
    title: string
    examId: number
    starting: boolean
    error: string
    onStart: () => void
    onBack: () => void
}

function remainingSeconds(opensAt: number) {
    return Math.max(0, Math.ceil((opensAt - performance.now()) / 1000))
}

export function StudentExamLobby({ title, examId, starting, error, onStart, onBack }: LobbyProps) {
    const [room, setRoom] = useState<LobbyState>()
    const [left, setLeft] = useState(0)
    const [connected, setConnected] = useState(false)

    useEffect(() => {
        let request: AbortController | undefined
        let retry: number | undefined
        let watchdog: number | undefined
        let clock: number | undefined
        let ended = false
        let requestedPdf = false

        function receive(value: LobbyState) {
            window.clearInterval(clock)
            setRoom(value)
            setConnected(true)
            ended = ['closed', 'cancelled', 'unavailable'].includes(value.state)
            if (value.state === 'lobby') {
                if (!requestedPdf && Date.parse(value.opens_at) - Date.parse(value.server_now) > 5000) {
                    requestedPdf = true
                    preloadLobbyPdf(examId, () => { void preparePdfViewer().catch(() => {}) })
                }
                const opensAt = performance.now() + Date.parse(value.opens_at) - Date.parse(value.server_now)
                setLeft(remainingSeconds(opensAt))
                clock = window.setInterval(() => setLeft(remainingSeconds(opensAt)), 250)
            }
        }

        async function connect() {
            if (ended || document.hidden || !navigator.onLine) return
            const current = new AbortController()
            request = current
            let received = false
            watchdog = window.setTimeout(() => current.abort(), 4000)
            try {
                await watchLobby(examId, current.signal, value => {
                    received = true
                    window.clearTimeout(watchdog)
                    watchdog = window.setTimeout(() => current.abort(), 12_000)
                    receive(value)
                })
            } catch (reason) {
                if (request !== current) return
                if (isAxiosError(reason) && reason.response?.status === 403) receive({ state: 'unavailable' })
            }
            if (request !== current || ended) return
            window.clearTimeout(watchdog)
            if (!received || current.signal.aborted) {
                const fallback = new AbortController()
                request = fallback
                try {
                    const value = await loadLobby(examId, fallback.signal)
                    if (request !== fallback) return
                    receive(value)
                } catch {
                    if (request !== fallback) return
                    setConnected(false)
                }
            }
            if (!ended) retry = window.setTimeout(connect, received ? 200 : 1200)
        }

        function stop() {
            window.clearTimeout(retry)
            window.clearTimeout(watchdog)
            window.clearInterval(clock)
            request?.abort()
            request = undefined
        }
        function resume() {
            stop()
            setConnected(false)
            void connect()
        }
        void connect()
        document.addEventListener('visibilitychange', resume)
        window.addEventListener('online', resume)
        window.addEventListener('offline', resume)
        return () => {
            stop()
            document.removeEventListener('visibilitychange', resume)
            window.removeEventListener('online', resume)
            window.removeEventListener('offline', resume)
        }
    }, [examId])

    const minutes = Math.floor(left / 60)
    const seconds = String(left % 60).padStart(2, '0')
    const notice = room?.state === 'cancelled' ? 'Giáo viên đã hủy kỳ thi.'
        : room?.state === 'closed' ? 'Phòng thi đã đóng.'
        : room?.state === 'unavailable' ? 'Bạn không còn quyền vào phòng thi này.'
        : room?.state === 'upcoming' ? 'Giờ thi đã thay đổi. Phòng chờ chưa mở.' : ''
    const ready = connected && room?.state === 'open'

    return (
        <div className={ui.room + ' max-sm:min-h-0 max-sm:bg-none'}>
            <StudentPhoneTitle title="Phòng chờ" focus />
            <section className={ui.receipt} aria-labelledby="student-exam-lobby-title">
                <Clock3 aria-hidden="true" />
                <h2 id="student-exam-lobby-title"><span className="max-sm:hidden">Phòng chờ · </span>{title}</h2>
                {notice && <p role="status">{notice}</p>}
                {!notice && room && room.state !== 'unavailable' && <p>Thời gian làm bài {room.duration_minutes} phút.</p>}
                {!notice && <>
                <p className={ui.timer(false)} role="timer" aria-live={left === 0 ? 'polite' : 'off'}>
                    {!connected ? 'Đang đồng bộ giờ thi…' : ready ? 'Đã đến giờ thi'
                        : left > 0 ? `${minutes}:${seconds}` : 'Đang xác nhận giờ mở…'}
                </p>
                <ul className={ui.lobbyRules}>
                    <li>Làm bài ở chế độ toàn màn hình. Thoát toàn màn hình hoặc chuyển tab sẽ được ghi lại.</li>
                    <li>Đáp án tự lưu trong lúc làm bài.</li>
                    <li>Hết giờ, hệ thống tự nộp theo đáp án đã lưu.</li>
                </ul>
                </>}
                {error && ready && <p className={ui.error} role="alert">{error}</p>}
                <div className="flex flex-wrap justify-center gap-2">
                    {!notice && <button type="button" className={ui.primary} disabled={!ready || starting} onClick={onStart}>
                        {starting ? 'Đang vào…' : 'Bắt đầu làm bài'}
                    </button>}
                    <button type="button" className={ui.secondary} disabled={starting} onClick={onBack}>Về danh sách</button>
                </div>
            </section>
        </div>
    )
}
