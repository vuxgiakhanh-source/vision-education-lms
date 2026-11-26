import { ChevronRight, UserRoundPlus, Users, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getExamAudienceOptions, type ExamAudienceOptions, type ExamDraftAudience } from '../drafts/draftService'

const emptyAudience: ExamDraftAudience = { class_ids: [], student_ids: [] }

function searchText(value: string) {
    return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

export function TeacherExamAudience({
    value,
    onChange,
}: {
    value: ExamDraftAudience | null
    onChange: (audience: ExamDraftAudience | null) => void
}) {
    const { class_ids: classes, student_ids: students } = value ?? emptyAudience
    const [options, setOptions] = useState<ExamAudienceOptions | 'loading' | 'failed'>('loading')
    const [query, setQuery] = useState('')
    const [attempt, setAttempt] = useState(0)
    const loaded = typeof options !== 'string' ? options : null
    const term = searchText(query)
    const matchingStudents = term && loaded
        ? loaded.students.filter((student) => !students.includes(student.id) && searchText(student.full_name).includes(term)).slice(0, 8)
        : []

    useEffect(() => {
        const controller = new AbortController()
        getExamAudienceOptions(controller.signal)
            .then(setOptions)
            .catch(() => { if (!controller.signal.aborted) setOptions('failed') })
        return () => controller.abort()
    }, [attempt])

    function updateSelection(key: keyof ExamDraftAudience, id: number, enabled: boolean) {
        const selection = value ?? emptyAudience
        const remaining = selection[key].filter((selectedId) => selectedId !== id)
        const next = { ...selection, [key]: enabled ? [...remaining, id].sort((a, b) => a - b) : remaining }
        onChange(next.class_ids.length || next.student_ids.length ? next : null)
    }

    return (
        <section className="exam-card exam-fields" aria-labelledby="exam-event-audience-label">
            <div className="exam-audience-section" role="group" aria-labelledby="exam-event-audience-label">
                <header className="exam-card-head">
                    <h2 id="exam-event-audience-label">
                        <Users aria-hidden="true" />
                        Đối tượng tham gia{' '}
                        <span className="exam-required" aria-hidden="true">
                            *
                        </span>
                    </h2>
                </header>
                <div className="exam-wizard-audience">
                    <div>
                        <h3>
                            <Users aria-hidden="true" />
                            Lớp học
                        </h3>
                        <div className="exam-wizard-audience-body">
                            <div className="exam-grade-groups" id="exam-event-groups">
                                {[12, 11, 10].map((grade) => {
                                    const gradeClasses = loaded?.classes.filter((entry) => entry.grade === grade) ?? []
                                    const chosen = gradeClasses.filter((entry) => classes.includes(entry.id)).length
                                    return (
                                        <details className="exam-grade-group" key={grade}>
                                            <summary>
                                                <ChevronRight aria-hidden="true" />
                                                Khối {grade}
                                                {chosen > 0 && <small>Đã chọn {chosen}</small>}
                                            </summary>
                                            <div className="exam-classes-grid">
                                                {gradeClasses.map((entry) => (
                                                    <label key={entry.id}>
                                                        <input
                                                            type="checkbox"
                                                            checked={classes.includes(entry.id)}
                                                            onChange={(event) => updateSelection('class_ids', entry.id, event.target.checked)}
                                                        />
                                                        {entry.name}
                                                    </label>
                                                ))}
                                                {loaded && !gradeClasses.length && <p>Chưa có lớp.</p>}
                                            </div>
                                        </details>
                                    )
                                })}
                                {loaded && classes.filter((id) => !loaded.classes.some((entry) => entry.id === id)).map((id) => (
                                    <button className="exam-link" type="button" key={id} onClick={() => updateSelection('class_ids', id, false)}>
                                        Bỏ lớp #{id} không còn trong danh sách
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div>
                        <h3>
                            <UserRoundPlus aria-hidden="true" />
                            Thêm học sinh
                        </h3>
                        <div className="exam-wizard-audience-body">
                            <input
                                type="search"
                                id="exam-event-student-search"
                                aria-label="Tìm học sinh theo tên"
                                placeholder="Tìm học sinh theo tên…"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
                                }}
                            />
                            <div className="exam-wizard-results">
                                {matchingStudents.map((student) => (
                                    <button className="exam-button" key={student.id} type="button" onClick={() => {
                                        updateSelection('student_ids', student.id, true)
                                        setQuery('')
                                    }}>
                                        <UserRoundPlus aria-hidden="true" />
                                        {student.full_name}
                                    </button>
                                ))}
                                {term && loaded && !matchingStudents.length && <p>Không tìm thấy học sinh phù hợp.</p>}
                            </div>
                            <div className="exam-wizard-chips">
                                {students.map((id) => {
                                    const name = loaded?.students.find((student) => student.id === id)?.full_name ?? `Học sinh #${id}`
                                    return (
                                        <button className="exam-button" type="button" key={id} aria-label={`Bỏ ${name}`} onClick={() => updateSelection('student_ids', id, false)}>
                                            {name} <X aria-hidden="true" />
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    </div>
                </div>
                {options === 'loading' && <p role="status">Đang tải danh sách lớp và học sinh…</p>}
                {options === 'failed' && <p role="alert">Chưa tải được danh sách. <button className="exam-link" type="button" onClick={() => {
                    setOptions('loading')
                    setAttempt((current) => current + 1)
                }}>Thử lại</button></p>}
                <p className="exam-wizard-selection" id="exam-event-audience-summary" role="status">
                    {classes.length || students.length
                        ? `Đã chọn ${classes.length} lớp và ${students.length} học sinh riêng lẻ.`
                        : 'Chưa chọn lớp hoặc học sinh.'}
                </p>
            </div>
        </section>
    )
}
