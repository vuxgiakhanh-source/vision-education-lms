import { useEffect, useRef, useState } from 'react'
import { Bookmark, CalendarDays, ChevronDown, ChevronRight, Folder, Layers, Search } from 'lucide-react'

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

export function MaterialFolders({ grade, active, folder, files, weeks, topics, folderName, onSelect, library, referenceOnly, hideReferenceFolder, showUnassigned }: Props) {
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
        return <button key={id} type="button" className="files-folder-row"
            aria-current={folder === id ? true : undefined} onClick={() => onSelect(id)}>
            <Icon aria-hidden="true" /><span>{folderName(id)}</span>
            <span className="files-folder-count">{id === 'all' ? files.length : counts.get(id) ?? 0}</span>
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
            <summary className="files-folder-row"><ChevronRight aria-hidden="true" />
                <CalendarDays aria-hidden="true" /><span>Theo buổi học</span>
                {folder.startsWith('week:') && <span className="files-folder-count">{folder.slice(5)}</span>}
            </summary>
            <label className="files-week-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" inputMode="numeric" aria-label="Số buổi học" placeholder="Nhập số buổi…"
                    value={folder.startsWith('week:') ? folder.slice(5) : ''}
                    onChange={event => {
                        const value = event.target.value.trim()
                        if (!value) onSelect('all')
                        else if (/^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 1000)
                            onSelect(`week:${Number(value)}`)
                    }} />
            </label>
        </details> : weeks.length > 0 && <details open>
            <summary className="files-folder-row"><ChevronRight aria-hidden="true" />
                <CalendarDays aria-hidden="true" /><span>Theo buổi học</span></summary>
            <div className="files-folder-children" id="teacher-class-files-sessions" ref={weekList}>
                {weeks.map(week => folderButton(`week:${week}`))}
            </div>
        </details>}
        <details open={!library}>
            <summary className="files-folder-row"><ChevronRight aria-hidden="true" />
                <Layers aria-hidden="true" /><span>Theo chủ đề</span></summary>
            <div className="files-folder-children">{topics.map(topic => folderButton(`topic:${topic}`))}</div>
        </details>
        {!hideReferenceFolder && <div>{folderButton('reference')}</div>}
        {(library || showUnassigned) && <div>{folderButton('unassigned')}</div>}
    </>

    return <aside className="class-card files-card" aria-label="Thư mục tài liệu">
        <header className="files-heading files-tree-heading">
            <span className="class-row-icon"><Folder aria-hidden="true" /></span>
            <div><h2>{library ? 'Thư mục' : `Tài liệu Khối ${grade}`}</h2></div>{library?.editor}
        </header>
        <button className="class-button files-mobile-folders" type="button" aria-expanded={showFolders}
            aria-controls="class-file-folders" onClick={() => setShowFolders(value => !value)}>
            Chọn thư mục <ChevronDown aria-hidden="true" />
        </button>
        <nav id="class-file-folders" className="files-folders" aria-label="Thư mục tài liệu">
            {library ? <>
                <button type="button" className="files-folder-row" aria-current={grade === 0 || undefined} onClick={() => library.onSelectGrade(0)}>
                    <Folder aria-hidden="true" /><span>Tất cả khối</span>
                </button>
                {library.grades.map(({ id, count }) => <div key={id}>
                    <button type="button" className="files-folder-row"
                        aria-expanded={library.referenceOnly ? undefined : grade === id}
                        aria-current={library.referenceOnly && grade === id || undefined}
                        onClick={() => library.onSelectGrade(!library.referenceOnly && grade === id ? 0 : id)}>
                        {!library.referenceOnly && <ChevronRight className="files-grade-chevron" aria-hidden="true" />}
                        <Folder aria-hidden="true" /><span>Khối {id}</span><span className="files-folder-count">{count ?? '—'}</span>
                    </button>
                    {!library.referenceOnly && grade === id && <div className="files-folder-children files-grade-branch">{folders}</div>}
                </div>)}
            </> : referenceOnly ? folderButton('all') : folders}
        </nav>
    </aside>
}
