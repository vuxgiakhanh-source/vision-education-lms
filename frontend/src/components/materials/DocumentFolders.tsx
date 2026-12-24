import { useId, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronFirst, ChevronLast, ChevronRight, FileText, Folder, GraduationCap, Layers, Search } from 'lucide-react'
import { searchText } from '../../lib/text'

export const documentWorkspace = [
    'grid grid-cols-[clamp(17rem,24%,20rem)_minmax(0,1fr)] items-start gap-[.85rem]',
    'data-[collapsed=true]:grid-cols-[3.5rem_minmax(0,1fr)] [&>section]:min-w-0 [&>section]:self-stretch',
    '[@container_class-workspace_(max-width:56rem)]:grid-cols-1!',
].join(' ')

const heading = 'mb-[.85rem] flex items-center gap-[.55rem] text-[.97rem] font-[750] [&_svg]:text-[#607293]'
const options = 'flex rounded-[.7rem] border border-[#dbe3f1] bg-white'
const option = [
    'flex min-h-[2.4rem] flex-1 items-center justify-center gap-[.42rem] px-[.1rem] py-[.3rem] text-[.86rem] font-bold',
    'rounded-[.62rem] aria-[pressed=false]:rounded-none first:aria-[pressed=false]:rounded-l-[.62rem] last:aria-[pressed=false]:rounded-r-[.62rem]',
    'text-[#213352] aria-[pressed=false]:hover:bg-[#f0f5ff] [@container_class-workspace_(max-width:56rem)]:min-h-[2.75rem]',
].join(' ')
const mode = option + ' aria-pressed:bg-[#e1ebff] aria-pressed:text-[#1349ad] aria-pressed:shadow-[0_0_0_1px_#a7c5ff] [&_svg]:text-[#607293] aria-pressed:[&_svg]:text-[#2165ed]'
const empty = 'p-3 text-[.86rem] text-[#536b8d]'

type Grades = {
    grade: number
    grades: number[]
    onGrade?: (grade: number) => void
}

function GradeFilter({ grade, grades, onGrade, reference }: Grades & { reference?: boolean }) {
    if (!onGrade) return <div className="mb-4 flex items-center gap-[.55rem] border-b border-[#e0e7f3] pb-4 text-[.95rem] font-bold text-[#365375]"><GraduationCap aria-hidden />Khối {grade}</div>
    if (!grades.length) return null
    const choices = reference ? grades : [0, ...grades.toSorted((a, b) => a - b)]
    return <div className={reference ? undefined : 'mb-[1.2rem] border-b border-[#e0e7f3] pb-[1.3rem]'}>
        <h3 className={heading}><GraduationCap aria-hidden />Khối học</h3>
        <div className={options} role="group" aria-label="Khối học">
            {choices.map(id => <button key={id} type="button" aria-pressed={grade === id}
                className={`${option} aria-pressed:bg-[#3563da] aria-pressed:text-white [button[aria-pressed=false]+&[aria-pressed=false]]:shadow-[inset_1px_0_#e1e7f1] ${reference ? '' : 'first:flex-[1.3]'}`}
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
        return <button key={id} type="button" className="group flex min-h-[2.7rem] w-full items-center gap-[.8rem] rounded-[.7rem] px-3 py-[.55rem]
            text-left text-[.92rem] font-[650] wrap-anywhere hover:bg-[#f0f5ff] aria-[current=true]:bg-[#e5eeff] aria-[current=true]:text-[#103f9c]
            aria-[current=true]:font-[750] aria-[current=true]:hover:bg-[#e5eeff] [@container_class-workspace_(max-width:56rem)]:min-h-[2.75rem]"
            aria-expanded={expandable ? expanded.has(id) : undefined}
            aria-current={folder === id || undefined} onClick={() => selectFolder(id)}>
            <Icon aria-hidden className="text-[#607293] group-aria-[current=true]:text-[#2165ed]" /><span>{folderName(id)}</span>
            {count !== undefined && <span className="ml-auto min-w-[1.85rem] rounded-[2rem] bg-[#eef1f7] px-2 py-[.08rem] text-center text-[.82rem]
                text-[#4b5e7d] group-aria-[current=true]:bg-[#cfdeff] group-aria-[current=true]:text-inherit">{count}</span>}
        </button>
    }

    function switchMode(next: boolean) {
        if (byTopic === next) return
        setByTopic(next)
        selectFolder('all')
    }

    const Toggle = collapsed ? ChevronLast : ChevronFirst
    return <aside className={`rounded-[1.25rem] border border-[#dfe8f7] bg-[#f9fbff] leading-[1.5] text-[#101e3d] [&_button]:cursor-pointer
        shadow-[var(--dashboard-card-shadow,0_5px_18px_#173e7810)] ${collapsed
            ? 'p-[.4rem] [@container_class-workspace_(max-width:56rem)]:px-4 [@container_class-workspace_(max-width:56rem)]:py-[.7rem]'
            : 'px-4 pt-[1.2rem] pb-6 [@container_class-workspace_(max-width:56rem)]:py-4'}`} aria-label="Thư mục tài liệu">
        <header className={`flex items-center gap-1 ${collapsed
            ? 'justify-center [@container_class-workspace_(max-width:56rem)]:justify-between'
            : 'mb-[1.55rem] justify-between [@container_class-workspace_(max-width:56rem)]:mb-4'}`}>
            <h2 className={`mr-auto items-center gap-[.8rem] text-[1.23rem] leading-[1.3] font-extrabold tracking-[-.04em] ${collapsed ? 'hidden! [@container_class-workspace_(max-width:56rem)]:flex!' : 'flex'}`}>
                <span className="grid size-[2.45rem] place-items-center rounded-xl bg-[#e4edff] text-[#175fe2]"><Folder aria-hidden /></span>Thư mục
            </h2>
            {!collapsed && byTopic && editor}
            <button type="button" className="grid! size-[2.45rem] flex-none place-items-center rounded-xl text-[#586b8c] hover:bg-[#eef4ff]" onClick={onToggle} aria-expanded={!collapsed}
                aria-controls={panelId} aria-label={collapsed ? 'Mở thư mục' : 'Thu gọn thư mục'}>
                <Toggle aria-hidden className="size-[1.15rem]! [@container_class-workspace_(max-width:56rem)]:transform-[rotate(90deg)]" />
            </button>
        </header>
        <nav id={panelId} hidden={collapsed} aria-label="Lọc tài liệu">
            <GradeFilter reference={referenceOnly} grade={grade} grades={grades} onGrade={onGrade} />
            {!referenceOnly && <>
                <h3 className={heading}><Layers aria-hidden />Phân loại tài liệu</h3>
                <div className={options + ' mb-[1.15rem]'} role="group" aria-label="Phân loại tài liệu">
                    <button type="button" className={mode} aria-pressed={!byTopic} onClick={() => switchMode(false)}>
                        <CalendarDays aria-hidden />Buổi học
                    </button>
                    <button type="button" className={mode} aria-pressed={byTopic} onClick={() => switchMode(true)}>
                        <Layers aria-hidden />Chủ đề
                    </button>
                </div>
                <label className="-mt-[.35rem] mb-[.85rem] flex min-h-[2.6rem] items-center gap-[.55rem] rounded-[.7rem] border border-[#dbe3f1] bg-white
                    px-3 py-[.45rem] text-[.9rem] text-[#607293] focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#3563da]
                    [&_input]:w-full [&_input]:min-w-0 [&_input]:text-[#101e3d] [&_input]:placeholder:text-[#607293] [&_input]:focus:outline-none!">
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
                    {!!branches.length && !!tags.length && <p className="mt-2 border-t border-[#e0e7f3] px-3 pt-3 pb-1 text-[.82rem] font-[650] text-[#536b8d]">Chủ đề từ tệp</p>}
                    {tags.map(row)}
                </> : matchingWeeks.map(week => row('week:' + week))}
                {weekQuery && !matchingWeeks.length && <p className={empty} role="status">Không tìm thấy buổi {weekQuery}.</p>}
                {byTopic && !matchingTopics.length && <p className={empty} role="status">
                    {topicTerm ? 'Không tìm thấy chủ đề phù hợp.' : 'Chưa có chủ đề.'}
                </p>}
                {!byTopic && !weekQuery && <div className="mt-[.6rem] border-t border-[#e0e7f3] pt-[.55rem]">{row('unassigned')}</div>}
            </>}
        </nav>
    </aside>
}
