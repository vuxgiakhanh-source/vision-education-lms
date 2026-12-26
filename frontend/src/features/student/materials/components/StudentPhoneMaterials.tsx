import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { kinds } from '../../../../components/materials/materialFormatting'
import { StudentPhoneChips, StudentPhoneMessage, StudentPhoneSection, phoneCard, phonePrimary, phoneScreen } from '../../../../components/layout/student/StudentPhoneParts'
import type { StudentMaterial } from '../services/studentMaterialService'
import { StudentNoticeSummary } from '../../../../components/layout/student/StudentPhoneNotices'
import { fileMatches } from '../../../../components/layout/student/studentNoticeTargets'
import { StudentPhoneFileRow } from './StudentPhoneFileRow'

type PhoneFile = { id: string; folders: string[]; material: StudentMaterial }
type Options = readonly (readonly [string, string])[]

function StudentSegments({ label, value, options, onChange }: { label: string; value: string; options: Options; onChange: (value: string) => void }) {
    return (
        <div className="flex rounded-[13px] bg-[#eaf0f8] p-1" role="group" aria-label={label}>
            {options.map(([id, name]) => (
                <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
                    className="min-h-10 min-w-0 flex-1 rounded-[10px] text-[14px] font-semibold text-[#48617f] aria-pressed:bg-white aria-pressed:text-[#174f93] aria-pressed:shadow-[0_1px_4px_#1c3d6826]">{name}</button>
            ))}
        </div>
    )
}

function StudentFilterGroup({ title, children }: { title: string; children: ReactNode }) {
    return <div className="mt-[18px]"><h3 className="mb-[9px] text-[14px] font-semibold">{title}</h3>{children}</div>
}

const lessonOf = (file: PhoneFile) => file.folders.find(id => id.startsWith('week:')) ?? 'unassigned'
// Thư mục chủ đề xếp từ chương xuống bài; tệp cũ chỉ có nhãn chủ đề.
const topicsOf = (file: PhoneFile) => file.folders.filter(id => !id.startsWith('week:') && id !== 'reference')

export function StudentPhoneMaterials({ files, visible, folder, folderName, query, kind, grade, grades, downloading, referenceOnly, empty, onFolder, onQuery, onKind, onGrade, onOpen, onDownload }: {
    /** Tệp của khối đang chọn, chưa lọc. */
    files: PhoneFile[]
    /** Tệp còn lại sau tìm kiếm và bộ lọc. */
    visible: PhoneFile[]
    folder: string
    folderName: (id: string) => string
    query: string
    kind: string
    grade: number
    grades: number[]
    downloading?: string
    referenceOnly: boolean
    empty: string
    onFolder: (id: string) => void
    onQuery: (value: string) => void
    onKind: (kind: string) => void
    onGrade: (grade: number) => void
    onOpen: (id: string) => void
    onDownload: (id: string) => void
}) {
    const sheet = useRef<HTMLDialogElement>(null)
    const [open, setOpen] = useState(false)
    const [byTopic, setByTopic] = useState(false)
    useEffect(() => {
        if (open) sheet.current?.showModal()
    }, [open])

    const weekOrder = (id: string) => id === 'unassigned' ? -1 : Number(id.slice(5))
    const lessons = [...new Set(files.map(lessonOf))].sort((first, second) => weekOrder(second) - weekOrder(first))
    const topics = [...new Set(files.flatMap(file => topicsOf(file).slice(0, 1)))].sort((first, second) => folderName(first).localeCompare(folderName(second), 'vi'))
    const choices = byTopic ? topics : lessons
    const groupOf = (file: PhoneFile) => referenceOnly ? 'reference' : byTopic ? topicsOf(file)[0] ?? 'no-topic' : lessonOf(file)
    const groups = (referenceOnly ? ['reference'] : byTopic ? [...topics, 'no-topic'] : lessons)
        .map(id => ({ id, files: visible.filter(file => groupOf(file) === id) })).filter(group => group.files.length)
    const usedKinds = Object.entries(kinds).filter(([id]) => id === kind || files.some(file => file.material.kind === id))
    const active = Number(folder !== 'all') + Number(kind !== '')

    return (
        <div className={phoneScreen}>
            <div className="flex gap-[9px]">
                <label className="flex h-12 min-w-0 flex-1 items-center gap-[9px] rounded-[14px] border border-[#d8e3f0] bg-white px-3.5 text-[#566d89] focus-within:border-[#2573d3]">
                    <Search size={19} className="flex-none" aria-hidden="true" />
                    <input type="search" aria-label="Tìm tài liệu" placeholder="Tìm tài liệu…" value={query} onChange={event => onQuery(event.target.value)}
                        className="w-full min-w-0 bg-transparent text-[16px] text-[#132a4c] outline-none! placeholder:text-[#566d89]" />
                </label>
                <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
                    className="flex h-12 min-w-[92px] flex-none items-center justify-center gap-2 rounded-[14px] bg-[#e3eefc] px-3 text-[15px] font-[650] text-[#185aa9] active:bg-[#d3e4fa]">
                    <SlidersHorizontal size={19} strokeWidth={1.9} aria-hidden="true" />Lọc
                    {active > 0 && <span className="grid size-5 place-items-center rounded-full bg-[#1f66bd] text-[12px] text-white" aria-label={`${active} bộ lọc đang bật`}>{active}</span>}
                </button>
            </div>

            <div className="mt-5">
                <StudentNoticeSummary matches={item =>
                    item.href?.includes('tab=reference') === referenceOnly && !files.some(file => fileMatches(item, file.material))
                } />
                {groups.map(group => (
                    <StudentPhoneSection key={group.id} title={group.id === 'no-topic' ? 'Chưa gắn chủ đề' : folderName(group.id)} note={`${group.files.length} tài liệu`}>
                        <ul className={phoneCard}>
                            {group.files.map(({ id, material }) => <StudentPhoneFileRow key={id} file={material} busy={downloading !== undefined} downloading={downloading === id}
                                label={[grade ? undefined : 'Khối ' + material.grade, kinds[material.kind]].filter(Boolean).join(' · ')}
                                onOpen={() => onOpen(id)} onDownload={() => onDownload(id)} />)}
                        </ul>
                    </StudentPhoneSection>
                ))}
                {!groups.length && <StudentPhoneMessage>{empty}</StudentPhoneMessage>}
            </div>

            {open && <dialog ref={sheet} aria-labelledby="phone-filter-title" onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
                className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-[26px] bg-white text-[#132a4c] backdrop:bg-[#0b1a3066]
                    motion-safe:transition-transform motion-safe:duration-250 starting:motion-safe:translate-y-full">
                <div className="px-[18px] pt-2.5 pb-[calc(20px+env(safe-area-inset-bottom))]">
                    <i className="mx-auto mb-1.5 block h-[5px] w-10 rounded-full bg-[#cdd9e7]" aria-hidden="true" />
                    <div className="flex items-center justify-between">
                        <h2 id="phone-filter-title" className="text-[20px] font-bold tracking-[-.03em]">Lọc tài liệu</h2>
                        <button type="button" className="-me-2 grid size-11 place-items-center rounded-full text-[#566d89]" aria-label="Đóng bộ lọc" onClick={() => sheet.current?.close()}><X size={20} aria-hidden="true" /></button>
                    </div>
                    {grades.length > 0 && <div className="mt-1"><h3 className="mb-[9px] text-[14px] font-semibold">Khối học</h3>
                        <StudentSegments label="Khối học" value={String(grade)} onChange={value => onGrade(Number(value))}
                            options={[...(referenceOnly ? [] : [['0', 'Tất cả'] as const]), ...grades.toSorted((first, second) => first - second).map(item => [String(item), String(item)] as const)]} />
                    </div>}
                    {!referenceOnly && <>
                        <StudentFilterGroup title="Xếp theo"><StudentSegments label="Xếp theo" value={byTopic ? 'topic' : 'lesson'} options={[['lesson', 'Buổi học'], ['topic', 'Chủ đề']]}
                            onChange={value => { setByTopic(value === 'topic'); onFolder('all') }} /></StudentFilterGroup>
                        {usedKinds.length > 0 && <StudentFilterGroup title="Loại tài liệu"><StudentPhoneChips label="Loại tài liệu" value={kind} options={[['', 'Tất cả'], ...usedKinds]} onChange={onKind} /></StudentFilterGroup>}
                        {choices.length > 0 && <StudentFilterGroup title={byTopic ? 'Chủ đề' : 'Buổi'}>
                            <StudentPhoneChips label={byTopic ? 'Chủ đề' : 'Buổi'} value={folder} options={[['all', 'Tất cả'], ...choices.map(id => [id, folderName(id)] as const)]} onChange={onFolder} />
                        </StudentFilterGroup>}
                    </>}
                    <button type="button" className={phonePrimary + ' mt-6'} onClick={() => sheet.current?.close()}>{visible.length ? `Xem ${visible.length} tài liệu` : 'Không có tài liệu phù hợp'}</button>
                </div>
            </dialog>}
        </div>
    )
}
