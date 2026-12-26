import Link from 'next/link'
import studentPhoneTabClasses from '../layout/student/studentPhoneTabClasses'
import { Bookmark, BookOpen, ClipboardList, Layers } from 'lucide-react'

const commonTabs = [
    ['documents', 'Tài liệu giảng dạy', BookOpen],
    ['reference', 'Tài liệu tham khảo', Bookmark],
] as const

const teacherTabs = [
    ...commonTabs,
    ['papers', 'Kho đề thi', ClipboardList],
    ['questions', 'Ngân hàng câu hỏi', Layers],
] as const

export type StudentMaterialTab = (typeof commonTabs)[number][0]
export type TeacherMaterialTab = (typeof teacherTabs)[number][0]

type Props = { role: 'student'; tab: StudentMaterialTab } | { role: 'teacher'; tab: TeacherMaterialTab }

const link = [
    'flex items-center justify-center -mb-px border-b-transparent font-semibold hover:bg-[#eaf2ff]',
    'aria-[current=page]:bg-[linear-gradient(110deg,#fff,#f7faff)] aria-[current=page]:text-[#074edb]',
    'aria-[current=page]:border-[#074edb] aria-[current=page]:font-[750]',
].join(' ')

const studentLink = [
    'gap-[.7rem] rounded-t-[.8rem] border-b-[3px] px-[clamp(1rem,2.3vw,2.6rem)] py-[.9rem] text-[1rem]',
    '[@media(max-width:680px)]:flex-1 [@media(max-width:680px)]:flex-col [@media(max-width:680px)]:text-center',
    '[@media(max-width:680px)]:gap-[.35rem] [@media(max-width:680px)]:px-1 [@media(max-width:680px)]:py-[.6rem] [@media(max-width:680px)]:text-[.8rem]',
].join(' ')

const teacherLink = [
    'min-h-[42px] gap-2 rounded-t-[10px] border-b-2 px-[clamp(12px,1.5vw,24px)] py-[10px] text-[calc(14*var(--unit))] leading-[1.3]',
    '[&_svg]:flex-none [&_svg]:size-[calc(18*var(--unit))]',
    '[@media(max-width:840px)]:flex-1 [@media(max-width:840px)]:flex-col [@media(max-width:840px)]:text-center',
    '[@media(max-width:840px)]:gap-1 [@media(max-width:840px)]:px-[2px] [@media(max-width:840px)]:py-[7px] [@media(max-width:840px)]:text-[12px]',
].join(' ')

export function MaterialTabs({ role, tab }: Props) {
    const teacher = role === 'teacher'
    const tabs = teacher ? teacherTabs : commonTabs
    const sizing = teacher ? 'gap-1 [--unit:clamp(.88px,100vw/1672,1px)]' : 'gap-[.45rem] [@media(max-width:680px)]:gap-0 ' + studentPhoneTabClasses
    return (
        <nav className={'flex min-w-0 border-b border-[#d6e3f9] ' + sizing} aria-label="Kho tài liệu">
            {tabs.map(([key, label, Icon]) => (
                <Link key={key} className={link + ' ' + (teacher ? teacherLink : studentLink)}
                    href={'/' + role + '-materials' + (key === 'documents' ? '' : '?tab=' + key)}
                    aria-current={tab === key ? 'page' : undefined} scroll={false}>
                    <Icon size={21} aria-hidden="true" />
                    {!teacher && key === 'reference' ? <><span className="max-sm:hidden">{label}</span><span className="sm:hidden">Tham khảo</span></> : label}
                </Link>
            ))}
        </nav>
    )
}
