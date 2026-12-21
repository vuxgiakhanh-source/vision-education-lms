import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, Folder, Search } from 'lucide-react'
import { searchText } from '../lib/text'
import b from './KnowledgeFilter.module.css'

export type KnowledgeNode = { id: string; name: string; parent: string; label: string; ancestorIds: string[] }

export function KnowledgeFilter({
    label,
    searchLabel,
    clearLabel,
    groups,
    options,
    value,
    change,
}: {
    label: string
    searchLabel: string
    clearLabel: string
    groups: { id: string; label: string }[]
    options: KnowledgeNode[]
    value: string
    change: (id: string) => void
}) {
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const root = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const field = useRef<HTMLInputElement>(null)
    const id = useId()
    const selected = options.find((node) => node.id === value)
    const keyword = searchText(search)

    useEffect(() => {
        if (!open) return
        field.current?.focus()
        function outside(event: PointerEvent) {
            if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
        }
        document.addEventListener('pointerdown', outside)
        return () => document.removeEventListener('pointerdown', outside)
    }, [open])

    function choose(id: string) {
        change(id)
        setOpen(false)
        trigger.current?.focus()
    }

    const matches = new Set<string>()
    if (keyword) {
        for (const node of options) {
            if (searchText(node.label).includes(keyword)) {
                matches.add(node.id)
                node.ancestorIds.forEach((id) => matches.add(id))
            }
        }
    }
    const branches = new Map<string, KnowledgeNode[]>()
    for (const node of options) {
        if (keyword && !matches.has(node.id)) continue
        const children = branches.get(node.parent) ?? []
        children.push(node)
        branches.set(node.parent, children)
    }

    function tree(parent: string, depth = 0): ReactNode {
        return branches.get(parent)?.map((node) => {
            const hasChildren = branches.has(node.id)
            const isExpanded = Boolean(keyword) || expanded.has(node.id)
            return (
                <div key={node.id}>
                    <div className={b.knowledgeRow} style={{ paddingInlineStart: Math.min(depth, 5) * 12 }}>
                        {hasChildren ? (
                            <button
                                type="button"
                                className={b.branchToggle}
                                aria-expanded={isExpanded}
                                aria-label={(isExpanded ? 'Thu gọn ' : 'Mở ') + node.name}
                                onClick={() => {
                                    if (keyword) return
                                    setExpanded((previous) => {
                                        const next = new Set(previous)
                                        if (next.has(node.id)) next.delete(node.id)
                                        else next.add(node.id)
                                        return next
                                    })
                                }}
                                disabled={!!keyword}
                            >
                                {isExpanded ? <ChevronDown /> : <ChevronRight />}
                            </button>
                        ) : (
                            <span className={b.branchToggle} />
                        )}
                        <button
                            type="button"
                            className={b.knowledgeChoice}
                            aria-pressed={value === node.id}
                            onClick={() => choose(node.id)}
                        >
                            <Folder aria-hidden="true" />
                            <span>{node.name}</span>
                            {value === node.id && <Check aria-hidden="true" />}
                        </button>
                    </div>
                    {hasChildren && isExpanded && tree(node.id, depth + 1)}
                </div>
            )
        })
    }

    return (
        <div
            className={b.knowledgeFilter}
            ref={root}
            onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
            }}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && open) {
                    event.stopPropagation()
                    setOpen(false)
                    trigger.current?.focus()
                }
            }}
        >
            <button
                className={b.knowledgeTrigger}
                type="button"
                ref={trigger}
                aria-label={label}
                aria-expanded={open}
                aria-controls={id}
                title={selected?.label}
                onClick={() => {
                    if (!open) {
                        setSearch('')
                        setExpanded(new Set(selected?.ancestorIds ?? []))
                    }
                    setOpen(!open)
                }}
            >
                <Folder aria-hidden="true" />
                <span>{selected?.name ?? label}</span>
                <ChevronDown aria-hidden="true" />
            </button>
            {open && (
                <div className={b.knowledgePopup} id={id}>
                    <label className={b.knowledgeSearch}>
                        <Search aria-hidden="true" />
                        <input
                            type="search"
                            ref={field}
                            aria-label={searchLabel}
                            value={search}
                            placeholder={searchLabel + '…'}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </label>
                    <div className={b.knowledgeTree}>
                        <button
                            type="button"
                            className={b.knowledgeChoice}
                            aria-pressed={!value}
                            onClick={() => choose('')}
                        >
                            <span>{clearLabel}</span>
                            {!value && <Check aria-hidden="true" />}
                        </button>
                        {groups.map(
                            (group) =>
                                branches.has(group.id) && (
                                    <div key={group.id} className={b.knowledgeGrade}>
                                        <strong>{group.label}</strong>
                                        {tree(group.id)}
                                    </div>
                                ),
                        )}
                        {!branches.size && (
                            <p className={b.knowledgeEmpty}>
                                {keyword ? 'Không tìm thấy mục phù hợp.' : 'Chưa có mục trong cây kiến thức.'}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
