import { fileCard, fileHeading, libraryCard, libraryScroll } from '../../../../../components/materials/materialWorkspace'
import { useEffect, useRef, useState } from 'react'
import { Bookmark, CalendarDays, ChevronDown, ChevronRight, Folder, Layers, Search } from 'lucide-react'

const row = [
    'group flex min-h-[2.55rem] w-full cursor-pointer items-center justify-start gap-[.55rem] rounded-[.64rem] px-[.55rem] py-[.4rem]',
    'text-start text-[.83rem] font-[750] text-[#142d52] hover:bg-[#edf3fc] [&_svg]:flex-none [&_svg]:text-[#0856bd] [&>span:last-child]:wrap-anywhere',
    'aria-[current=true]:bg-[#dceafb] aria-[current=true]:text-[#1a5095]! aria-[current=true]:hover:bg-[#dceafb]',
].join(' ')
const summary = row + ' list-none [&::-webkit-details-marker]:hidden [&>svg:first-child]:transition-transform [details[open]>&>svg:first-child]:rotate-90'
const countBadge = 'ms-auto min-w-[1.7rem] rounded-[.55rem] bg-[#e9eef7] px-[.32rem] py-[.15rem] text-center wrap-anywhere text-[#314a70] group-aria-[current=true]:bg-[#c7ddfa] group-aria-[current=true]:text-[#174b83]'
const childrenGrid = 'grid gap-[.15rem] ps-[.9rem]'

type Props = {
    grade: number
    active: boolean
    folder: string
    files: { folders: string[] }[]
    weeks: number[]
    topics: string[]
    folderName: (id: string) => string
    onSelect: (id: string) => void
    library?: FileLibraryNavigation
    referenceOnly?: boolean
    hideReferenceFolder?: boolean
    showUnassigned?: boolean
}

export type FileLibraryNavigation = {
    editor?: React.ReactNode
    listWeeks?: boolean
    custom?: { id: string; name: string; depth: number }[]
    grades: { id: number; count?: number }[]
    onSelectGrade: (grade: number) => void
    referenceOnly: boolean
}

export function TeacherMaterialFolders({ grade, active, folder, files, weeks, topics, folderName, onSelect, library, referenceOnly, hideReferenceFolder, showUnassigned }: Props) {
    const [showFolders, setShowFolders] = useState(false)
    const weekList = useRef<HTMLDivElement>(null)
    const counts = new Map<string, number>()
    for (const file of files) {
        const ids = new Set(file.folders)
        if (![...ids].some(id => id.startsWith('week:'))) ids.add('unassigned')
        for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    }

    useEffect(() => {
        if (!active || !weekList.current) return
        const list = weekList.current
        const current = list.querySelector('[aria-current="true"]')
        if (!current?.getClientRects().length) return
        const item = current.getBoundingClientRect()
        const viewport = list.getBoundingClientRect()
        if (item.top < viewport.top || item.bottom > viewport.bottom) {
            list.scrollTop += item.top - viewport.top - (viewport.height - item.height) / 2
        }
    }, [active, folder, showFolders])

    function folderButton(id: string) {
        const Icon = id === 'reference' ? Bookmark : Folder
        return <button key={id} type="button" className={row}
            aria-current={folder === id ? true : undefined} onClick={() => onSelect(id)}>
            <Icon aria-hidden="true" /><span>{folderName(id)}</span>
            <span className={countBadge}>{id === 'all' ? files.length : counts.get(id) ?? 0}</span>
        </button>
    }

    const folders = <>
        <div>{folderButton('all')}</div>
        {library?.custom?.map(item => <div key={item.id} style={{ paddingLeft: Math.min(item.depth - 1, 4) * 12 }}>
            {folderButton(item.id)}
        </div>)}
        {library && !library.listWeeks ? <details onToggle={event => {
            if (event.currentTarget.open) event.currentTarget.querySelector('input')?.focus()
        }}>
            <summary className={summary}><ChevronRight aria-hidden="true" />
                <CalendarDays aria-hidden="true" /><span>Theo buổi học</span>
                {folder.startsWith('week:') && <span className={countBadge}>{folder.slice(5)}</span>}
            </summary>
            <label className="files-week-search mt-1 mr-[.15rem] mb-2 ml-[.9rem] flex items-center gap-[.45rem] rounded-[.6rem] border border-[#ccdaef] bg-white px-[.65rem] py-2 text-[#1754a0]
                focus-within:border-[#2465dc] focus-within:shadow-[0_0_0_3px_#2465dc1a] [@container_class-workspace_(max-width:56rem)]:mx-0
                [@container_class-workspace_(max-width:56rem)]:gap-[.3rem] [@container_class-workspace_(max-width:56rem)]:px-[.45rem]">
                <Search size={16} aria-hidden="true" />
                <input className="w-full min-w-0 border-0 bg-transparent text-[.88rem] text-[#142d52] outline-none" type="search" inputMode="numeric" aria-label="Số buổi học" placeholder="Nhập số buổi…"
                    value={folder.startsWith('week:') ? folder.slice(5) : ''}
                    onChange={event => {
                        const value = event.target.value.trim()
                        if (!value) onSelect('all')
                        else if (/^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 1000)
                            onSelect(`week:${Number(value)}`)
                    }} />
            </label>
        </details> : weeks.length > 0 && <details open>
            <summary className={summary}><ChevronRight aria-hidden="true" />
                <CalendarDays aria-hidden="true" /><span>Theo buổi học</span></summary>
            <div className={childrenGrid + ' max-h-56 overflow-y-auto overscroll-contain [scrollbar-width:thin]'} id="teacher-class-files-sessions" ref={weekList}>
                {weeks.map(week => folderButton(`week:${week}`))}
            </div>
        </details>}
        <details open={!library}>
            <summary className={summary}><ChevronRight aria-hidden="true" />
                <Layers aria-hidden="true" /><span>Theo chủ đề</span></summary>
            <div className={childrenGrid}>{topics.map(topic => folderButton(`topic:${topic}`))}</div>
        </details>
        {!hideReferenceFolder && <div>{folderButton('reference')}</div>}
        {(library || showUnassigned) && <div>{folderButton('unassigned')}</div>}
    </>

    return <aside className={library ? libraryCard(true) : fileCard} aria-label="Thư mục tài liệu">
        <header className={fileHeading + ' mb-[.48rem] border-b border-[var(--teacher-card-border)] pb-[.8rem]'}>
            <span className="class-row-icon"><Folder aria-hidden="true" /></span>
            <div><h2>{library ? 'Thư mục' : `Tài liệu Khối ${grade}`}</h2></div>{library?.editor}
        </header>
        <button className="class-button hidden! [@container_class-workspace_(max-width:39rem)]:flex!
            [@container_class-workspace_(max-width:39rem)]:w-full [@container_class-workspace_(max-width:39rem)]:justify-between!
            [@container_class-workspace_(max-width:39rem)]:aria-expanded:[&_svg]:rotate-180" type="button" aria-expanded={showFolders}
            aria-controls="class-file-folders" onClick={() => setShowFolders(value => !value)}>
            Chọn thư mục <ChevronDown aria-hidden="true" />
        </button>
        <nav id="class-file-folders" className={`${library ? libraryScroll : ''} grid gap-[.2rem] [@container_class-workspace_(max-width:56rem)]:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]
            [@container_class-workspace_(max-width:56rem)]:items-start [@container_class-workspace_(max-width:39rem)]:mt-[.35rem]
            ${showFolders ? '' : '[@container_class-workspace_(max-width:39rem)]:hidden'}`} aria-label="Thư mục tài liệu">
            {library ? <>
                <button type="button" className={row} aria-current={grade === 0 || undefined} onClick={() => library.onSelectGrade(0)}>
                    <Folder aria-hidden="true" /><span>Tất cả khối</span>
                </button>
                {library.grades.map(({ id, count }) => <div key={id}>
                    <button type="button" className={row}
                        aria-expanded={library.referenceOnly ? undefined : grade === id}
                        aria-current={library.referenceOnly && grade === id || undefined}
                        onClick={() => library.onSelectGrade(!library.referenceOnly && grade === id ? 0 : id)}>
                        {!library.referenceOnly && <ChevronRight className="w-[.85rem]! group-aria-expanded:rotate-90" aria-hidden="true" />}
                        <Folder aria-hidden="true" /><span>Khối {id}</span><span className={countBadge}>{count ?? '—'}</span>
                    </button>
                    {!library.referenceOnly && grade === id && <div className={childrenGrid + ' mt-[.12rem] mb-[.55rem] ms-[.6rem] border-s border-[var(--teacher-card-border)]'}>{folders}</div>}
                </div>)}
            </> : referenceOnly ? folderButton('all') : folders}
        </nav>
    </aside>
}
