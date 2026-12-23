import { useId, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronFirst, ChevronLast, ChevronRight, FileText, Folder, GraduationCap, Layers, Search } from 'lucide-react'
import { searchText } from '../../lib/text'
import styles from './DocumentFolders.module.css'

type Grades = {
    grade: number
    grades: number[]
    onGrade?: (grade: number) => void
}

function GradeFilter({ grade, grades, onGrade, reference }: Grades & { reference?: boolean }) {
    if (!onGrade) return <div className={styles.fixedGrade}><GraduationCap aria-hidden />Khối {grade}</div>
    if (!grades.length) return null
    const choices = reference ? grades : [0, ...grades.toSorted((a, b) => a - b)]
    return <div className={reference ? undefined : styles.grades}>
        <h3><GraduationCap aria-hidden />Khối học</h3>
        <div className={styles.options} role="group" aria-label="Khối học">
            {choices.map(id => <button key={id} type="button" aria-pressed={grade === id}
                onClick={() => onGrade(id)}>{id || 'Tất cả'}</button>)}
        </div>
    </div>
}

type Props = Grades & {
    referenceOnly?: boolean
    editor?: React.ReactNode
    custom?: { id: string; name: string; depth: number }[]
    folder: string
    files: { folders: string[] }[]
    folderName: (id: string) => string
    onSelect: (id: string) => void
    collapsed: boolean
    onToggle: () => void
}

export function DocumentFolders({ referenceOnly, editor, custom, grade, grades, onGrade, folder, files,
    folderName, onSelect, collapsed, onToggle }: Props) {
    const panelId = useId()
    const [byTopic, setByTopic] = useState(false)
    const [weekQuery, setWeekQuery] = useState('')
    const [topicQuery, setTopicQuery] = useState('')
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
    const counts = new Map<string, number>()
    for (const file of files) {
        for (const id of file.folders) counts.set(id, (counts.get(id) ?? 0) + 1)
        if (!file.folders.some(id => id.startsWith('week:')))
            counts.set('unassigned', (counts.get('unassigned') ?? 0) + 1)
    }

    const ids = [...counts.keys()]
    const weeks = ids.filter(id => id.startsWith('week:')).map(id => Number(id.slice(5))).sort((a, b) => a - b)
    // Keep topic labels on older files accessible until they are placed in the shared tree.
    const tagged = new Set(files.filter(file => !file.folders.some(id => id.startsWith('f-')))
        .flatMap(file => file.folders.filter(id => id.startsWith('topic:'))))
    const topics = [...tagged].sort((a, b) => a.localeCompare(b, 'vi'))
    const topicTerm = searchText(topicQuery)
    const topicIds = [...(custom ?? []).map(item => item.id), ...topics]
    const matchingTopics = topicIds.filter(id => searchText(folderName(id)).includes(topicTerm))
    const visibleBranches = new Set(matchingTopics)
    // The tree is in preorder. Search through folded chapters without changing their saved state.
    const ancestors: string[] = []
    const paths = new Map<string, string[]>()
    const parents = new Set<string>()
    for (const item of custom ?? []) {
        ancestors.length = item.depth - 1
        paths.set(item.id, [...ancestors])
        if (ancestors.length) parents.add(ancestors[ancestors.length - 1])
        if (topicTerm && visibleBranches.has(item.id)) {
            for (const id of ancestors) visibleBranches.add(id)
        }
        ancestors.push(item.id)
    }
    const branches = custom?.filter(item => topicTerm
        ? visibleBranches.has(item.id)
        : paths.get(item.id)?.every(parent => expanded.has(parent))) ?? []
    const tags = topics.filter(id => visibleBranches.has(id))
    const matchingWeeks = weeks.filter(week => String(week).startsWith(weekQuery))

    function searchWeek(value: string) {
        if (!/^\d*$/.test(value)) return
        const query = value.replace(/^0+(?=\d)/, '')
        setWeekQuery(query)
        onSelect(weeks.includes(Number(query)) ? 'week:' + query : 'all')
    }

    function selectFolder(id: string) {
        if (parents.has(id) || (topicTerm && paths.has(id))) {
            setExpanded(previous => {
                const next = new Set(previous)
                for (const parent of paths.get(id) ?? []) next.add(parent)
                if (parents.has(id)) {
                    if (!topicTerm && previous.has(id)) next.delete(id)
                    else next.add(id)
                }
                return next
            })
        }
        setWeekQuery('')
        setTopicQuery('')
        onSelect(id)
    }

    function row(id: string) {
        const expandable = parents.has(id) && !topicTerm
        const Icon = expandable ? (expanded.has(id) ? ChevronDown : ChevronRight) : id === 'all' ? FileText : Folder
        const count = id === 'all' ? files.length : counts.get(id) ?? (id === 'unassigned' ? undefined : 0)
        return <button key={id} type="button" className={styles.folderRow}
            aria-expanded={expandable ? expanded.has(id) : undefined}
            aria-current={folder === id || undefined} onClick={() => selectFolder(id)}>
            <Icon aria-hidden /><span>{folderName(id)}</span>
            {count !== undefined && <span className={styles.count}>{count}</span>}
        </button>
    }

    function switchMode(next: boolean) {
        if (byTopic === next) return
        setByTopic(next)
        selectFolder('all')
    }

    const Toggle = collapsed ? ChevronLast : ChevronFirst
    return <aside className={styles.panel} aria-label="Thư mục tài liệu">
        <header className={styles.panelHead}>
            <h2><span><Folder aria-hidden /></span>Thư mục</h2>
            {!collapsed && byTopic && editor}
            <button type="button" className={styles.toggle} onClick={onToggle} aria-expanded={!collapsed}
                aria-controls={panelId} aria-label={collapsed ? 'Mở thư mục' : 'Thu gọn thư mục'}>
                <Toggle aria-hidden />
            </button>
        </header>
        <nav id={panelId} hidden={collapsed} aria-label="Lọc tài liệu">
            <GradeFilter reference={referenceOnly} grade={grade} grades={grades} onGrade={onGrade} />
            {!referenceOnly && <>
                <h3><Layers aria-hidden />Phân loại tài liệu</h3>
                <div className={styles.options + ' ' + styles.modes} role="group" aria-label="Phân loại tài liệu">
                    <button type="button" aria-pressed={!byTopic} onClick={() => switchMode(false)}>
                        <CalendarDays aria-hidden />Buổi học
                    </button>
                    <button type="button" aria-pressed={byTopic} onClick={() => switchMode(true)}>
                        <Layers aria-hidden />Chủ đề
                    </button>
                </div>
                <label className={styles.folderSearch}>
                    <Search aria-hidden />
                    {byTopic ? <input type="search" aria-label="Tìm chủ đề" placeholder="Tìm chủ đề…"
                        value={topicQuery} onChange={event => {
                            const value = event.target.value
                            setTopicQuery(value)
                            const exact = topicIds.filter(id => searchText(folderName(id)) === searchText(value))
                            onSelect(exact.length === 1 ? exact[0] : 'all')
                        }}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing && topicTerm && matchingTopics.length === 1)
                                selectFolder(matchingTopics[0])
                        }} /> : <input type="search" inputMode="numeric" aria-label="Tìm theo số buổi"
                        placeholder="Nhập số buổi…" value={weekQuery}
                        onChange={event => searchWeek(event.target.value.trim())}
                        onKeyDown={event => {
                            if (event.key !== 'Enter' || !weekQuery) return
                            const week = matchingWeeks.find(item => String(item) === weekQuery)
                                ?? (matchingWeeks.length === 1 ? matchingWeeks[0] : undefined)
                            if (week !== undefined) searchWeek(String(week))
                        }} />}
                </label>
                {row('all')}
                {byTopic ? <>
                    {branches.map(item => <div key={item.id} style={{ paddingLeft: Math.min(item.depth - 1, 4) * 16 }}>
                        {row(item.id)}
                    </div>)}
                    {!!branches.length && !!tags.length && <p className={styles.tagHeading}>Chủ đề từ tệp</p>}
                    {tags.map(row)}
                </> : matchingWeeks.map(week => row('week:' + week))}
                {weekQuery && !matchingWeeks.length && <p className={styles.empty} role="status">Không tìm thấy buổi {weekQuery}.</p>}
                {byTopic && !matchingTopics.length && <p className={styles.empty} role="status">
                    {topicTerm ? 'Không tìm thấy chủ đề phù hợp.' : 'Chưa có chủ đề.'}
                </p>}
                {!byTopic && !weekQuery && <div className={styles.unassigned}>{row('unassigned')}</div>}
            </>}
        </nav>
    </aside>
}
