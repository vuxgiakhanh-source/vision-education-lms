import { Bookmark, Grid2X2 } from 'lucide-react'
import type { StudentAnswers } from '../types/studentExamRoomTypes'
import { isAnswerComplete, type studentExamQuestions } from './studentExamQuestions'
import styles from './StudentExamAttempt.module.css'

export function StudentExamQuestionList({ entries, answers, marked, current, answered, onSelect }: {
    entries: ReturnType<typeof studentExamQuestions>
    answers: StudentAnswers
    marked: Set<string>
    current: number
    answered: number
    onSelect: (index: number) => void
}) {
    return (
        <aside className={styles.questionList} aria-labelledby="student-exam-list">
            <h2 id="student-exam-list"><Grid2X2 aria-hidden="true" />Danh sách câu hỏi</h2>
            <div className={styles.legend}><span>Đã làm ({answered})</span><span>Chưa làm ({entries.length - answered})</span>
                <span><Bookmark aria-hidden="true" />Đã đánh dấu ({marked.size})</span></div>
            <div className={styles.grid}>
                {entries.map(({ question, label, shortLabel }, index) => {
                    const done = isAnswerComplete(question, answers[question.id])
                    return (
                        <button key={question.id} type="button" aria-current={index === current ? 'step' : undefined}
                            aria-label={`${label}${done ? ', đã làm' : ''}${marked.has(question.id) ? ', đã đánh dấu' : ''}`}
                            data-answered={done || undefined} onClick={() => onSelect(index)}>
                            {shortLabel}{marked.has(question.id) && <Bookmark aria-hidden="true" />}
                        </button>
                    )
                })}
            </div>
            <div className={styles.progress}>
                <div><strong>Tiến độ làm bài</strong><strong>{answered} / {entries.length} câu</strong></div>
                <progress value={answered} max={Math.max(1, entries.length)} aria-label="Tiến độ làm bài" />
            </div>
        </aside>
    )
}
