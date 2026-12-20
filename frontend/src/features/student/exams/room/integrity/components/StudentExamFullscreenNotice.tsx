import { Maximize } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import styles from '../../../../../../components/exams/StudentExamAttempt.module.css'

/** Che màn làm bài khi em thoát toàn màn hình; đồng hồ vẫn chạy. */
export function StudentExamFullscreenNotice({ onResume }: { onResume: () => Promise<boolean> }) {
    const [failed, setFailed] = useState(false)
    const button = useRef<HTMLButtonElement>(null)
    useEffect(() => { button.current?.focus() }, [])
    return (
        <section className={styles.fullscreenNotice} aria-labelledby="student-exam-fullscreen">
            <Maximize aria-hidden="true" />
            <h1 id="student-exam-fullscreen">Bật toàn màn hình để làm tiếp</h1>
            <p>Đồng hồ vẫn chạy trong lúc bạn bật lại toàn màn hình.</p>
            {failed && <p role="alert">Trình duyệt chưa bật được toàn màn hình. Hãy thử lại.</p>}
            <button ref={button} type="button" className={styles.primary} onClick={async () => {
                setFailed(false)
                setFailed(!await onResume())
            }}>
                Tiếp tục toàn màn hình
            </button>
        </section>
    )
}
