import { useState, type ComponentProps } from 'react'
import styles from './TeacherAssistantSelect.module.css'

type Props = Omit<ComponentProps<'select'>, 'value' | 'defaultValue'> & {
    value?: string
    defaultValue?: string
    staff: [string, string][]
    placeholder: string
    skip?: boolean
}

function initial(name?: string) {
    return name?.replace(/ \(đã khóa\)$/, '').trim().split(/\s+/).at(-1)?.[0]
}

export function TeacherAssistantSelect({ value, defaultValue, staff, placeholder, skip, onChange, ...props }: Props) {
    const [local, setLocal] = useState(defaultValue ?? '')
    const current = value ?? local
    const avatar = initial(staff.find(([id]) => id === current)?.[1])
    return <span className={styles.wrap}>
        {avatar && <span className={styles.avatar} aria-hidden="true">{avatar}</span>}
        <select {...props} value={current} onChange={e => { setLocal(e.target.value); onChange?.(e) }}>
            <option value="" disabled>{placeholder}</option>
            {current && current !== 'skip' && !avatar && <option value={current} disabled>Trợ giảng đã khóa</option>}
            {staff.map(([id, name]) => <option key={id} value={id} data-initial={initial(name)}>{name}</option>)}
            {skip && <option value="skip">Không tính công</option>}
        </select>
    </span>
}
