import { CalendarDays } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDayMonthYear } from '../lib/date'
import { useFormReset } from '../lib/useFormReset'

function parseDay(text: string) {
    const parts = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    if (!parts) return ''
    const iso = `${parts[3]}-${parts[2].padStart(2, '0')}-${parts[1].padStart(2, '0')}`
    const day = new Date(iso)
    return iso >= '1000' && Number.isFinite(day.getTime()) && day.toISOString().startsWith(iso) ? iso : ''
}

type DateInputProps = {
    id?: string
    /** Tên trường trong form. Giá trị gửi đi vẫn là YYYY-MM-DD. */
    name?: string
    value?: string
    defaultValue?: string
    /** Trả về YYYY-MM-DD, hoặc chuỗi rỗng khi ô trống hay chưa gõ đủ ngày. */
    onChange?: (day: string) => void
    min?: string
    max?: string
    required?: boolean
    disabled?: boolean
    label?: string
    /** Tên đặt thẳng lên ô nhìn thấy, dùng khi màn hình cần tìm và focus ô theo tên. */
    fieldName?: string
    className?: string
    invalid?: boolean
    describedBy?: string
}

/** Ô ngày luôn hiện ngày/tháng/năm, không theo ngôn ngữ của trình duyệt. Gõ tay hoặc bấm biểu tượng lịch. */
export function DateInput({ id, name, value, defaultValue = '', onChange, min, max, required, disabled, label, fieldName,
    className = '', invalid, describedBy }: DateInputProps) {
    const field = useRef<HTMLInputElement>(null)
    const [text, setText] = useState(() => (value ?? defaultValue) && formatDayMonthYear(value ?? defaultValue))
    const iso = parseDay(text)
    const [given, setGiven] = useState(value)
    if (value !== given) {
        setGiven(value)
        if ((value ?? '') !== iso) setText(value ? formatDayMonthYear(value) : '')
    }
    const problem = !text ? '' : !iso ? 'Nhập ngày theo dạng ngày/tháng/năm, ví dụ 24/12/2026.'
        : min && iso < min ? `Chọn từ ngày ${formatDayMonthYear(min)} trở đi.`
            : max && iso > max ? `Chọn đến ngày ${formatDayMonthYear(max)}.` : ''
    useEffect(() => { field.current?.setCustomValidity(problem) }, [problem])
    useFormReset(field, () => setText(defaultValue && formatDayMonthYear(defaultValue)))

    function change(next: string) {
        setText(next)
        const day = parseDay(next)
        if (day !== iso) onChange?.(day)
    }

    return (
        <span className={`relative block min-w-0 ${className}`}>
            <input ref={field} id={id} name={fieldName} type="text" inputMode="numeric" autoComplete="off" placeholder="DD/MM/YYYY"
                className="w-full pr-9!" value={text} required={required} disabled={disabled} aria-label={label}
                aria-invalid={invalid || undefined} aria-describedby={describedBy}
                onChange={event => {
                    const { value: typed, selectionStart } = event.target
                    // Tự thêm dấu gạch khi đang gõ ở cuối ô, không can thiệp lúc xóa hay sửa giữa chừng.
                    const parts = typed.length > text.length && selectionStart === typed.length && !typed.endsWith('/')
                        ? typed.match(/^(\d{2})\/?(\d{1,2})\/?(\d{0,4})$/) : null
                    change(parts ? parts.slice(1).filter(Boolean).join('/') : typed)
                }}
                onBlur={() => { if (iso) setText(formatDayMonthYear(iso)) }} />
            <span className="absolute! inset-y-0! right-0! left-auto! grid! w-9! place-items-center rounded-[.5rem] bg-transparent! p-0! text-[#3d567d]! focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[#5c8fe0]">
                <CalendarDays size={16} aria-hidden="true" />
                <input type="date" aria-label={`Mở lịch${label ? ' – ' + label : ''}`} min={min} max={max} disabled={disabled}
                    value={problem ? '' : iso}
                    className="absolute! inset-0! m-0! h-full! min-h-0! w-full! min-w-0! cursor-pointer border-0! p-0! opacity-0! disabled:cursor-default
                        [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:m-0
                        [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:p-0"
                    onKeyDown={event => {
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        event.currentTarget.showPicker?.()
                    }}
                    onChange={event => change(event.target.value && formatDayMonthYear(event.target.value))} />
            </span>
            {name && <input type="hidden" name={name} value={iso} disabled={disabled} />}
        </span>
    )
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/

/** Ngày và giờ cạnh nhau, giờ dạng 24 tiếng. Giá trị là YYYY-MM-DDTHH:MM, rỗng khi chưa đủ cả hai. */
export function DateTimeInput({ value, onChange, required, disabled, label, fieldName, invalid, describedBy }: {
    value: string
    onChange: (moment: string) => void
    required?: boolean
    disabled?: boolean
    label: string
    fieldName?: string
    invalid?: boolean
    describedBy?: string
}) {
    const time = useRef<HTMLInputElement>(null)
    const [day, setDay] = useState(value.slice(0, 10))
    const [hour, setHour] = useState(value.slice(11, 16))
    const moment = day && clock.test(hour) ? `${day}T${hour}` : ''
    const [given, setGiven] = useState(value)
    if (value !== given) {
        setGiven(value)
        if (value !== moment) {
            setDay(value.slice(0, 10))
            setHour(value.slice(11, 16))
        }
    }
    const problem = hour && !clock.test(hour) ? 'Nhập giờ theo dạng 24 tiếng, ví dụ 07:30 hoặc 19:00.' : ''
    useEffect(() => { time.current?.setCustomValidity(problem) }, [problem])

    function change(nextDay: string, nextHour: string) {
        setDay(nextDay)
        setHour(nextHour)
        const next = nextDay && clock.test(nextHour) ? `${nextDay}T${nextHour}` : ''
        if (next !== moment) onChange(next)
    }

    return (
        <span className="grid! min-w-0 grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <DateInput value={day} onChange={next => change(next, hour)} required={required} disabled={disabled} label={`Ngày – ${label}`}
                fieldName={fieldName} invalid={invalid} describedBy={describedBy} />
            <input ref={time} type="text" inputMode="numeric" autoComplete="off" placeholder="HH:MM" maxLength={5} className="w-full min-w-0"
                aria-label={`Giờ – ${label}`} aria-invalid={invalid || undefined} value={hour} required={required || !!day} disabled={disabled}
                onChange={event => {
                    const typed = event.target.value
                    const parts = typed.length > hour.length ? typed.match(/^(\d{2}):?(\d{1,2})$/) : null
                    change(day, parts ? `${parts[1]}:${parts[2]}` : typed)
                }}
                onBlur={() => { if (/^\d:[0-5]\d$/.test(hour)) change(day, '0' + hour) }} />
        </span>
    )
}
