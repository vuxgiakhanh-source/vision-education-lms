import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, Folder, Search } from 'lucide-react'
import { searchText } from '../lib/text'

const branchToggle = 'flex min-h-[34px] w-[27px] flex-none items-center gap-2 rounded-[8px]'
const choice = [
    // teacherBankClasses centers all buttons until the bank is migrated.
    'flex min-h-[34px] w-full min-w-0 items-center justify-start! gap-2 rounded-[8px] px-2 py-1 text-start font-[650]',
    'hover:bg-[#eaf2ff] hover:text-[#0756ca] aria-pressed:bg-[#eaf2ff] aria-pressed:text-[#0756ca]',
    '[&>span]:min-w-0 [&>span]:leading-[1.4] [&>span]:whitespace-normal [&>span]:wrap-anywhere',
].join(' ')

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
                    <div className="flex items-center" style={{ paddingInlineStart: Math.min(depth, 5) * 12 }}>
                        {hasChildren ? (
                            <button
                                type="button"
                                className={branchToggle}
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
                            <span className={branchToggle} />
                        )}
                        <button
                            type="button"
                            className={`${choice} flex-[1_1_0]`}
                            aria-pressed={value === node.id}
                            onClick={() => choose(node.id)}
                        >
                            <Folder aria-hidden="true" />
                            <span>{node.name}</span>
                            {value === node.id && <Check className="ms-auto" aria-hidden="true" />}
                        </button>
                    </div>
                    {hasChildren && isExpanded && tree(node.id, depth + 1)}
                </div>
            )
        })
    }

    return (
        <div
            className="relative min-w-0 flex-[1_1_135px] [@media(max-width:740px)]:basis-full
                [&_svg]:size-4 [&_svg]:flex-none [&_svg]:text-[#36527c]"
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
                className="flex min-h-[36px] w-full items-center justify-start gap-2 rounded-[11px] border border-[#d5e2f6]
                    bg-white px-[10px] py-0 font-[650] text-[#163361] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3076ed]"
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
                <span className="min-w-0 truncate">{selected?.name ?? label}</span>
                <ChevronDown className={open ? 'ms-auto transform-[rotate(180deg)]' : 'ms-auto'} aria-hidden="true" />
            </button>
            {open && (
                <div id={id} className="absolute top-[calc(100%+5px)] left-0 z-5 rounded-[12px] border border-[#d5e2f6] bg-white p-[7px]
                    w-[var(--knowledge-popup-width,min(360px,calc(100vw-30px)))] shadow-[0_10px_25px_#13366d23]
                    [@media(max-width:740px)]:w-[calc(100vw-52px)]">
                    <label className="mb-[5px] flex min-h-[36px] items-center gap-2 rounded-[9px] border border-[#d5e2f6] bg-white px-[9px] py-1
                        focus-within:border-[#3076ed] focus-within:shadow-[0_0_0_3px_#3076ed1a]">
                        <Search aria-hidden="true" />
                        <input
                            type="search"
                            className="w-full min-w-0 bg-transparent focus:outline-none"
                            ref={field}
                            aria-label={searchLabel}
                            value={search}
                            placeholder={searchLabel + '…'}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </label>
                    <div className="grid max-h-[min(290px,42dvh)] grid-cols-1 gap-1 overflow-auto overscroll-contain p-[2px] [scrollbar-width:thin]">
                        <button
                            type="button"
                            className={choice}
                            aria-pressed={!value}
                            onClick={() => choose('')}
                        >
                            <span>{clearLabel}</span>
                            {!value && <Check className="ms-auto" aria-hidden="true" />}
                        </button>
                        {groups.map(
                            (group) =>
                                branches.has(group.id) && (
                                    <div key={group.id}>
                                        <strong className="block px-[9px] py-[6px] text-[.75rem] wrap-anywhere text-[#536b8d]">{group.label}</strong>
                                        {tree(group.id)}
                                    </div>
                                ),
                        )}
                        {!branches.size && (
                            <p className="px-[9px] py-[7px] text-[#536b8d]">
                                {keyword ? 'Không tìm thấy mục phù hợp.' : 'Chưa có mục trong cây kiến thức.'}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
