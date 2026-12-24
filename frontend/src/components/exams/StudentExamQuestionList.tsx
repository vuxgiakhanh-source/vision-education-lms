import { Bookmark, Grid2X2 } from 'lucide-react'
import type { ExamAnswers } from './examPaperTypes'
import { isAnswerComplete, type studentExamQuestions } from './studentExamQuestions'
import * as ui from './studentExamClasses'

export function StudentExamQuestionList({ entries, answers, marked, current, answered, onSelect }: {
    entries: ReturnType<typeof studentExamQuestions>
    answers: ExamAnswers
    marked: Set<string>
    current: number
    answered: number
    onSelect: (index: number) => void
}) {
    return (
        <aside className={ui.questionList} aria-labelledby="student-exam-list">
            <h2 id="student-exam-list" className={ui.questionListHeading}><Grid2X2 className={ui.questionListIcon} aria-hidden="true" />Danh sách câu hỏi</h2>
            <div className={ui.legend}><span className={ui.legendDone}>Đã làm ({answered})</span><span className={ui.legendTodo}>Chưa làm ({entries.length - answered})</span>
                <span className={ui.legendMarked}><Bookmark className={ui.legendIcon} aria-hidden="true" />Đã đánh dấu ({marked.size})</span></div>
            <div className={ui.grid}>
                {entries.map(({ question, label, shortLabel }, index) => {
                    const done = isAnswerComplete(question, answers[question.id])
                    return (
                        <button key={question.id} type="button"
                            className={ui.gridButton({ current: index === current, answered: done, marked: marked.has(question.id) })}
                            aria-current={index === current ? 'step' : undefined}
                            aria-label={`${label}${done ? ', đã làm' : ''}${marked.has(question.id) ? ', đã đánh dấu' : ''}`}
                            data-answered={done || undefined} onClick={() => onSelect(index)}>
                            {shortLabel}{marked.has(question.id) && <Bookmark className={ui.gridMarkIcon} aria-hidden="true" />}
                        </button>
                    )
                })}
            </div>
            <div className={ui.progress}>
                <div className={ui.progressRow}><strong>Tiến độ làm bài</strong><strong>{answered} / {entries.length} câu</strong></div>
                <progress className={ui.progressBar} value={answered} max={Math.max(1, entries.length)} aria-label="Tiến độ làm bài" />
            </div>
        </aside>
    )
}
