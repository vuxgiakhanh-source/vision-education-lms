import { useEffect, useRef, useState } from 'react'
import { Bookmark, CalendarDays, ChevronDown, ChevronRight, Folder, Layers } from 'lucide-react'
import type { GradeFilePreview } from '../../../materials/types/gradeFilePreview'

type Props = {
    grade: number
    active: boolean
    folder: string
    files: GradeFilePreview[]
    weeks: number[]
    topics: string[]
    folderName: (id: string) => string
    onSelect: (id: string) => void
}

export function TeacherFileFolders({ grade, active, folder, files, weeks, topics, folderName, onSelect }: Props) {
    const [showFolders, setShowFolders] = useState(false)
    const weekList = useRef<HTMLDivElement>(null)
    const counts = new Map<string, number>()
    for (const file of files) {
        for (const id of new Set(file.folders)) counts.set(id, (counts.get(id) ?? 0) + 1)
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

    return <aside className="class-card files-card" aria-label="Thư mục tài liệu khối">
        <header className="files-heading files-tree-heading">
            <span className="class-row-icon"><Folder aria-hidden="true" /></span>
            <div><h2>Tài liệu Khối {grade}</h2></div>
        </header>
        <button className="class-button files-mobile-folders" type="button" aria-expanded={showFolders}
            aria-controls="class-file-folders" onClick={() => setShowFolders(value => !value)}>
            Chọn thư mục <ChevronDown aria-hidden="true" />
        </button>
        <nav id="class-file-folders" className="files-folders" aria-label="Thư mục tài liệu khối">
            <div>{folderButton('all')}</div>
            {weeks.length > 0 && <details open>
                <summary className="files-folder-row"><ChevronRight aria-hidden="true" />
                    <CalendarDays aria-hidden="true" /><span>Theo buổi học</span></summary>
                <div className="files-folder-children" id="teacher-class-files-sessions" ref={weekList}>
                    {weeks.map(week => folderButton(`week:${week}`))}
                </div>
            </details>}
            <details open>
                <summary className="files-folder-row"><ChevronRight aria-hidden="true" />
                    <Layers aria-hidden="true" /><span>Theo chủ đề</span></summary>
                <div className="files-folder-children">{topics.map(topic => folderButton(`topic:${topic}`))}</div>
            </details>
            <div>{folderButton('reference')}</div>
        </nav>
    </aside>
}
