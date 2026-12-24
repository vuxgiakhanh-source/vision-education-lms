import { DateTimeInput } from '../../../../../../components/DateInput'
import { confirmDialog } from '../../../../../../components/confirmDialog'
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Ban, BarChart3, CalendarDays, Clock, Eye, FileText, Pencil, RotateCcw, UserPlus, Users } from 'lucide-react'
import { formatDayMonthYear, formatLocalDateTimeRange } from '../../../../../../lib/date'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { TeacherAddExamStudentDialog } from './TeacherAddExamStudentDialog'
import { TeacherExamScheduleDialog } from './TeacherExamScheduleDialog'
import { TeacherExamSettingsDialog } from './TeacherExamSettingsDialog'
import { TeacherExtraExamAttemptDialog } from './TeacherExtraExamAttemptDialog'
import { examSettingsError, releaseExamResults, scheduleExamResults, updateExamInfo, changeHomeworkDeadline, type ExamSettingAction } from '../services/teacherExamSettingsService'
import { useInputDialog } from '../../../../../../components/useInputDialog'
import styles from './teacherExamSettingsClasses'
import detailStyles from '../../teacherExamDetailsClasses'
import { TeacherPaperTopicsDialog } from '../../../paper_topics/TeacherPaperTopicsDialog'

function SettingsIcon({ children }: { children: ReactNode }) {
    return <span className={styles.icon} aria-hidden="true">{children}</span>
}

export function TeacherExamSettings({ examId, exam, students, serverNow, onRefresh, initialStudent }: {
    examId: number
    exam: ExamMonitorInfo
    students: ExamMonitorStudent[]
    serverNow: string
    onRefresh: () => void
    initialStudent?: number
}) {
    const doing = students.filter(student => student.attempt_id != null &&
        (student.state === 'in_progress' || student.state === 'disconnected'))
    const [active, setActive] = useState<ExamSettingAction | 'schedule' | 'add-student' | 'extra-attempt' | null>(() =>
        exam.state !== 'cancelled' && doing.some(student => student.student_id === initialStudent &&
            Date.parse(student.deadline_at ?? '') > Date.parse(serverNow)) ? 'student' : null,
    )
    const [message, setMessage] = useState('')
    const { ask, inputDialog } = useInputDialog()
    const [tagging, setTagging] = useState(false)
    const [releasing, setReleasing] = useState(false)
    const [releaseError, setReleaseError] = useState('')
    const [publicationDraft, setPublicationDraft] = useState<string>()
    const [deadlineDraft, setDeadlineDraft] = useState<string>()
    const [savingDeadline, setSavingDeadline] = useState(false)
    const scheduled = exam.results_scheduled_at
    const released = Boolean(exam.results_visible_at && Date.parse(exam.results_visible_at) <= Date.parse(serverNow))
    const canRelease = exam.state === 'ended' && doing.length === 0 && !released
    const canExtendStudent = exam.state !== 'cancelled' && doing.some(student =>
        Date.parse(student.deadline_at ?? '') > Date.parse(serverNow),
    )
    const scheduleBlock = exam.state === 'ended' || exam.state === 'cancelled'
        ? 'Kỳ thi đã kết thúc hoặc bị hủy.'
        : students.some(student => student.attempt_id != null) ? 'Đã có học sinh bắt đầu làm bài.' : ''
    const canControl = exam.state === 'open' || exam.state === 'ended'
    const finished = students.filter(student => student.attempt_id != null &&
        (student.state === 'submitted' || student.state === 'auto_submitted'))
    const practice = exam.kind === 'practice'
    const fixedWindow = exam.kind === 'exam' || !exam.kind
    const schedule = practice ? 'Không hạn nộp' : fixedWindow ? formatLocalDateTimeRange(exam.opens_at, exam.closes_at)
        : exam.homework_mode === 'fixed' ? `Hạn chung ${exam.closes_at.slice(11, 16)} ngày ${formatDayMonthYear(exam.closes_at.slice(0, 10))}`
        : 'Trước giờ bắt đầu buổi học tiếp theo của từng em'
    const closesAt = `${exam.closes_at.slice(11, 16)} · ${formatDayMonthYear(exam.closes_at.slice(0, 10))}`

    function complete(text: string) {
        setActive(null)
        setMessage(text)
        onRefresh()
    }

    async function editInfo() {
        const title = await ask({ title: 'Sửa tên kỳ thi', label: 'Tên kỳ thi', initial: exam.title, maxLength: 100, submit: 'Tiếp tục' })
        if (title === null) return
        const description = await ask({ title: 'Sửa mô tả', label: 'Mô tả (tùy chọn)', initial: exam.description ?? '',
            maxLength: 200, optional: true, submit: 'Lưu' })
        if (description === null) return
        try {
            await updateExamInfo(examId, { version: exam.version, title, description: description || null })
            complete('Đã lưu tên và mô tả kỳ thi.')
        } catch (reason) {
            setMessage(examSettingsError(reason))
            onRefresh()
        }
    }

    async function saveDeadline(value: string) {
        if (savingDeadline || !await confirmDialog('Đổi hạn nộp chung? Bài đã nộp giữ nguyên, lượt đang làm theo hạn mới và học sinh nhận thông báo.', 'Đổi hạn')) return
        setSavingDeadline(true)
        try {
            const result = await changeHomeworkDeadline(examId, { version: exam.version, previous_close: exam.closes_at, closes_at: value })
            setDeadlineDraft(undefined)
            complete(`Đã đổi hạn nộp.${result.extended_attempts ? ` ${result.extended_attempts} lượt đang làm theo hạn mới.` : ''}`)
        } catch (reason) {
            setMessage(examSettingsError(reason))
            onRefresh()
        } finally {
            setSavingDeadline(false)
        }
    }

    async function release() {
        if (!canRelease || releasing || !await confirmDialog('Công bố kết quả kỳ thi này cho học sinh?')) return
        setReleasing(true)
        setReleaseError('')
        try {
            await releaseExamResults(examId)
            complete('Đã công bố kết quả.')
        } catch (reason) {
            setReleaseError(examSettingsError(reason))
        } finally {
            setReleasing(false)
        }
    }

    async function savePublicationTime(value: string | null) {
        if (releasing) return
        setReleasing(true)
        setReleaseError('')
        try {
            await scheduleExamResults(examId, value)
            setPublicationDraft(undefined)
            complete(value ? 'Đã lưu lịch công bố.' : 'Đã hủy lịch công bố.')
        } catch (reason) {
            setReleaseError(examSettingsError(reason))
        } finally {
            setReleasing(false)
        }
    }

    return (
        <div className={styles.layout}>
            <section className={detailStyles.panel} aria-labelledby="exam-settings-time">
                <h2 id="exam-settings-time"><SettingsIcon><CalendarDays /></SettingsIcon>Thời gian thi</h2>
                {inputDialog}
                <div className={styles.row}>
                    <SettingsIcon><FileText /></SettingsIcon>
                    <div><h3>Tên và mô tả</h3><p>{exam.title}{exam.description ? ' · ' + exam.description : ''}</p></div>
                    <button type="button" className={styles.action} disabled={exam.state === 'cancelled'}
                        onClick={() => void editInfo()}><Pencil size={17} aria-hidden="true" />Sửa</button>
                </div>
                <div className={styles.row}>
                    <SettingsIcon><CalendarDays /></SettingsIcon>
                    <div><h3>Lịch thi</h3><p>{schedule} · {exam.duration_minutes} phút/em</p></div>
                    {fixedWindow && <button type="button" className={styles.action} disabled={!!scheduleBlock}
                        title={scheduleBlock || undefined} onClick={() => setActive('schedule')}>
                        <Pencil size={17} aria-hidden="true" />Chỉnh lịch thi
                    </button>}
                </div>
                {exam.kind === 'homework' && exam.homework_mode === 'fixed' && exam.state !== 'cancelled' && (
                    <form className={styles.publicationSchedule} onSubmit={event => {
                        event.preventDefault()
                        if (deadlineDraft) void saveDeadline(deadlineDraft)
                    }}>
                        <label>Hạn nộp chung mới (giờ Việt Nam)
                            <DateTimeInput label="Hạn nộp chung mới" required value={deadlineDraft ?? exam.closes_at.slice(0, 16)}
                                onChange={setDeadlineDraft} disabled={savingDeadline} />
                        </label>
                        <div className={styles.actions}>
                            <button className={styles.action} disabled={savingDeadline || !deadlineDraft}>Đổi hạn</button>
                        </div>
                    </form>
                )}
                {fixedWindow && <>
                <div className={styles.row}>
                    <SettingsIcon><Clock /></SettingsIcon>
                    <div><h3>Gia hạn cả phòng</h3><p>Giờ đóng hiện tại {closesAt}</p></div>
                    <button type="button" className={styles.action} disabled={exam.state !== 'open'} onClick={() => setActive('room')}>Gia hạn phòng</button>
                </div>
                <div className={styles.row}>
                    <SettingsIcon><Users /></SettingsIcon>
                    <div><h3>Gia hạn riêng</h3><p>Cộng phút cho lượt đang làm</p></div>
                    <button type="button" className={styles.action} disabled={!canExtendStudent} onClick={() => setActive('student')}>Chọn học sinh</button>
                </div>
                </>}
            </section>
            {!practice && <div className={styles.right}>
                <section className={detailStyles.panel} aria-labelledby="exam-settings-answers">
                    <h2 id="exam-settings-answers"><SettingsIcon><FileText /></SettingsIcon>Điểm và đáp án</h2>
                    <div className={styles.row}>
                        <BarChart3 className={styles.rowIcon} aria-hidden="true" />
                        <h3>Hiện điểm</h3><span className={styles.value}>Sau khi nộp bài</span>
                    </div>
                    <div className={styles.row}>
                        <BarChart3 className={styles.rowIcon} aria-hidden="true" />
                        <div><h3>Công bố kết quả</h3><p>{released
                            ? 'Đã công bố cho học sinh.'
                            : scheduled ? `Đã hẹn ${scheduled.slice(11, 16)} ngày ${formatDayMonthYear(scheduled.slice(0, 10))} (giờ Việt Nam). Nếu còn lượt đang làm, hệ thống sẽ chờ chốt hết.`
                            : 'Sau khi đóng kỳ thi và chốt hết lượt, công bố để cập nhật xếp hạng, thống kê và xét mở đề trong Tự luyện.'}</p></div>
                        {!released && <button type="button" className={styles.action} disabled={!canRelease || releasing}
                            onClick={() => void release()}>{releasing ? 'Đang công bố…' : 'Công bố kết quả'}</button>}
                    </div>
                    {!released && exam.state !== 'cancelled' && (
                        <form className={styles.publicationSchedule} onSubmit={event => {
                            event.preventDefault()
                            const value = publicationDraft ?? scheduled?.slice(0, 16)
                            if (value) void savePublicationTime(value)
                        }}>
                            <label>Giờ công bố (giờ Việt Nam)
                                <DateTimeInput label="Giờ công bố" required value={publicationDraft ?? scheduled?.slice(0, 16) ?? ''}
                                    onChange={setPublicationDraft} disabled={releasing} />
                            </label>
                            <div className={styles.actions}>
                                {scheduled && <button type="button" className={styles.action} disabled={releasing}
                                    onClick={() => void savePublicationTime(null)}>Hủy lịch</button>}
                                <button className={styles.action} disabled={releasing}>Lưu lịch</button>
                            </div>
                        </form>
                    )}
                    {releaseError && <p role="alert">{releaseError}</p>}
                    <div className={styles.row}>
                        <Eye className={styles.rowIcon} aria-hidden="true" />
                        <div><h3>Cho xem đáp án</h3><p id="exam-answer-visibility-hint">Khi mọi em đã nộp hoặc phòng đã đóng và mọi lượt đã chốt.</p></div>
                        <button type="button" role="switch" aria-checked={exam.show_correct_answers} aria-label="Cho học sinh xem đáp án"
                            aria-describedby="exam-answer-visibility-hint" className={styles.switch} disabled
                            title="Quyền xem đáp án được đặt khi tạo kỳ thi" />
                    </div>
                </section>
                <section className={`${detailStyles.panel} ${styles.operation}`} aria-labelledby="exam-settings-edit-answers">
                    <SettingsIcon><Pencil /></SettingsIcon>
                    <div><h2 id="exam-settings-edit-answers">Sửa đáp án</h2><p>Mở lại đề đã chốt cho kỳ thi này.</p></div>
                    {exam.state === 'cancelled' ? <button className={styles.action} disabled>Đã hủy</button>
                        : <Link className={styles.action} href={`/teacher-exams/${examId}?tab=settings&edit=answers`}>Sửa</Link>}
                </section>
                <section className={`${detailStyles.panel} ${styles.operation}`} aria-labelledby="exam-settings-topics">
                    <SettingsIcon><FileText /></SettingsIcon>
                    <div><h2 id="exam-settings-topics">Chủ đề câu hỏi</h2><p>Dùng cho thống kê sau khi công bố đáp án.</p></div>
                    <button type="button" className={styles.action} disabled={exam.state === 'cancelled'}
                        onClick={() => setTagging(true)}>{exam.state === 'cancelled' ? 'Đã hủy' : 'Gắn chủ đề'}</button>
                </section>
            </div>}
            {fixedWindow && <section className={detailStyles.panel} aria-labelledby="exam-settings-participants">
                <h2 id="exam-settings-participants"><SettingsIcon><Users /></SettingsIcon>Học sinh dự thi</h2>
                <div className={styles.row}>
                    <UserPlus className={styles.rowIcon} aria-hidden="true" />
                    <div><h3>Bổ sung vào phòng</h3><p>Giao kỳ thi cho tài khoản học sinh có sẵn.</p></div>
                    <button type="button" className={styles.action} disabled={!canControl}
                        onClick={() => setActive('add-student')}>Bổ sung học sinh dự thi</button>
                </div>
                <div className={styles.row}>
                    <RotateCcw className={styles.rowIcon} aria-hidden="true" />
                    <div><h3>Cho làm lại</h3><p>Cấp một lượt mới cho học sinh đã kết thúc lượt trước.</p></div>
                    <button type="button" className={styles.action} disabled={!canControl || !finished.length}
                        onClick={() => setActive('extra-attempt')}>Thêm lượt thi</button>
                </div>
            </section>}
            <section className={`${detailStyles.panel} ${styles.operation} ${styles.cancelPanel}`} aria-labelledby="exam-settings-cancel">
                <SettingsIcon><Ban /></SettingsIcon>
                <div><h2 id="exam-settings-cancel">Trạng thái kỳ thi</h2><p>{practice ? 'Thu hồi để ngừng giao đề này trong Tự luyện.' : 'Hủy kỳ thi sẽ ngừng nhận bài.'}</p></div>
                <button type="button" className={styles.danger} disabled={exam.state === 'cancelled' || exam.state === 'ended'}
                    onClick={() => setActive('cancel')}>{practice ? 'Thu hồi đề' : 'Hủy kỳ thi'}</button>
            </section>
            {message && <p className={styles.feedback} role="status">{message}</p>}
            {tagging && <TeacherPaperTopicsDialog paper={exam} onClose={() => setTagging(false)} />}
            {active === 'add-student' ? <TeacherAddExamStudentDialog examId={examId} key={exam.state} roomOpen={canControl} afterClose={exam.state === 'ended'} defaultMinutes={exam.duration_minutes}
                onClose={() => setActive(null)} onComplete={complete} />
                : active === 'extra-attempt' ? <TeacherExtraExamAttemptDialog examId={examId} exam={exam}
                    students={finished} released={released} onClose={() => setActive(null)} onComplete={complete} />
                : active === 'schedule' ? <TeacherExamScheduleDialog examId={examId} exam={exam}
                    serverNow={serverNow} blocked={scheduleBlock} onClose={() => setActive(null)} onComplete={complete} />
                : active && <TeacherExamSettingsDialog action={active} examId={examId} exam={exam} doing={doing}
                    serverNow={serverNow} initialStudent={initialStudent} onClose={() => setActive(null)} onComplete={complete} />}
        </div>
    )
}
