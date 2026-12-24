import room from '../pages/teacherExamOverviewClasses'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search, Users } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import type { TeacherAttendanceClass } from '../../../classes/attendance/services/teacherAttendanceService'

type Catalog = TeacherAttendanceClass[]

function gradeOf(name: string, catalog: Catalog) {
    const matches = catalog.filter((c) => c.name === name)
    if (matches.length > 1) return undefined
    return matches[0]?.grade ?? (Number(name.match(/(?:^|\s)(10|11|12)(?=[a-z]|\s|$)/i)?.[1]) || undefined)
}

function shortName(name: string) {
    if (name.includes(' · #')) return name
    return name.trim().match(/(?:^|\s)((?:10|11|12)[a-z]\d{0,2})(?=\s|$)/i)?.[1] ?? name.trim()
}

export function TeacherExamGroups({
    groups,
    title,
    catalog,
    audience,
}: {
    groups: string[]
    title: string
    catalog: Catalog
    audience: string
}) {
    const id = useId()
    if (!groups.length)
        return (
            <span className={room.classTag} data-tone="individual">
                Giao riêng
            </span>
        )
    const grade = gradeOf(groups[0], catalog)
    const same = grade && groups.every((name) => gradeOf(name, catalog) === grade)
    const peers = catalog.filter((c) => c.grade === grade)
    const whole =
        same &&
        groups.length > 1 &&
        (audience === 'Khối ' + grade ||
            (peers.length === groups.length &&
                new Set(groups).size === groups.length &&
                peers.every((c) => groups.includes(c.name))))
    const labels = groups.map(shortName)
    const compact =
        !whole &&
        groups.length <= 2 &&
        new Set(labels).size === groups.length &&
        labels.every((l) => l.length <= (groups.length === 1 ? 8 : 4) || (groups.length === 1 && l.includes(' · #')))
    const summary = whole ? 'Khối ' + grade : groups.length + ' lớp'
    return (
        <>
            <button
                type="button"
                className={room.groups}
                popoverTarget={id}
                aria-label={'Xem ' + groups.length + ' lớp của kỳ thi ' + title}
                title={groups.join(', ')}
            >
                {compact ? (
                    labels.map((l, i) => (
                        <span key={l} className={room.classTag} data-tone={gradeOf(groups[i], catalog)}>
                            {l}
                        </span>
                    ))
                ) : (
                    <span className={room.classTag} data-tone={same ? grade : 'multiple'}>
                        <Users size={14} aria-hidden="true" />
                        {summary}
                    </span>
                )}
            </button>
            <div popover="auto" id={id} className={room.groupList}>
                <strong>
                    {title} · {groups.length} lớp
                </strong>
                <ul>
                    {groups.map((name, i) => (
                        <li key={i}>
                            <span className={room.classTag} data-tone={gradeOf(name, catalog)}>
                                {name}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        </>
    )
}

export function TeacherExamClassFilter({
    labels,
    groups,
    catalog,
    value,
    onChange,
}: {
    labels: Map<string, string>
    groups: string[]
    catalog: Catalog
    value: string
    onChange: (name: string) => void
}) {
    const id = useId()
    const trigger = useRef<HTMLButtonElement>(null)
    const menu = useRef<HTMLDivElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const label = (key: string) => labels.get(key) ?? (key || 'Tất cả lớp')
    const options = ['', ...groups].filter((name) => searchText(label(name)).includes(searchText(query)))
    function choose(name: string) {
        onChange(name)
        menu.current?.hidePopover()
        trigger.current?.focus()
    }
    function move(index: number) {
        setActive(index)
        document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' })
    }
    function keyDown(e: KeyboardEvent<HTMLInputElement>) {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Tab') {
            menu.current?.hidePopover()
            trigger.current?.focus()
            return
        }
        if (!options.length) return
        if (e.key === 'Enter') {
            e.preventDefault()
            choose(options[active] ?? options[0])
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            move((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
        }
    }
    return (
        <>
            <button
                type="button"
                className={room.filterTrigger}
                ref={trigger}
                popoverTarget={id}
                aria-label={'Lọc kỳ thi theo lớp hoặc khối: ' + (label(value))}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        menu.current?.showPopover()
                    }
                }}
            >
                <span>{label(value)}</span>
                <ChevronDown size={16} aria-hidden="true" />
            </button>
            <div
                id={id}
                ref={menu}
                popover="auto"
                className={room.classPicker}
                onToggle={(e) => {
                    if (e.newState !== 'open') {
                        setQuery('')
                        setActive(0)
                        return
                    }
                    const index = value ? groups.indexOf(value) + 1 : 0
                    input.current?.focus({ preventScroll: true })
                    move(index)
                }}
            >
                <label>
                    <Search size={17} aria-hidden="true" />
                    <input
                        ref={input}
                        placeholder="Tìm lớp..."
                        aria-label="Tìm lớp"
                        role="combobox"
                        aria-expanded="true"
                        aria-autocomplete="list"
                        aria-controls={id + '-list'}
                        aria-activedescendant={options.length ? id + '-' + active : undefined}
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value)
                            setActive(0)
                        }}
                        onKeyDown={keyDown}
                    />
                </label>
                <div id={id + '-list'} role="listbox" aria-label="Lớp học">
                    {options.map((name, i) => (
                        <div
                            key={name}
                            id={id + '-' + i}
                            role="option"
                            aria-selected={name === value}
                            data-active={i === active}
                            onMouseMove={() => setActive(i)}
                            onClick={() => choose(name)}
                        >
                            <i data-grade={gradeOf(label(name), catalog)} />
                            <span>{label(name)}</span>
                            {name === value && <Check size={16} aria-hidden="true" />}
                        </div>
                    ))}
                </div>
                {!options.length && <p role="status">Không tìm thấy lớp</p>}
            </div>
        </>
    )
}
