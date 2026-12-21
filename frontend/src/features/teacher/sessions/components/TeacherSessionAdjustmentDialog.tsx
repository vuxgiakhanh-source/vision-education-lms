import { notifyScheduleChange } from '../../schedule/services/scheduleChanges'
import { isAxiosError } from 'axios'
import { ArrowLeftRight, CalendarRange, CalendarSync, CalendarX, Check, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addCalendarDays, formatCenterDate, getSessionShift } from '../../../../lib/date'
import { TeacherSessionDialog, formatClassTitle, formatLessonDate } from './TeacherSessionDialog'
import { cancelTeacherSession } from '../cancel_session/services/cancelSessionService'
import { changeFixedSlot } from '../fixed_slot/services/fixedSlotService'
import { moveTeacherSession } from '../move_session/services/moveSessionService'
import { swapTeacherSessions } from '../swap_sessions/services/swapSessionsService'
import { updateTeacherSessionTopic } from '../update_topic/services/updateTopicService'
import { teacherClassLabel } from '../services/teacherSessionService'
import type { TeacherSessionRecord } from '../types/teacherSessionTypes'
import { teachingShiftIds, teachingShifts, type TeachingShift, type TeachingSlot } from '../types/teacherSessionTypes'
import styles from './TeacherSessionDialog.module.css'

type Props = {
    session: TeacherSessionRecord
    sessions: TeacherSessionRecord[]
    onClose: () => void
    onSaved: (message: string) => void
    onReload: () => void
    preview?: { today: string; save: (adjustment: AdjustmentPreview) => void }
}

type Mode = 'details' | 'move' | 'swap' | 'review' | 'cancel' | 'fixed'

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

function describeSaveError(error: unknown): { message: string; reload?: boolean } {
    if (isAxiosError<{ detail?: string | { code?: string; message?: string } }>(error)) {
        const detail = error.response?.data?.detail
        if (typeof detail === 'string') return { message: detail, reload: error.response?.status === 404 }
        if (detail?.message) return { message: detail.message, reload: detail.code === 'SESSION_TIME_CHANGED' || error.response?.status === 404 }
    }
    return { message: 'Chưa xác nhận được kết quả lưu. Vui lòng thử lại.' }
}

export function TeacherSessionAdjustmentDialog({ session, sessions, onClose, onSaved: saved, onReload, preview }: Props) {
    function onSaved(message: string) {
        if (!preview) notifyScheduleChange()
        saved(message)
    }

    const stepHeading = useRef<HTMLHeadingElement>(null)
    const previousMode = useRef<Mode>('details')
    const [mode, setMode] = useState<Mode>('details')
    const today = preview?.today ?? formatCenterDate(new Date())
    const [date, setDate] = useState(() => session.date < today ? today : session.date)
    const [shift, setShift] = useState<TeachingShift>(() => getSessionShift(session.startsAt))
    const currentWeekday = new Date(`${session.date}T00:00:00Z`).getUTCDay()
    const [weekday, setWeekday] = useState(currentWeekday)
    const [swapId, setSwapId] = useState<number | null>(null)
    const [adjustment, setAdjustment] = useState<AdjustmentPreview | null>(null)
    const [saving, setSaving] = useState(false)
    const submissionPending = useRef(false)
    const [saveError, setSaveError] = useState<{ message: string; reload?: boolean }>()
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
        if (mode === 'swap') {
            const other = sessions.find(item => item.id === swapId)
            if (!other) return
            setAdjustment({ kind: 'swap', target: other })
        } else {
            setAdjustment({ kind: 'move', target: { date, shift } })
        }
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
            setSaveError(describeSaveError(error))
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
        setMode('fixed')
    }

    async function confirmFixedSlot(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (preview || submissionPending.current || saveError?.reload) return
        submissionPending.current = true
        setSaving(true)
        setSaveError(undefined)
        try {
            const changed = await changeFixedSlot(session, weekday, shift)
            onSaved(changed ? `Đã chuyển ${changed} buổi sang ${weekdays[weekday]} · ${teachingShifts[shift].hours.join(' – ')}.` : 'Lớp đã học đúng khung này.')
        } catch (error) {
            setSaveError(describeSaveError(error))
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
            showClassDetails={!preview}
            onTopicSave={preview ? undefined : async topic => {
                await updateTeacherSessionTopic(session, topic)
                onSaved('Đã lưu nội dung buổi học.')
            }}
            onReload={onReload}
            headingRef={mode === 'details' ? stepHeading : undefined}
            actions={
                <section className={panelClass}>
                    <div className={styles['dialog-section-head']}><h3><Settings2 aria-hidden="true" />Điều chỉnh buổi học</h3></div>
                    <div className={styles['dialog-adjustments']}>
                        <button className={adjustmentButton} type="button" onClick={() => setMode('swap')}><ArrowLeftRight aria-hidden="true" /><span><strong>Hoán đổi hai buổi</strong><small>Đổi chỗ hai buổi đã xếp</small></span></button>
                        <button className={adjustmentButton} type="button" onClick={() => setMode('move')}><CalendarRange aria-hidden="true" /><span><strong>Dời buổi</strong><small>Chọn ngày hoặc ca khác</small></span></button>
                        <button className={adjustmentButton} type="button" disabled={Boolean(preview)} onClick={openFixedSlot}><CalendarSync aria-hidden="true" /><span><strong>Đổi lịch cố định</strong><small>Từ buổi này về sau</small></span></button>
                        <button className={adjustmentButton} type="button" disabled={Boolean(preview)} onClick={() => { setSaveError(undefined); setMode('cancel') }}><CalendarX aria-hidden="true" /><span><strong>Cho nghỉ buổi này</strong><small>Lùi lịch của lớp 1 tuần từ buổi này</small></span></button>
                    </div>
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
                                <select id="teacher-fixed-weekday" value={weekday} disabled={saving} onChange={event => { setWeekday(Number(event.target.value)); setSaveError(undefined) }}>
                                    {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{weekdays[day]}</option>)}
                                </select>
                            </div>
                            <fieldset className={styles['reschedule-shifts']} disabled={saving}>
                                <legend>Ca mới</legend>
                                <div className={styles['reschedule-options']}>
                                    {teachingShiftIds.map(option => (
                                        <label key={option} className={styles['reschedule-option']}>
                                            <input type="radio" name="fixedShift" value={option} checked={shift === option} onChange={() => { setShift(option); setSaveError(undefined) }} />
                                            <span><strong>Ca {teachingShifts[option].label.split(' · ')[1].toLowerCase()}</strong><small>{teachingShifts[option].hours.join(' – ')}</small></span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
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
                                <Check size={16} aria-hidden="true" />{saving ? 'Đang lưu…' : 'Xác nhận đổi lịch'}
                            </button>
                        )}
                    </footer>
                </form>
            ) : (mode === 'move' || mode === 'swap') ? (
                <form method="post" onSubmit={reviewAdjustment} aria-labelledby="teacher-adjustment-heading">
                    <div className={styles['dialog-body']}>
                        <section className={`${panelClass} ${styles['reschedule-section']}`} aria-labelledby="teacher-adjustment-heading">
                            <div className={styles['reschedule-heading']}>
                                <h3 id="teacher-adjustment-heading" ref={stepHeading} tabIndex={-1}>{mode === 'move' ? 'Dời buổi' : 'Hoán đổi hai buổi'}</h3>
                                <span className={styles['dialog-status']}>Bước 1 / 2</span>
                            </div>
                            {mode === 'move' ? (
                                <>
                                    <div className={styles['reschedule-date']}>
                                        <label htmlFor="teacher-move-date">Ngày dạy mới</label>
                                        <input id="teacher-move-date" type="date" required min={today} max="9999-12-26" value={date} onChange={event => setDate(event.target.value)} />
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
                                </>
                            ) : (
                                <div className={styles['swap-select']}>
                                    <label htmlFor="teacher-swap-target">Buổi muốn hoán đổi</label>
                                    <select id="teacher-swap-target" required value={swapId ?? ''} onChange={event => setSwapId(event.target.value ? Number(event.target.value) : null)}>
                                        <option value="">Chọn buổi dạy</option>
                                        {sessions.filter(item => item.id !== session.id).map(item => (
                                            <option key={item.id} value={item.id}>{teacherClassLabel(item.className, item.grade)} · {formatLessonDate(item.date)} · {item.timeRange}</option>
                                        ))}
                                    </select>
                                </div>
                            )}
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
                            <p className="text-sm text-slate-700">Đây là các khung giờ bạn chọn. Khi lưu, bài học được xếp theo thứ tự tuần dạy của từng lớp.</p>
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
                        <button className={`${buttonClass} ${styles['dialog-back']}`} type="button" disabled={saving} onClick={() => setMode(swapTarget ? 'swap' : 'move')}>Quay lại</button>
                        {saveError?.reload ? (
                            <button className={primaryClass} type="button" onClick={() => onReload()}>Tải lại lịch</button>
                        ) : (
                            <button className={`${primaryClass} disabled:opacity-50`} type="submit" disabled={saving}>
                                <Check size={16} aria-hidden="true" />
                                {saving ? 'Đang lưu…' : swapTarget ? 'Xác nhận hoán đổi' : 'Xác nhận dời buổi'}
                            </button>
                        )}
                    </footer>
                </form>
            )}
        </TeacherSessionDialog>
    )
}
