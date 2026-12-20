import Link from 'next/link'
import { CalendarDays, CircleCheck, Clock3, FileText, Folder, PencilLine, Plus, Users, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { teacherClassLabel, UNSET_TOPIC } from '../services/teacherSessionService'
import type { TeacherSessionDetails } from '../types/teacherSessionTypes'
import { TopicSaveError } from '../update_topic/services/updateTopicService'
import { CENTER_TIME_ZONE } from '../../../../lib/date'
import styles from './TeacherSessionDialog.module.css'
import { TeacherSessionMaterials } from './TeacherSessionMaterials'

type Props = {
    session: TeacherSessionDetails
    onClose: () => void
    actions?: ReactNode
    children?: ReactNode
    headingRef?: Ref<HTMLHeadingElement>
    saving?: boolean
    showClassDetails?: boolean
    /** Có thì nút "Chỉnh sửa" nội dung bật. Lỗi ném ra nên là `TopicSaveError` để hiện đúng câu. */
    onTopicSave?: (topic: string) => Promise<void>
    onReload?: () => void
}

const vietnameseDate = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: CENTER_TIME_ZONE })

export function formatLessonDate(date: string) {
    return vietnameseDate.format(new Date(`${date}T00:00:00+07:00`))
}

export function formatClassTitle(className: string, grade?: number) {
    return teacherClassLabel(`Lớp ${className.replace(/^Toán\s+/, '')}`, grade)
}

export function TeacherSessionDialog({ session, onClose, actions, children, headingRef, saving = false, showClassDetails = true, onTopicSave, onReload }: Props) {
    const [draft, setDraft] = useState<string>()
    const [topicSaving, setTopicSaving] = useState(false)
    const [originalTopic, setOriginalTopic] = useState(session.topic)
    const topicChanged = originalTopic !== session.topic
    const [topicError, setTopicError] = useState<TopicSaveError>()
    const busy = saving || topicSaving
    const unset = session.topic === UNSET_TOPIC
    const dialog = useRef<HTMLDialogElement>(null)
    const materials = session.materials ?? []
    const panelClass = styles['dialog-section']
    const buttonClass = styles['dialog-button']
    const footerClass = styles['dialog-footer']

    useEffect(() => {
        if (dialog.current && !dialog.current.open) dialog.current.showModal()
    }, [])

    async function saveTopic(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const topic = draft?.trim()
        if (!onTopicSave || !topic || topicSaving || topicChanged) return
        setTopicSaving(true)
        setTopicError(undefined)
        try {
            await onTopicSave(topic)
            setDraft(undefined)
        } catch (error) {
            setTopicError(error instanceof TopicSaveError ? error : new TopicSaveError('Chưa xác nhận được kết quả lưu. Vui lòng thử lại.'))
        } finally {
            setTopicSaving(false)
        }
    }

    return (
        <dialog
            ref={dialog}
            className={styles.dialog}
            aria-labelledby="teacher-session-dialog-title"
            onCancel={event => { if (busy) event.preventDefault() }}
            onClose={onClose}
        >
            <header className={styles['dialog-head']}>
                <span className={styles['dialog-avatar']}><Users aria-hidden="true" /></span>
                <div>
                    <h2 id="teacher-session-dialog-title" ref={headingRef} tabIndex={-1}>{formatClassTitle(session.className, session.grade)}</h2>
                    <div className={styles['dialog-meta']}>
                        <span><CalendarDays aria-hidden="true" /><time dateTime={session.date}>{formatLessonDate(session.date)}</time></span>
                        <span><Clock3 aria-hidden="true" />{session.timeRange}</span>
                        {session.teachingWeek !== undefined && <span>Tuần {session.teachingWeek}</span>}
                    </div>
                </div>
                <form method="dialog">
                    <button type="submit" aria-label="Đóng chi tiết buổi dạy" autoFocus disabled={busy} className={styles['dialog-close']}><X aria-hidden="true" /></button>
                </form>
            </header>

            {children ?? (
                <>
                    <div className={styles['dialog-body']}>
                        <section className={panelClass}>
                            <div className={styles['dialog-section-head']}>
                                <h3><FileText aria-hidden="true" />Nội dung bài học</h3>
                                {unset
                                    ? <span className={`${styles['dialog-status']} ${styles['dialog-status-pending']}`}>Chưa cập nhật</span>
                                    : <span className={styles['dialog-status']}><CircleCheck aria-hidden="true" />Đã cập nhật</span>}
                                {draft === undefined && (
                                    <button className={buttonClass} type="button" disabled={!onTopicSave || busy}
                                        onClick={() => { setTopicError(undefined); setOriginalTopic(session.topic); setDraft(unset ? '' : session.topic) }}>
                                        <PencilLine aria-hidden="true" />Chỉnh sửa
                                    </button>
                                )}
                            </div>
                            {draft === undefined ? (
                                <div className={styles['dialog-note']}>
                                    <strong>{session.topic}</strong>
                                    {session.outline && <ul>{session.outline.map(item => <li key={item}>{item}</li>)}</ul>}
                                </div>
                            ) : (
                                <form className={styles['topic-form']} onSubmit={saveTopic}>
                                    <label htmlFor="teacher-session-topic">Nội dung buổi học</label>
                                    <textarea id="teacher-session-topic" value={draft} maxLength={255} rows={3} autoFocus required
                                        disabled={topicSaving} placeholder="Ví dụ: Hàm số mũ – luyện đề phần đồ thị"
                                        onChange={event => setDraft(event.target.value)} />
                                    <small>{draft.trim().length}/255 ký tự</small>
                                    {topicChanged && <p role="alert">Nội dung đã đổi ở nơi khác. Sao chép phần đang soạn rồi bấm Huỷ để xem bản mới.</p>}
                                    {topicError && <p role="alert" className={styles['topic-error']}>{topicError.message}</p>}
                                    <div className={styles['topic-actions']}>
                                        <button className={buttonClass} type="button" disabled={topicSaving}
                                            onClick={() => { setDraft(undefined); setTopicError(undefined) }}>Huỷ</button>
                                        {topicError?.reload && onReload
                                            ? <button className={`${buttonClass} ${styles['dialog-primary']}`} type="button" onClick={onReload}>Tải lại lịch</button>
                                            : <button className={`${buttonClass} ${styles['dialog-primary']}`} type="submit" disabled={topicChanged || topicSaving || !draft.trim()}>
                                                {topicSaving ? 'Đang lưu…' : 'Lưu nội dung'}
                                            </button>}
                                    </div>
                                </form>
                            )}
                        </section>
                        {onTopicSave && session.grade && session.teachingWeek ? <TeacherSessionMaterials
                            key={`${session.grade}-${session.teachingWeek}`} grade={session.grade} week={session.teachingWeek}
                            disabled={busy} /> : <section className={panelClass}>
                            <div className={styles['dialog-section-head']}>
                                <h3><Folder aria-hidden="true" />Tài liệu buổi học</h3>
                                {materials.length > 0 && <span className={styles['dialog-status']}>Đã có ({materials.length})</span>}
                                <button className={buttonClass} type="button" disabled><Plus aria-hidden="true" />Thêm</button>
                            </div>
                            {materials.length ? (
                                <ul className={styles['dialog-files']}>
                                    {materials.map(({ kind, name, size }) => (
                                        <li key={name} className={styles['dialog-file']}><span>{kind}</span><strong>{name}</strong><span className={styles['dialog-file-size']}>{size}</span></li>
                                    ))}
                                </ul>
                            ) : <p className={styles['dialog-empty']}>Chưa có tài liệu cho buổi này.</p>}
                        </section>}
                        {actions}
                    </div>
                    <footer className={footerClass}>
                        <form method="dialog"><button className={buttonClass} type="submit">Đóng</button></form>
                        {showClassDetails && session.classId != null && (draft === undefined && !busy ? (
                            <Link className={`${buttonClass} ${styles['dialog-class-details']}`} href={`/teacher-classes#lop-hoc/db-${session.classId}`}>Chi tiết lớp</Link>
                        ) : (
                            <button className={`${buttonClass} ${styles['dialog-class-details']}`} type="button" disabled>Chi tiết lớp</button>
                        ))}
                    </footer>
                </>
            )}

        </dialog>
    )
}
