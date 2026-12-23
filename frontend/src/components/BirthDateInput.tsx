import { formatCenterDate, formatDayMonthYear } from '../lib/date'

export const birthDateError = 'Nhập ngày sinh như 4/3/2010 hoặc để trống. Ngày sinh không được ở tương lai.'

// null means omitted. An invalid date must never be silently submitted as an empty one.
export function readBirthDate(fields: FormData): string | null | undefined {
    return parseBirthDate(String(fields.get('date_of_birth') ?? ''))
}

function parseBirthDate(value: string): string | null | undefined {
    const text = value.trim()
    if (!text) return null
    const parts = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    if (!parts) return undefined
    const [, d, m, year] = parts
    const iso = `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
    if (iso < '1000-01-01' || iso > formatCenterDate(new Date())) return undefined
    const day = new Date(iso)
    return Number.isFinite(day.getTime()) && day.toISOString().startsWith(iso) ? iso : undefined
}

export function BirthDateInput({ clearError }: { clearError?: () => void }) {
    return (
        <input
            name="date_of_birth"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={Boolean(clearError)}
            placeholder="DD/MM/YYYY"
            onBlur={({ currentTarget: input }) => {
                const iso = parseBirthDate(input.value)
                if (iso) input.value = formatDayMonthYear(iso)
            }}
            onChange={({ currentTarget: input }) => {
                clearError?.()
                if (input.selectionStart !== input.value.length || input.value.endsWith('/')) return
                const parts = input.value.match(/^(\d{2})\/?(\d{1,2})\/?(\d{0,4})$/)
                if (parts) input.value = parts.slice(1).filter(Boolean).join('/')
            }}
        />
    )
}
