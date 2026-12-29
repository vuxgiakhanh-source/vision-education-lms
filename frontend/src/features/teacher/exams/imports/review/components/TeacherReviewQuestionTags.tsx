import { FolderTree, Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../../components/DialogHead'
import { summaryArrow } from '../../../../../../components/selectArrowClasses'
import { useTeacherFolders } from '../../../../materials/components/TeacherFolders'
import type { QuestionClassification, QuestionLevel } from '../services/reviewPaperService'

export const questionLevels: QuestionLevel[] = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']
const grades = ['10', '11', '12']
// Các câu trong một đề thường cùng khối: mở câu sau thì đứng sẵn ở khối vừa chọn.
let lastGrade = '12'
function rememberGrade(grade: string) { lastGrade = grade }

const choice = 'min-h-10 cursor-pointer rounded-[.6rem] border border-[#cbdaf0] bg-white px-3 text-left font-semibold text-[#17375e] hover:border-[#7d9cc6] aria-pressed:border-[#0a57d0] aria-pressed:bg-[#0a57d0] aria-pressed:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a57d0]'

/** Thêm bài hoặc dạng bài ngay trong hộp chọn, để cô không phải rời màn duyệt đề. */
function AddFolder({ label, start = false, folders, parent, kind, onAdded }: {
    label: string
    /** Hiện sẵn ô nhập khi chưa có mục nào để chọn. */
    start?: boolean
    folders: ReturnType<typeof useTeacherFolders>
    parent: string
    kind: 'folder' | 'type'
    onAdded?: (id: string) => void
}) {
    const [editing, setEditing] = useState(start)
    const [name, setName] = useState('')
    const [failed, setFailed] = useState(false)
    if (!editing) return <button type="button" onClick={() => setEditing(true)}
        className="flex min-h-10 w-fit cursor-pointer items-center gap-1.5 rounded-[.6rem] px-2 font-bold text-[#0a57d0] hover:bg-[#eef4fd] focus-visible:outline-2 focus-visible:outline-[#0a57d0]">
        <Plus size={16} aria-hidden="true" />{label}
    </button>
    async function submit() {
        const clean = name.trim()
        if (!clean || folders.busy) return
        setFailed(false)
        const id = await folders.add(parent, clean, kind)
        if (!id) {
            setFailed(true)
            return
        }
        setName('')
        setEditing(false)
        onAdded?.(id)
    }
    return <div className="grid w-full gap-1">
        <div className="flex gap-2">
            <input value={name} maxLength={80} aria-label={label} placeholder={`${label}…`} autoFocus={!start}
                className="min-h-10 min-w-0 flex-1 rounded-[.6rem] border border-[#cbdaf0] bg-white px-3 focus-visible:outline-2 focus-visible:outline-[#0a57d0]"
                onChange={event => setName(event.target.value)} onKeyDown={event => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void submit()
                }} />
            <button type="button" className={secondaryButton} disabled={!name.trim() || folders.busy} onClick={() => void submit()}>Thêm</button>
        </div>
        {failed && <p role="alert" className="text-sm text-[#a3201a]">{folders.error || 'Chưa thêm được. Cô bấm Thêm lại.'}</p>}
    </div>
}

/** Nhãn kiến thức, dạng bài, mức độ cạnh số câu. Nhãn thiếu có dấu ! đỏ; bấm nhãn nào cũng mở cây kiến thức để chọn. */
export function TeacherReviewQuestionTags({ value, onChange, folders, number, level, onLevel }: {
    value?: QuestionClassification
    onChange: (value?: QuestionClassification) => void
    folders: ReturnType<typeof useTeacherFolders>
    number: number
    level?: QuestionLevel
    /** Không truyền khi đề không lưu mức độ. */
    onLevel?: (level?: QuestionLevel) => void
}) {
    const id = useId()
    const [open, setOpen] = useState(false)
    const lesson = folders.options.find(node => node.id === value?.knowledge_id)
    const typesOf = (lessonId?: string) => folders.options.filter(node => node.kind === 'type' && node.parent === lessonId)
    const type = typesOf(lesson?.id).find(node => node.id === value?.type_id)
    const [grade, setGrade] = useState(lastGrade)
    const inGrade = folders.options.filter(node => node.grade === grade)
    const chapters = inGrade.filter(node => node.kind === 'folder' && node.depth === 1)
    function choose(knowledge_id: string, type_id: string | null = null) {
        rememberGrade(grade)
        onChange({ knowledge_id, type_id })
    }
    const labels = [
        { missing: 'Kiến thức', name: lesson?.name },
        // Bài chưa có dạng nào trong cây thì không đòi chọn dạng.
        ...(type || typesOf(lesson?.id).length ? [{ missing: 'Dạng bài', name: type?.name }] : []),
        ...(onLevel ? [{ missing: 'Mức độ', name: level }] : []),
    ]

    return <>
        {labels.map(({ missing, name }) => <button key={missing} type="button" title={name ?? `Chưa chọn ${missing.toLowerCase()}`} onClick={() => {
            setGrade(lesson?.grade ?? lastGrade)
            setOpen(true)
        }} className={`flex min-h-7 max-w-[15rem] cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[.77rem] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a57d0] ${name
            ? 'bg-[#e5eefc] text-[#174782]' : 'bg-[#fdeceb] text-[#a3201a]'}`}>
            {!name && <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-full bg-[#c62820] text-[.7rem] leading-none text-white">!</span>}
            <span className="truncate">{name ?? missing}</span>
        </button>)}
        {open && createPortal(<dialog ref={element => { if (element && !element.open) element.showModal() }} onClose={() => setOpen(false)} aria-labelledby={id} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
            className="m-auto w-[min(34rem,calc(100%-2rem))] rounded-2xl border border-[#d5e2f3] bg-white p-0 text-[#112b50] backdrop:bg-[#0a1c3c]/50">
            <div className="grid max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 p-5">
                <DialogHead icon={FolderTree} title={`Phân loại câu ${number}`} id={id} flush />
                <div className="grid min-h-0 content-start gap-4 overflow-y-auto p-0.5">
                    {onLevel && <div role="group" aria-label="Mức độ" className="grid gap-1.5">
                        <strong className="text-sm">Mức độ</strong>
                        <div className="grid grid-cols-4 gap-2 max-[480px]:grid-cols-2">
                            {questionLevels.map(item => <button key={item} type="button" aria-pressed={level === item} className={`${choice} px-1! text-center!`}
                                onClick={() => onLevel(level === item ? undefined : item)}>{item}</button>)}
                        </div>
                    </div>}
                    <div className="grid gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <strong className="text-sm">Kiến thức và dạng bài</strong>
                            <div role="group" aria-label="Khối" className="flex gap-1.5">
                                {grades.map(item => <button key={item} type="button" aria-pressed={grade === item} className={choice} onClick={() => setGrade(item)}>Khối {item}</button>)}
                            </div>
                        </div>
                        {!folders.ready && <p role="status">Đang tải cây kiến thức…</p>}
                        {folders.ready && !chapters.length && <p className="rounded-[.6rem] bg-[#f3f7fd] p-3">
                            Khối {grade} chưa có chương nào.
                        </p>}
                        {chapters.map(chapter => {
                            const lessons = inGrade.filter(node => node.kind === 'folder' && node.parent === chapter.id)
                            return <details key={`${grade}-${chapter.id}`} open={chapter.id === lesson?.parent || chapters.length === 1}
                                className="rounded-[.7rem] border border-[#d5e2f3]">
                                <summary className={`${summaryArrow} w-full! px-3 py-2.5 font-bold`}>{chapter.name}<span className="ml-auto text-sm font-semibold text-[#48628a]">{lessons.length ? `${lessons.length} bài` : 'Chưa có bài'}</span></summary>
                                <div className="grid gap-1.5 px-3 pb-3">
                                    {lessons.map(item => <div key={item.id} className="grid gap-1.5">
                                        <button type="button" aria-pressed={lesson?.id === item.id} className={choice} onClick={() =>
                                            lesson?.id === item.id ? onChange(undefined) : choose(item.id)}>{item.name}</button>
                                        {lesson?.id === item.id && <div role="group" aria-label={`Dạng bài của ${item.name}`}
                                            className="ml-4 flex flex-wrap gap-1.5 border-l-2 border-[#cbdaf0] pl-3">
                                            {typesOf(item.id).map(entry => <button key={entry.id} type="button" aria-pressed={type?.id === entry.id} className={choice}
                                                onClick={() => choose(item.id, type?.id === entry.id ? null : entry.id)}>{entry.name}</button>)}
                                            <AddFolder key={item.id} label="Thêm dạng bài" folders={folders} parent={item.id} kind="type"
                                                onAdded={added => choose(item.id, added)} />
                                        </div>}
                                    </div>)}
                                    <AddFolder label="Thêm bài" start={!lessons.length} folders={folders} parent={chapter.id} kind="folder"
                                        onAdded={added => choose(added)} />
                                </div>
                            </details>
                        })}
                        {folders.ready && <AddFolder key={grade} label="Thêm chương" folders={folders} parent={grade} kind="folder" />}
                    </div>
                </div>
                <button type="button" className={`${primaryButton} justify-self-end`} onClick={() => setOpen(false)}>Xong</button>
            </div>
        </dialog>, document.body)}
    </>
}
