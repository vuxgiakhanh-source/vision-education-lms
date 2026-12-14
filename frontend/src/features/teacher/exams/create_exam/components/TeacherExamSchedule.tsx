import { CalendarDays, Clock } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { minutesBetweenCenterTimes } from '../../../../../lib/date'
import { joinSchedule, splitSchedule, type ScheduleField } from '../../drafts/services/draftService'
import type { useExamDraft } from '../../drafts/useExamDraft'

const minutes = Array.from({ length: 60 }, (_, number) => String(number).padStart(2, '0'))
const hours = minutes.slice(0, 24)

function ExamTimePicker({ label, value, onChange }: {
    label: string
    value: string
    onChange: (time: string) => void
}) {
    const id = useId()
    const trigger = useRef<HTMLButtonElement>(null)
    const panel = useRef<HTMLDialogElement>(null)
    const [hour, setHour] = useState('')
    const [minute, setMinute] = useState('')

    function closePicker() {
        const dialog = panel.current
        if (typeof dialog?.hidePopover === 'function') dialog.hidePopover()
        else dialog?.close()
        trigger.current?.focus()
    }

    function chooseTime(time: string) {
        onChange(time && value.startsWith(`${time}:`) ? value : time)
        closePicker()
    }

    return (
        <div className="exam-time-picker">
            <span>{label}</span>
            <button
                ref={trigger}
                className="exam-button exam-time-trigger"
                type="button"
                popoverTarget={id}
                aria-label={`${label}: ${value || 'Chọn giờ'}`}
                onClick={() => {
                    const [savedHour = '', savedMinute = ''] = value.split(':')
                    setHour(savedHour)
                    setMinute(savedMinute)
                    if (typeof panel.current?.showPopover !== 'function') panel.current?.showModal()
                }}
            >
                {value || 'Chọn giờ'}
                <Clock aria-hidden="true" />
            </button>
            <dialog id={id} ref={panel} popover="auto" className="exam-time-panel" aria-label={label}>
                <div className="exam-time-options">
                    <label>
                        Giờ
                        <select size={5} value={hour} onChange={(event) => setHour(event.target.value)}>
                            <option value="" hidden />
                            {hours.map((item) => <option key={item}>{item}</option>)}
                        </select>
                    </label>
                    <label>
                        Phút
                        <select size={5} value={minute} onChange={(event) => setMinute(event.target.value)}>
                            <option value="" hidden />
                            {minutes.map((item) => <option key={item}>{item}</option>)}
                        </select>
                    </label>
                </div>
                <div className="exam-time-actions">
                    <button className="exam-button" type="button" onClick={closePicker}>Hủy</button>
                    {value && <button className="exam-button" type="button" onClick={() => chooseTime('')}>Xóa giờ</button>}
                    <button className="exam-button exam-primary" type="button" disabled={!hour || !minute} onClick={() => chooseTime(`${hour}:${minute}`)}>
                        Xong
                    </button>
                </div>
            </dialog>
        </div>
    )
}

export function TeacherExamSchedule({
    fields,
    edit,
    sectionAlert,
}: Pick<ReturnType<typeof useExamDraft>, 'fields' | 'edit'> & { sectionAlert: ReactNode }) {
    const [date, time] = splitSchedule(fields.opens_at)
    const [closeDate, closeTime] = splitSchedule(fields.closes_at)
    const { duration_minutes: duration } = fields
    const windowMinutes =
        date && time && closeDate && closeTime
            ? minutesBetweenCenterTimes(fields.opens_at ?? '', fields.closes_at ?? '')
            : NaN

    function updateDateTime(field: ScheduleField, nextDate: string, nextTime: string) {
        edit(field, joinSchedule(nextDate, nextTime))
    }

    return (
        <section className="exam-card exam-fields" aria-labelledby="exam-event-schedule-title">
            <header className="exam-card-head">
                <h2 id="exam-event-schedule-title">
                    <CalendarDays aria-hidden="true" />
                    Thời gian thi
                    {sectionAlert}
                </h2>
            </header>
            <fieldset className="exam-timing-window">
                <legend>Khung giờ mở kỳ thi</legend>
                <div className="exam-timing-row">
                    <label>
                        Ngày mở
                        <input
                            name="date"
                            type="date"
                            required
                            value={date}
                            onChange={(event) => {
                                const nextDate = event.target.value
                                updateDateTime('opens_at', nextDate, time)
                                if (nextDate && !closeDate) updateDateTime('closes_at', nextDate, closeTime)
                            }}
                        />
                    </label>
                    <ExamTimePicker
                        label="Giờ mở"
                        value={time}
                        onChange={(nextTime) => updateDateTime('opens_at', date, nextTime)}
                    />
                </div>
                <div className="exam-timing-row">
                    <label>
                        Ngày đóng
                        <input
                            name="closeDate"
                            type="date"
                            required
                            value={closeDate}
                            onChange={(event) => {
                                updateDateTime('closes_at', event.target.value, closeTime)
                            }}
                        />
                    </label>
                    <ExamTimePicker
                        label="Giờ đóng"
                        value={closeTime}
                        onChange={(nextTime) => updateDateTime('closes_at', closeDate, nextTime)}
                    />
                </div>
            </fieldset>
            <label>
                Thời lượng làm bài mỗi học sinh (phút)
                <input
                    name="duration"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={duration ?? ''}
                    onChange={(event) =>
                        edit(
                            'duration_minutes',
                            Number.isFinite(event.target.valueAsNumber)
                                ? event.target.valueAsNumber
                                : null,
                        )
                    }
                />
            </label>
            <p
                className="exam-wizard-selection exam-timing-summary"
                id="exam-event-end-time"
                role="status"
            >
                {!Number.isFinite(windowMinutes) || !duration ? (
                    'Chọn giờ mở, giờ đóng và nhập thời lượng làm bài.'
                ) : windowMinutes <= 0 ? (
                    'Giờ đóng phải sau giờ mở.'
                ) : (
                    <>
                        <span>
                            Mở {windowMinutes} phút · Làm bài {duration} phút/em
                        </span>
                        <span>
                            {windowMinutes >= duration
                                ? `Khoảng dư: ${windowMinutes - duration} phút`
                                : `Khung giờ mở thiếu ${duration - windowMinutes} phút.`}
                        </span>
                    </>
                )}
            </p>
        </section>
    )
}
