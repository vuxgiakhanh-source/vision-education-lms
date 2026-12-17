import { formatDayMonthYear } from '../lib/date'

type Identity = { name: string; birthDate?: string | null; studentId?: number }

export function rosterIdentities(students: Identity[], withAvatar = true) {
    // Compare the full roster so filtering never hides a distinguishing detail.
    const identities = new Map<string, Map<string, number>>()
    const nameKey = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi')
    for (const student of students) {
        const key = nameKey(student.name)
        const dates = identities.get(key) ?? new Map<string, number>()
        const date = student.birthDate ?? ''
        dates.set(date, (dates.get(date) ?? 0) + 1)
        identities.set(key, dates)
    }
    return (student: Identity) => {
        const dates = identities.get(nameKey(student.name))
        const sameDate = (dates?.get(student.birthDate ?? '') ?? 0) > 1
        const duplicate = (dates?.size ?? 0) > 1 || sameDate
        return (
            <span className={withAvatar ? 'roster-name' : undefined}>
                {withAvatar && <span className="roster-avatar" aria-hidden="true">{student.name.trim().split(/\s+/).at(-1)?.[0]}</span>}
                <span>{student.name}
                    {duplicate && student.birthDate && <time dateTime={student.birthDate}> · {formatDayMonthYear(student.birthDate)}</time>}
                    {duplicate && (!student.birthDate || sameDate) && student.studentId && <small> · HS{student.studentId}</small>}
                </span>
            </span>
        )
    }
}
