import { useId, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { searchText } from '../../../../lib/text'
import s from './TeacherAdjustment.module.css'

type Option = { id: number; label: string }

export function TeacherStudentSearch({ options, value, onChange }: {
    options: Option[]; value: number; onChange: (id: number) => void
}) {
    const id = useId()
    const input = useRef<HTMLInputElement>(null)
    const [query, setQuery] = useState('')
    const [open, setOpen] = useState(false)
    const [index, setIndex] = useState(0)
    const selected = options.find(o => o.id === value)
    const needle = searchText(query).replace(/\s/g, '')
    const matches = options.filter(o => searchText(o.label).replace(/\s/g, '').includes(needle))
    function choose(option: Option) {
        onChange(option.id)
        setQuery('')
        setOpen(false)
        setIndex(0)
    }
    function type(text: string) {
        setQuery(text)
        onChange(0)
        setOpen(true)
        setIndex(0)
    }
    return <div className={s.search} onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }}>
        <label htmlFor={id}>Học sinh</label>
        <div className={s.field}>
            <Search size={17}/>
            <input id={id} ref={input} role="combobox" aria-expanded={open} autoComplete="off"
                aria-controls={id + '-list'} aria-autocomplete="list"
                aria-activedescendant={open && matches[index] ? id + '-' + index : undefined}
                placeholder="Tìm theo tên hoặc mã học sinh" value={selected?.label ?? query}
                onFocus={e => { setOpen(true); e.target.select() }} onClick={() => setOpen(true)}
                onChange={e => type(e.target.value)} onKeyDown={e => {
                    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false) }
                    if (e.key === 'Enter' && open) {
                        e.preventDefault()
                        if (matches[index]) choose(matches[index])
                    }
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault()
                        setOpen(true)
                        const next = Math.max(0, Math.min(matches.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))
                        setIndex(next)
                        document.getElementById(id + '-' + next)?.scrollIntoView({block: 'nearest'})
                    }
                }}/>
            {(selected || query) && <button type="button" aria-label="Xóa lựa chọn" onClick={() => {
                type(''); input.current?.focus()
            }}><X size={16}/></button>}
        </div>
        {open && <div role="listbox" id={id + '-list'} aria-label="Học sinh" className={s.list}>
            {matches.map((o, i) => <button type="button" role="option" tabIndex={-1} key={o.id}
                id={id + '-' + i} aria-selected={index === i} onMouseDown={e => e.preventDefault()}
                onClick={() => choose(o)}>{o.label}</button>)}
            {!matches.length && <p>Không tìm thấy học sinh.</p>}
        </div>}
    </div>
}
