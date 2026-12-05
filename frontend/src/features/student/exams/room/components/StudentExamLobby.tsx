'use client'

import { Clock3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import styles from './StudentExamAttempt.module.css'

type LobbyProps = {
    title: string
    durationMinutes: number
    /** Mốc mở phòng theo performance.now(), tính từ số giây máy chủ trả về để không lệch theo đồng hồ máy em. */
    opensAt: number
    starting: boolean
    error: string
    onStart: () => void
    onBack: () => void
}

function remainingSeconds(opensAt: number) {
    return Math.max(0, Math.ceil((opensAt - performance.now()) / 1000))
}

export function StudentExamLobby({ title, durationMinutes, opensAt, starting, error, onStart, onBack }: LobbyProps) {
    const [left, setLeft] = useState(() => remainingSeconds(opensAt))

    useEffect(() => {
        const timer = window.setInterval(() => {
            const next = remainingSeconds(opensAt)
            setLeft(next)
            if (next === 0) window.clearInterval(timer)
        }, 250)
        return () => window.clearInterval(timer)
    }, [opensAt])

    const minutes = Math.floor(left / 60)
    const seconds = String(left % 60).padStart(2, '0')

    return (
        <div className={styles.room}>
            <section className={styles.receipt} aria-labelledby="student-exam-lobby-title">
                <Clock3 aria-hidden="true" />
                <h2 id="student-exam-lobby-title">Phòng chờ · {title}</h2>
                <p>Đề và giờ làm bài bắt đầu đúng giờ mở phòng. Thời gian làm bài {durationMinutes} phút.</p>
                <p className={styles.timer} role="timer" aria-live={left === 0 ? 'polite' : 'off'}>
                    {left > 0 ? `${minutes}:${seconds}` : 'Đã đến giờ thi'}
                </p>
                <ul className={styles.lobbyRules}>
                    <li>Làm bài ở chế độ toàn màn hình. Thoát toàn màn hình hoặc chuyển tab sẽ được ghi lại.</li>
                    <li>Đáp án tự lưu trong lúc làm bài.</li>
                    <li>Hết giờ, hệ thống tự nộp theo đáp án đã lưu.</li>
                </ul>
                {error && <p className={styles.error} role="alert">{error}</p>}
                <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" className={styles.primary} disabled={left > 0 || starting} onClick={onStart}>
                        {starting ? 'Đang vào…' : 'Bắt đầu làm bài'}
                    </button>
                    <button type="button" className={styles.secondary} disabled={starting} onClick={onBack}>Về danh sách</button>
                </div>
            </section>
        </div>
    )
}
