import { DateInput } from '../../../../../components/DateInput'
import { CalendarDays, Clock, Info } from 'lucide-react'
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

const suggestedTags = [
    'Đại số', 'Hình học', 'Giải tích', 'Xác suất và thống kê',
    'Ôn giữa kì 1', 'Ôn cuối kì 1', 'Ôn giữa kì 2', 'Ôn cuối kì 2', 'Ôn thi tốt nghiệp',
]

function PracticeTags({ tags, onChange }: { tags: string[]; onChange: (tags: string[] | null) => void }) {
    const [custom, setCustom] = useState('')
    const normalized = custom.trim().replace(/\s+/g, ' ')
    const choices = [...new Set([...suggestedTags, ...tags])]
    const full = tags.length >= 12

    function toggle(tag: string) {
        const next = tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag]
        onChange(next.length ? next : null)
    }

    function add() {
        if (!normalized || full) return
        const tag = choices.find(item => item.toLowerCase() === normalized.toLowerCase()) ?? normalized
        if (!tags.includes(tag)) toggle(tag)
        setCustom('')
    }

    return <fieldset className="exam-tag-picker">
        <legend>Thẻ phân loại · chọn một hoặc nhiều</legend>
        <div className="exam-tag-options">
            {choices.map(tag => <button type="button" key={tag} aria-pressed={tags.includes(tag)}
                disabled={full && !tags.includes(tag)} onClick={() => toggle(tag)}>{tag}</button>)}
        </div>
        <div className="exam-add-tag">
            <input aria-label="Thẻ khác" placeholder={full ? 'Đã chọn đủ 12 thẻ' : 'Thẻ khác, ví dụ Đạo hàm'}
                maxLength={50} disabled={full} value={custom} onChange={event => setCustom(event.target.value)}
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        add()
                    }
                }} />
            <button type="button" disabled={full || !normalized} onClick={add}>Thêm thẻ</button>
        </div>
    </fieldset>
}

export function TeacherExamSchedule({
    editFields,
    fields,
    edit,
    sectionAlert,
    withoutLesson,
    onWithoutLessonChange,
}: Pick<ReturnType<typeof useExamDraft>, 'fields' | 'edit' | 'editFields'> & {
    sectionAlert: ReactNode
    withoutLesson: boolean
    onWithoutLessonChange: (value: boolean) => void
}) {
    const [date, time] = splitSchedule(fields.opens_at)
    const [closeDate, closeTime] = splitSchedule(fields.closes_at)
    const { duration_minutes: duration } = fields
    const fixed = fields.kind === 'homework' && fields.homework_mode === 'fixed'
    const timedExam = fields.kind === 'exam'
    const noLesson = withoutLesson && !fields.homework_week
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
                    {timedExam ? <CalendarDays aria-hidden="true" /> : <Clock aria-hidden="true" />}
                    {fields.kind === 'exam' ? 'Thời gian thi' : 'Thời gian làm bài'}
                    {sectionAlert}
                </h2>
            </header>
            {fields.kind === 'practice' && <>
                <label>Khối của đề
                    <select value={fields.practice_grade ?? ''} required
                        onChange={event => edit('practice_grade', Number(event.target.value) || null)}>
                        <option value="">Chọn khối</option>
                        {[10, 11, 12].map(grade => <option key={grade} value={grade}>Khối {grade}</option>)}
                    </select>
                </label>
                <PracticeTags tags={fields.practice_tags ?? []} onChange={tags => edit('practice_tags', tags)} />
            </>}
            {fields.kind === 'homework' && <>
                <div className="grid gap-1.5">
                    <span className="font-bold">Gắn bài với</span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#e9f1fc] p-1" role="group" aria-label="Gắn bài với">
                        {[false, true].map(value => (
                            <button key={String(value)} type="button" aria-pressed={noLesson === value}
                                className="min-h-10 cursor-pointer rounded-lg border-0 px-2 font-bold text-[#3b5984] hover:bg-[#dbe8f9] aria-pressed:bg-[#235e9f] aria-pressed:text-white"
                                onClick={() => {
                                    onWithoutLessonChange(value)
                                    if (value) edit('homework_week', null)
                                }}>
                                {value ? 'Không theo buổi' : 'Theo buổi học'}
                            </button>
                        ))}
                    </div>
                </div>
                {!noLesson && <label>Buổi học
                    <input type="number" name="homeworkWeek" inputMode="numeric" min={1} step={1} required
                        placeholder="Ví dụ 8" value={fields.homework_week ?? ''}
                        onChange={event => edit('homework_week', event.target.value ? event.target.valueAsNumber : null)} />
                </label>}
                <label>Hạn nộp
                    <select value={fields.homework_mode ?? 'next_lesson'} onChange={event => editFields({
                        homework_mode: event.target.value === 'fixed' ? 'fixed' : 'next_lesson', closes_at: null,
                    })}>
                        <option value="next_lesson">Theo buổi học tiếp theo của từng em</option>
                        <option value="fixed">Cô đặt hạn chung cho cả khối</option>
                    </select>
                </label>
                {fixed && <div className="exam-timing-row">
                    <label>Ngày hết hạn
                        <DateInput fieldName="closeDate" label="Ngày hết hạn" required value={closeDate}
                            onChange={day => updateDateTime('closes_at', day, closeTime)} />
                    </label>
                    <ExamTimePicker label="Giờ hết hạn" value={closeTime}
                        onChange={time => updateDateTime('closes_at', closeDate, time)} />
                </div>}
            </>}
            {fields.kind === 'exam' && <fieldset className="exam-timing-window">
                <legend>Khung giờ mở kỳ thi</legend>
                <div className="exam-timing-row">
                    <label>
                        Ngày mở
                        <DateInput
                            fieldName="date"
                            label="Ngày mở"
                            required
                            value={date}
                            onChange={(nextDate) => {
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
                        <DateInput
                            fieldName="closeDate"
                            label="Ngày đóng"
                            required
                            value={closeDate}
                            onChange={(day) => updateDateTime('closes_at', day, closeTime)}
                        />
                    </label>
                    <ExamTimePicker
                        label="Giờ đóng"
                        value={closeTime}
                        onChange={(nextTime) => updateDateTime('closes_at', closeDate, nextTime)}
                    />
                </div>
            </fieldset>}
            <label>
                {timedExam ? 'Thời lượng làm bài mỗi học sinh (phút)' : 'Thời lượng mỗi lượt làm bài'}
                <span className={timedExam ? undefined : 'exam-duration-input'}>
                    <input
                        name="duration"
                        type="number"
                        inputMode="numeric"
                        placeholder={timedExam ? undefined : 'Nhập số phút'}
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
                    {!timedExam && <span>phút</span>}
                </span>
            </label>
            {!timedExam && (
                <div className="exam-duration-options" role="group" aria-label="Chọn nhanh thời lượng">
                    {[15, 30, 45, 60, 90].map(value => (
                        <button key={value} type="button" aria-pressed={duration === value}
                            onClick={() => edit('duration_minutes', value)}>
                            {value} phút
                        </button>
                    ))}
                </div>
            )}
            <p
                className="exam-wizard-selection exam-timing-summary"
                id="exam-event-end-time"
                role="status"
            >
                {!timedExam && <Info size={16} aria-hidden="true" />}
                {fields.kind === 'practice' ? 'Đề hiện trong Tự luyện ngay khi phát hành. Học sinh có thể làm lại nhiều lần, không có hạn nộp.'
                  : fixed ? 'Giao ngay khi phát hành. Hạn nộp chung theo giờ Việt Nam, không thay đổi khi học sinh đổi ca.'
                  : fields.kind === 'homework' ? 'Giao ngay khi phát hành. Học sinh nộp trước buổi học tiếp theo. Nếu đổi ca tạm thời, hạn nộp tự cập nhật theo ca mới.'
                  : !Number.isFinite(windowMinutes) || !duration ? (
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
                {fields.kind === 'homework' && (noLesson ? ' Bài hiện ở trang chủ và Phòng thi ảo, không nằm trong buổi nào.'
                    : fields.homework_week ? ` Bài hiện ở trang chủ, Phòng thi ảo và trong Buổi ${fields.homework_week} của khối nhận bài.` : null)}
            </p>
        </section>
    )
}
