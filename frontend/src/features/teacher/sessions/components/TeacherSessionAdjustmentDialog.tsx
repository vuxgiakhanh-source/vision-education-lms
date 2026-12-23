import { notifyScheduleChange } from '../../schedule/services/scheduleChanges'
import { isAxiosError } from 'axios'
import { CalendarRange, CalendarSync, CalendarX, Check, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addCalendarDays, formatCenterDate, formatLocalTimeRange, getSessionShift, parseCenterDateTime, scheduleHorizon } from '../../../../lib/date'
import { TeacherSessionDialog, formatClassTitle, formatLessonDate } from './TeacherSessionDialog'
import { cancelTeacherSession } from '../cancel_session/services/cancelSessionService'
import { changeFixedSlot } from '../fixed_slot/services/fixedSlotService'
import { moveTeacherSession } from '../move_session/services/moveSessionService'
import { swapTeacherSessions } from '../swap_sessions/services/swapSessionsService'
import { updateTeacherSessionTopic } from '../update_topic/services/updateTopicService'
import type { TeacherSessionRecord } from '../types/teacherSessionTypes'
import { teachingShiftIds, teachingShifts, type TeachingShift, type TeachingSlot } from '../types/teacherSessionTypes'
import styles from './TeacherSessionDialog.module.css'

type Props = {
    session: TeacherSessionRecord
    onClose: () => void
    onSaved: (message: string) => void
    onReload: () => void
    preview?: { today: string; save: (adjustment: AdjustmentPreview) => void }
    /** Tắt khi đang đứng trong chính lớp đó. */
    showClassDetails?: boolean
}

type Mode = 'details' | 'move' | 'review' | 'cancel' | 'fixed'

export type AdjustmentPreview =
    | { kind: 'move'; target: TeachingSlot }
    | { kind: 'swap'; target: TeacherSessionRecord }

const weekdays = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const panelClass = styles['dialog-section']
const buttonClass = styles['dialog-button']
const primaryClass = `${buttonClass} ${styles['dialog-primary']}`
const footerClass = styles['dialog-footer']

function SlotSummary({ label, slot, isNew = false }: { label: string; slot: { date: string; timeRange: string }; isNew?: boolean }) {
    return (
        <div className={`${styles['reschedule-time']} ${isNew ? styles.new : ''}`}>
            <strong>{label}</strong>
            <time dateTime={slot.date}>{formatLessonDate(slot.date)}</time>
            <span className={styles['time-range']}>{slot.timeRange}</span>
        </div>
    )
}

/** Ca muốn dời tới đang có đúng một buổi của lớp khác: dựng buổi đó để hỏi cô có tráo không. */
function takenSlot(error: unknown): TeacherSessionRecord | undefined {
    if (!isAxiosError<{ detail?: { code?: string; other?: { session_id: number; class_name: string; starts_at: string; ends_at: string } } }>(error)) return
    const detail = error.response?.data?.detail
    const other = typeof detail === 'object' && detail?.code === 'SLOT_TAKEN' ? detail.other : undefined
    if (!other) return
    return {
        id: other.session_id, className: other.class_name, topic: '', date: other.starts_at.slice(0, 10),
        startsAt: other.starts_at, endsAt: other.ends_at, timeRange: formatLocalTimeRange(other.starts_at, other.ends_at),
    }
}

type FixedSlotOwner = { classId: number; className: string; sessions: number; firstDate: string }

/** Khung cố định mới đang là lịch của một lớp khác và mọi tuần đều tráo được. */
function takenFixedSlot(error: unknown): FixedSlotOwner | undefined {
    if (!isAxiosError<{ detail?: { code?: string; other?: { class_id: number; class_name: string; sessions: number; first_date: string } } }>(error)) return
    const detail = error.response?.data?.detail
    const other = typeof detail === 'object' && detail?.code === 'FIXED_SLOT_TAKEN' ? detail.other : undefined
    return other && { classId: other.class_id, className: other.class_name, sessions: other.sessions, firstDate: other.first_date }
}

function describeSaveError(error: unknown): { message: string; reload?: boolean } {
    if (isAxiosError<{ detail?: string | { code?: string; message?: string } }>(error)) {
        const detail = error.response?.data?.detail
        if (typeof detail === 'string') return { message: detail, reload: error.response?.status === 404 }
        if (detail?.message) return { message: detail.message, reload: detail.code === 'SESSION_TIME_CHANGED' || error.response?.status === 404 }
    }
    return { message: 'Chưa xác nhận được kết quả lưu. Vui lòng thử lại.' }
}

export function TeacherSessionAdjustmentDialog({ session, onClose, onSaved: saved, onReload, preview, showClassDetails = true }: Props) {
    function onSaved(message: string) {
        if (!preview) notifyScheduleChange()
        saved(message)
    }

    const stepHeading = useRef<HTMLHeadingElement>(null)
    const previousMode = useRef<Mode>('details')
    const [mode, setMode] = useState<Mode>('details')
    const today = preview?.today ?? formatCenterDate(new Date())
    const [openedAt] = useState(() => Date.now())
    // Buổi đã tới giờ mà thực tế chưa dạy (chưa ai có mặt) vẫn dời hoặc cho nghỉ được; backend kiểm lại.
    // Chỉ hiện nút trong 7 ngày sau giờ học, buổi cũ hơn coi như đã dạy.
    const started = preview ? session.date < preview.today : parseCenterDateTime(session.startsAt) <= openedAt
    const adjustable = !started || preview !== undefined || parseCenterDateTime(session.startsAt) > openedAt - 7 * 86_400_000
    const [date, setDate] = useState(() => session.date < today ? today : session.date)
    const [shift, setShift] = useState<TeachingShift>(() => getSessionShift(session.startsAt))
    const currentWeekday = new Date(`${session.date}T00:00:00Z`).getUTCDay()
    const [weekday, setWeekday] = useState(currentWeekday)
    const [adjustment, setAdjustment] = useState<AdjustmentPreview | null>(null)
    const [saving, setSaving] = useState(false)
    const submissionPending = useRef(false)
    const [saveError, setSaveError] = useState<{ message: string; reload?: boolean }>()
    const [fixedOwner, setFixedOwner] = useState<FixedSlotOwner>()
    const swapTarget = adjustment?.kind === 'swap' ? adjustment.target : undefined
    const targetSlot = adjustment?.kind === 'move' ? {
        date: adjustment.target.date,
        timeRange: teachingShifts[adjustment.target.shift].hours.join(' – '),
    } : swapTarget
    const adjustmentButton = `${buttonClass} ${styles['adjustment-button']}`

    useEffect(() => {
        if (previousMode.current !== mode) stepHeading.current?.focus()
        previousMode.current = mode
    }, [mode])

    function reviewAdjustment(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        setAdjustment({ kind: 'move', target: { date, shift } })
        setSaveError(undefined)
        setMode('review')
    }

    async function saveAdjustment(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!adjustment || submissionPending.current || saveError?.reload) return
        if (preview) {
            preview.save(adjustment)
            onSaved('Đã lưu điều chỉnh lịch dạy.')
            return
        }
        submissionPending.current = true
        setSaving(true)
        setSaveError(undefined)

        try {
            if (adjustment.kind === 'swap') {
                await swapTeacherSessions(session, adjustment.target)
            } else {
                await moveTeacherSession(session, adjustment.target)
            }
            onSaved('Đã lưu điều chỉnh lịch dạy.')
        } catch (error) {
            // Ca đã có buổi của lớp khác: chuyển sang bước hỏi tráo. Hai lớp đổi ca cho nhau nên mỗi ca vẫn một lớp.
            const other = adjustment.kind === 'move' ? takenSlot(error) : undefined
            if (other) setAdjustment({ kind: 'swap', target: other })
            else setSaveError(describeSaveError(error))
        } finally {
            submissionPending.current = false
            setSaving(false)
        }
    }

    async function confirmCancel(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (preview || submissionPending.current || saveError?.reload) return
        submissionPending.current = true
        setSaving(true)
        setSaveError(undefined)
        try {
            const returned = await cancelTeacherSession(session)
            const message = 'Đã lùi buổi này và các buổi sau của lớp 1 tuần.'
            onSaved(returned ? `${message} ${returned} học sinh chuyển vào buổi này đã trở về lịch gốc.` : message)
        } catch (error) {
            setSaveError(describeSaveError(error))
        } finally {
            submissionPending.current = false
            setSaving(false)
        }
    }

    function openFixedSlot() {
        setSaveError(undefined)
        setWeekday(currentWeekday)
        setShift(getSessionShift(session.startsAt))
        setFixedOwner(undefined)
        setMode('fixed')
    }

    async function confirmFixedSlot(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (preview || submissionPending.current || saveError?.reload) return
        submissionPending.current = true
        setSaving(true)
        setSaveError(undefined)
        try {
            const { changed, swapped } = await changeFixedSlot(session, weekday, shift, fixedOwner?.classId)
            const moved = `Đã chuyển ${changed} buổi sang ${weekdays[weekday]} · ${teachingShifts[shift].hours.join(' – ')}`
            onSaved(!changed ? 'Lớp đã học đúng khung này.'
                : swapped && fixedOwner ? `${moved}; ${swapped} buổi lớp ${fixedOwner.className} sang ${weekdays[currentWeekday]} · ${session.timeRange}.`
                    : `${moved}.`)
        } catch (error) {
            const owner = takenFixedSlot(error)
            setFixedOwner(owner)
            if (!owner) setSaveError(describeSaveError(error))
        } finally {
            submissionPending.current = false
            setSaving(false)
        }
    }

    return (
        <TeacherSessionDialog
            session={session}
            onClose={onClose}
            saving={saving}
            showClassDetails={showClassDetails && !preview}
            onTopicSave={preview ? undefined : async topic => {
                await updateTeacherSessionTopic(session, topic)
                onSaved('Đã lưu nội dung buổi học.')
            }}
            onReload={onReload}
            headingRef={mode === 'details' ? stepHeading : undefined}
            actions={adjustable &&
                <section className={panelClass}>
                    <div className={styles['dialog-section-head']}><h3><Settings2 aria-hidden="true" />Điều chỉnh buổi học</h3></div>
                    <div className={styles['dialog-adjustments']}>
                        <button className={adjustmentButton} type="button" onClick={() => setMode('move')}><CalendarRange aria-hidden="true" /><span><strong>Dời buổi</strong><small>Chọn ngày hoặc ca khác</small></span></button>
                        {!started && <button className={adjustmentButton} type="button" disabled={Boolean(preview)} onClick={openFixedSlot}><CalendarSync aria-hidden="true" /><span><strong>Đổi lịch cố định</strong><small>Từ buổi này về sau</small></span></button>}
                        <button className={adjustmentButton} type="button" disabled={Boolean(preview)} onClick={() => { setSaveError(undefined); setMode('cancel') }}><CalendarX aria-hidden="true" /><span><strong>Cho nghỉ buổi này</strong><small>Lùi lịch của lớp 1 tuần từ buổi này</small></span></button>
                    </div>
                    {started && <p className={`${styles['dialog-empty']} mt-2`}>Buổi đã tới giờ. Chỉ dời hoặc cho nghỉ được khi chưa có học sinh có mặt, ghi chú hay điểm; lượt vắng tự ghi sẽ được bỏ.</p>}
                </section>
            }
        >
            {mode === 'details' ? undefined : mode === 'cancel' ? (
                <form method="post" onSubmit={confirmCancel} aria-labelledby="teacher-cancel-heading" aria-busy={saving}>
                    <div className={styles['dialog-body']}>
                        <section className={`${panelClass} ${styles['reschedule-section']}`}>
                            <div className={styles['reschedule-heading']}>
                                <h3 id="teacher-cancel-heading" ref={stepHeading} tabIndex={-1}>Cho nghỉ buổi này?</h3>
                            </div>
                            <SlotSummary label="Buổi sẽ nghỉ" slot={session} />
                            <ul className={styles['cancel-notes']}>
                                <li>Bài{session.teachingWeek !== undefined ? ` tuần ${session.teachingWeek}` : ''} chuyển sang {formatLessonDate(addCalendarDays(session.date, 7))}, giữ nguyên giờ học.</li>
                                <li>Tất cả buổi sau của lớp cũng lùi 7 ngày, kể cả buổi khác thứ. Không cần xếp bù.</li>
                                <li>Học sinh lớp khác đã chuyển vào học buổi này được trả về buổi gốc của mình.</li>
                                <li>Học sinh lớp này đã chuyển sang lớp khác cho buổi này vẫn học ở lớp đó.</li>
                                <li>Học sinh chuyển vào các buổi sau cần xác nhận lại lịch mới.</li>
                            </ul>
                            {saveError && <p role="alert" className="mt-3 text-sm text-[#991b1b]">{saveError.message}</p>}
                        </section>
                    </div>
                    <footer className={`${footerClass} ${styles['reschedule-footer']}`}>
                        <button className={`${buttonClass} ${styles['dialog-back']}`} type="button" disabled={saving} onClick={() => setMode('details')}>Quay lại</button>
                        {saveError?.reload ? (
                            <button className={primaryClass} type="button" onClick={() => onReload()}>Tải lại lịch</button>
                        ) : (
                            <button className={`${buttonClass} ${styles['dialog-danger']} disabled:opacity-50`} type="submit" disabled={saving}>
                                <CalendarX size={16} aria-hidden="true" />
                                {saving ? 'Đang lưu…' : 'Xác nhận cho nghỉ'}
                            </button>
                        )}
                    </footer>
                </form>
            ) : mode === 'fixed' ? (
                <form method="post" onSubmit={confirmFixedSlot} aria-labelledby="teacher-fixed-slot-heading" aria-busy={saving}>
                    <div className={styles['dialog-body']}>
                        <section className={`${panelClass} ${styles['reschedule-section']}`}>
                            <div className={styles['reschedule-heading']}>
                                <h3 id="teacher-fixed-slot-heading" ref={stepHeading} tabIndex={-1}>Đổi lịch cố định</h3>
                            </div>
                            <p className="text-sm text-slate-700">
                                Từ buổi này về sau, mọi buổi đang học {weekdays[currentWeekday]} · {session.timeRange} chuyển sang khung mới trong chính tuần đó. Buổi đã dời lẻ giữ nguyên.
                            </p>
                            <div className={styles['swap-select']}>
                                <label htmlFor="teacher-fixed-weekday">Thứ mới</label>
                                <select id="teacher-fixed-weekday" value={weekday} disabled={saving} onChange={event => { setWeekday(Number(event.target.value)); setSaveError(undefined); setFixedOwner(undefined) }}>
                                    {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{weekdays[day]}</option>)}
                                </select>
                            </div>
                            <fieldset className={styles['reschedule-shifts']} disabled={saving}>
                                <legend>Ca mới</legend>
                                <div className={styles['reschedule-options']}>
                                    {teachingShiftIds.map(option => (
                                        <label key={option} className={styles['reschedule-option']}>
                                            <input type="radio" name="fixedShift" value={option} checked={shift === option} onChange={() => { setShift(option); setSaveError(undefined); setFixedOwner(undefined) }} />
                                            <span><strong>Ca {teachingShifts[option].label.split(' · ')[1].toLowerCase()}</strong><small>{teachingShifts[option].hours.join(' – ')}</small></span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                            {fixedOwner && (
                                <p role="alert" className="mt-3 text-sm text-[#8a4b00]">
                                    Khung này đang là lịch cố định của lớp {fixedOwner.className} từ {formatLessonDate(fixedOwner.firstDate)}. Xác nhận để tráo: {fixedOwner.sessions} buổi của lớp {fixedOwner.className} chuyển sang {weekdays[currentWeekday]} · {session.timeRange} trong cùng tuần.
                                </p>
                            )}
                            {saveError && <p role="alert" className="mt-3 text-sm text-[#991b1b]">{saveError.message}</p>}
                        </section>
                    </div>
                    <footer className={`${footerClass} ${styles['reschedule-footer']}`}>
                        <button className={`${buttonClass} ${styles['dialog-back']}`} type="button" disabled={saving} onClick={() => setMode('details')}>Quay lại</button>
                        {saveError?.reload ? (
                            <button className={primaryClass} type="button" onClick={() => onReload()}>Tải lại lịch</button>
                        ) : (
                            <button className={`${primaryClass} disabled:opacity-50`} type="submit"
                                disabled={saving || (weekday === currentWeekday && teachingShifts[shift].hours.join(' – ') === session.timeRange)}>
                                <Check size={16} aria-hidden="true" />{saving ? 'Đang lưu…' : fixedOwner ? 'Tráo lịch hai lớp' : 'Xác nhận đổi lịch'}
                            </button>
                        )}
                    </footer>
                </form>
            ) : mode === 'move' ? (
                <form method="post" onSubmit={reviewAdjustment} aria-labelledby="teacher-adjustment-heading">
                    <div className={styles['dialog-body']}>
                        <section className={`${panelClass} ${styles['reschedule-section']}`} aria-labelledby="teacher-adjustment-heading">
                            <div className={styles['reschedule-heading']}>
                                <h3 id="teacher-adjustment-heading" ref={stepHeading} tabIndex={-1}>Dời buổi</h3>
                                <span className={styles['dialog-status']}>Bước 1 / 2</span>
                            </div>
                            <div className={styles['reschedule-date']}>
                                <label htmlFor="teacher-move-date">Ngày dạy mới</label>
                                <input id="teacher-move-date" type="date" required min={today} max={scheduleHorizon()} value={date} onChange={event => setDate(event.target.value)} />
                            </div>
                            <fieldset className={styles['reschedule-shifts']}>
                                <legend>Ca dạy mới</legend>
                                <div className={styles['reschedule-options']}>
                                    {teachingShiftIds.map(option => (
                                        <label key={option} className={styles['reschedule-option']}>
                                            <input type="radio" name="teachingShift" value={option} checked={shift === option} onChange={() => setShift(option)} />
                                            <span><strong>Ca {teachingShifts[option].label.split(' · ')[1].toLowerCase()}</strong><small>{teachingShifts[option].hours.join(' – ')}</small></span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                        </section>
                    </div>
                    <footer className={`${footerClass} ${styles['reschedule-footer']}`}>
                        <button className={`${buttonClass} ${styles['dialog-back']}`} type="button" onClick={() => setMode('details')}>Quay lại</button>
                        <button className={primaryClass} type="submit">Xem thay đổi</button>
                    </footer>
                </form>
            ) : targetSlot && (
                <form method="post" onSubmit={saveAdjustment} aria-labelledby="teacher-adjustment-review" aria-busy={saving}>
                    <div className={styles['dialog-body']}>
                        <section className={`${panelClass} ${styles['reschedule-section']}`}>
                            <div className={styles['reschedule-heading']}>
                                <h3 id="teacher-adjustment-review" ref={stepHeading} tabIndex={-1}>{swapTarget ? 'Kiểm tra lịch của hai buổi' : 'Kiểm tra lịch dạy mới'}</h3>
                                <span className={styles['dialog-status']}>Bước 2 / 2</span>
                            </div>
                            {swapTarget
                                ? <p className="text-sm text-[#8a4b00]">Ca này đang có buổi của lớp {swapTarget.className}. Xác nhận để tráo: lớp {swapTarget.className} chuyển sang giờ hiện tại của buổi này.</p>
                                : <p className="text-sm text-slate-700">Đây là các khung giờ bạn chọn. Khi lưu, bài học được xếp theo thứ tự tuần dạy của từng lớp.</p>}
                            {swapTarget && <p className={styles['swap-review-title']}>{formatClassTitle(session.className, session.grade)}</p>}
                            <div className={styles['reschedule-comparison']}>
                                <SlotSummary label="Giờ hiện tại" slot={session} />
                                <SlotSummary label="Khung giờ chọn" slot={targetSlot} isNew />
                            </div>
                            {swapTarget && (
                                <>
                                    <p className={styles['swap-review-title']}>{formatClassTitle(swapTarget.className, swapTarget.grade)}</p>
                                    <div className={styles['reschedule-comparison']}>
                                        <SlotSummary label="Giờ hiện tại" slot={swapTarget} />
                                        <SlotSummary label="Khung giờ chọn" slot={session} isNew />
                                    </div>
                                </>
                            )}
                            {saveError && <p role="alert" className="mt-3 text-sm text-[#991b1b]">{saveError.message}</p>}
                        </section>
                    </div>
                    <footer className={`${footerClass} ${styles['reschedule-footer']}`}>
                        <button className={`${buttonClass} ${styles['dialog-back']}`} type="button" disabled={saving} onClick={() => { setAdjustment(null); setMode('move') }}>Quay lại</button>
                        {saveError?.reload ? (
                            <button className={primaryClass} type="button" onClick={() => onReload()}>Tải lại lịch</button>
                        ) : (
                            <button className={`${primaryClass} disabled:opacity-50`} type="submit" disabled={saving}>
                                <Check size={16} aria-hidden="true" />
                                {saving ? 'Đang lưu…' : swapTarget ? 'Tráo hai buổi' : 'Xác nhận dời buổi'}
                            </button>
                        )}
                    </footer>
                </form>
            )}
        </TeacherSessionDialog>
    )
}
