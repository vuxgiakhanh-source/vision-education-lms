import { ChevronDown } from 'lucide-react'

import { sessionOptions, type Choice } from '../../components/sessionOptions'

export function TeacherAttendancePicker({ choices, value, disabled, onSelect }: {
    choices: Choice[]
    value: Choice['id']
    disabled?: boolean
    onSelect: (id: string) => void
}) {
    const options = sessionOptions(choices)

    return (
        <div className="attendance-picker">
            <span aria-hidden="true">{options.find(option => option.id === value)?.label}</span>
            <ChevronDown size={16} aria-hidden="true" />
            <select className="attendance-control" aria-label="Chọn buổi điểm danh" value={value}
                disabled={disabled} onChange={event => onSelect(event.target.value)}>
                {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
        </div>
    )
}
