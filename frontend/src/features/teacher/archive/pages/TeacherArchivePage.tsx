'use client'
import type { WorkbookSheet } from '../../../../lib/workbook'

import { RetryButton } from '../../../../components/RetryButton'
import { useCallback, useEffect, useState } from 'react'
import { Archive, Filter as FilterIcon, CalendarDays, ChevronRight, CircleCheck, GraduationCap, Layers, Phone, Users } from 'lucide-react'
import { TeacherListBanner, TeacherListSearch } from '../../../../components/TeacherListControls'
import { rosterIdentities } from '../../../../components/TeacherRosterIdentity'
import { TeacherStudentStatus } from '../../students/components/TeacherStudentStatus'
import { searchText } from '../../../../lib/text'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { dateText, getArchive, masked, matches, years, statuses, type Former, type Course, type Pupil } from '../services/archiveService'
import { ExportButton, Filter, Metric, Pager } from '../components/ArchiveControls'
import { ArchiveActions } from '../components/ArchiveActions'
import { teacherReferenceMain } from '../../../../components/layout/teacher/teacherShellClasses'


const cls = {
    page: `min-w-0 text-[.88rem] leading-[1.5] text-[#101f45] [--blue:#154d9f] [--line:#d9e3f3]
        [&.teacher-reference-main]:grid [&.teacher-reference-main]:grid-cols-[minmax(0,1fr)] [&.teacher-reference-main]:gap-[1.1rem] [&.teacher-reference-main]:pt-[4px]
        max-[820.98px]:[&.teacher-reference-main]:pt-[12px]
        [&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-default [&_button:disabled]:opacity-50
        [&_:is(button,select):focus-visible]:outline-[3px] [&_:is(button,select):focus-visible]:outline-offset-2 [&_:is(button,select):focus-visible]:outline-[#80acf1]`,
    card: `rounded-[1.35rem] border border-[#e4ebfa] bg-[#ffffffbf] px-[1.25rem] py-[1rem] shadow-[0_5px_16px_#243e830a]
        max-[820.98px]:rounded-[1rem] max-[820.98px]:p-[.75rem]`,
    tools: `mb-[1rem] flex flex-wrap items-center gap-[.65rem]
        max-[1290.98px]:grid max-[1290.98px]:grid-cols-[1fr_1fr_auto] max-[1290.98px]:gap-[12px]
        max-[1290.98px]:[&:has(label+label+label+label)]:grid-cols-[repeat(3,minmax(0,1fr))_auto]
        max-[1290.98px]:[&:not(:has(label+label))]:flex
        max-[820.98px]:mb-[.85rem]
        max-[780.98px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-[780.98px]:gap-[8px]
        max-[780.98px]:[&:has(label+label+label+label)]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]
        max-[780.98px]:[&:has(label+label+label+label)>div]:col-auto`,
    search: `flex min-h-[2.45rem] [.admin_&]:text-[13px] flex-[1_1_240px] items-center gap-[12px] rounded-[.65rem] border border-[#ccd9ed] bg-white pr-[10px] pl-[16px] text-[#415571]
        focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-[#80acf1]
        [&_input]:h-[2.3rem] [&_input]:w-full [&_input]:min-w-0 [&_input]:flex-1 [&_input]:[border:0] [&_input]:bg-transparent [&_input]:p-0
        [&_input]:text-[#132848] [&_input]:shadow-none [&_input]:outline-none [&_input]:placeholder:text-[#596a85] [&_svg]:shrink-0
        max-[1290.98px]:col-span-full max-[780.98px]:gap-[7px] max-[780.98px]:px-[10px] max-[780.98px]:text-[.84rem]`,
    scope: 'mx-0 mt-[-4px] mb-[16px] flex flex-wrap items-center gap-[12px] text-[#435b7e]',
    link: 'p-[6px] font-bold text-(--blue)',
    empty: 'rounded-[1.35rem] border border-[#e4ebfa] bg-[#ffffffbf] px-[15px] py-[44px] text-center text-[#4d617e] shadow-[0_5px_16px_#243e830a]',
    identity: `flex items-center gap-[16px] px-[12px] pt-[10px] pb-[22px] [&_h2]:text-[1.3rem] [&_h2]:font-extrabold [&_h2]:[overflow-wrap:anywhere]
        [&_p]:mt-[3px] [&_p]:flex [&_p]:items-center [&_p]:gap-[7px] [&_p]:text-[#475b79]
        max-[820.98px]:border-b max-[820.98px]:border-(--line) max-[820.98px]:px-0 max-[820.98px]:pt-[6px] max-[820.98px]:pb-[16px]`,
    icon: 'flex size-[2rem] shrink-0 items-center justify-center rounded-[50%] bg-[#e6efff] font-[650] text-[#094cd0]',
    bigIcon: 'flex size-[56px] shrink-0 items-center justify-center rounded-[50%] bg-[#e6efff] font-[650] text-[#094cd0]',
    found: `ml-auto inline-flex min-w-[3.4rem] items-center justify-center gap-[6px] rounded-[15px] bg-[#ddf6e9] px-[.65rem] py-[.22rem] text-[.86rem]
        font-[750] text-[#08673c] max-[820.98px]:hidden`,
    list: `w-full border-separate border-spacing-0 text-[.85rem] [.admin_&]:text-[13px]
        [&_:is(td,th)]:px-[.7rem] [&_:is(td,th)]:py-[.55rem] [&_:is(td,th)]:text-center [&_:is(td,th)]:whitespace-nowrap
        [&_th]:bg-[#eef3fc] [&_th]:font-bold
        [&_:is(td,th):first-child]:w-[30%] [&_:is(td,th):first-child]:pl-[18px] [&_:is(td,th):first-child]:text-left
        [&_th:first-child]:rounded-l-[10px] [&_th:last-child]:rounded-r-[10px]
        [&_tbody_tr+tr_td]:border-t [&_tbody_tr+tr_td]:border-t-[#e2e9f5] [&_td:last-child_svg]:mx-auto
        [&_tr[data-class=true]]:cursor-pointer [&_tr[data-class=true]:is(:hover,:focus-within)_td]:bg-[#f3f8ff]
        max-[1290.98px]:[&_:is(td,th)]:px-[7px] max-[1290.98px]:[&_:is(td,th)]:text-[.86rem] max-[1290.98px]:[&_:is(td,th):first-child]:pl-[8px]
        max-[820.98px]:block max-[820.98px]:[&_tbody]:block
        max-[820.98px]:[&_thead]:absolute max-[820.98px]:[&_thead]:h-px max-[820.98px]:[&_thead]:w-px max-[820.98px]:[&_thead]:overflow-hidden max-[820.98px]:[&_thead]:[clip-path:inset(50%)]
        max-[820.98px]:[&_tbody_tr]:relative max-[820.98px]:[&_tbody_tr]:grid max-[820.98px]:[&_tbody_tr]:grid-cols-[1fr_1fr] max-[820.98px]:[&_tbody_tr]:gap-x-[15px] max-[820.98px]:[&_tbody_tr]:gap-y-[9px] max-[820.98px]:[&_tbody_tr]:px-[6px] max-[820.98px]:[&_tbody_tr]:py-[14px]
        max-[820.98px]:[&_tbody_tr+tr]:border-t max-[820.98px]:[&_tbody_tr+tr]:border-t-(--line) max-[820.98px]:[&_tbody_tr+tr_td]:[border:0]
        max-[820.98px]:[&_tbody_tr_td]:flex max-[820.98px]:[&_tbody_tr_td]:items-center max-[820.98px]:[&_tbody_tr_td]:justify-between max-[820.98px]:[&_tbody_tr_td]:p-0 max-[820.98px]:[&_tbody_tr_td]:font-[650]
        max-[820.98px]:[&_tbody_tr_td:first-child]:col-span-full max-[820.98px]:[&_tbody_tr_td:first-child]:w-full max-[820.98px]:[&_tbody_tr_td:first-child]:pt-0 max-[820.98px]:[&_tbody_tr_td:first-child]:pr-[22px] max-[820.98px]:[&_tbody_tr_td:first-child]:pb-[4px] max-[820.98px]:[&_tbody_tr_td:first-child]:pl-0
        max-[820.98px]:[&_tbody_tr_td[data-label]]:before:text-[.8rem] max-[820.98px]:[&_tbody_tr_td[data-label]]:before:font-medium max-[820.98px]:[&_tbody_tr_td[data-label]]:before:text-[#4b607e] max-[820.98px]:[&_tbody_tr_td[data-label]]:before:content-[attr(data-label)]
        max-[820.98px]:[&_td:last-child:not([data-label])]:absolute max-[820.98px]:[&_td:last-child:not([data-label])]:top-[26px] max-[820.98px]:[&_td:last-child:not([data-label])]:right-0
        max-[780.98px]:[&_tbody_tr]:gap-x-[10px] max-[780.98px]:[&_tbody_tr]:px-0
        max-[380.98px]:[&_tbody_tr_td[data-label]]:col-span-full`,
    name: `flex items-center gap-[14px] text-left whitespace-normal [overflow-wrap:anywhere] [&_strong]:text-[.9rem] [&_strong]:font-[650]
        [&_small]:mt-[2px] [&_small]:block [&_small]:text-[.8rem] [&_small]:text-[#51617b] max-[1290.98px]:gap-[8px] max-[780.98px]:[&_small]:text-[.78rem]`,
    wide: 'max-[820.98px]:col-span-full',
    status: 'max-[820.98px]:col-span-full max-[820.98px]:[&&]:gap-[12px] max-[820.98px]:[&&]:whitespace-normal',
    actionCell: 'max-[820.98px]:col-span-full max-[820.98px]:before:hidden',
    action: 'rounded-[9px] border border-[#ccdef8] bg-[#edf5ff] px-[13px] py-[8px] text-[.88rem] font-bold text-(--blue) max-[820.98px]:w-full',
}

type Entry = { course?: Course; pupil?: Pupil | Former; person?: Former }


const numeric = (label: string, width: number) => ({ label, width, kind: 'number' as const })

export function TeacherArchivePage({ adminLayout = false, refresh = 0 }: { adminLayout?: boolean; refresh?: number }) {
    const [data, setData] = useState<Awaited<ReturnType<typeof getArchive>>>()
    const [status, setStatus] = useState('')
    const [person, setPerson] = useState<Former>()
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    const reload = useCallback(() => setRetry(n => n + 1), [])
    const [query, setQuery] = useState('')
    const [year, setYear] = useState('')
    const [grade, setGrade] = useState('')
    const [current, setPage] = useState(1)
    const [scope, setScope] = useState<number>()
    const live = useLiveRevision(true, 'admin_access', 'account', 'directory', 'classes', 'roster', 'reports', 'scores', 'attendance')
    useEffect(() => {
        const controller = new AbortController()
        getArchive(controller.signal).then(rows => {
            if (controller.signal.aborted) return
            setData(rows)
            setFailed(false)
        }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [retry, live, refresh])

    const all = data?.courses ?? []
    const former = data?.students ?? []
    const people = new Map(former.map(p => [p.id, p]))
    const identity = rosterIdentities([...new Map([...all.flatMap(c => c.students), ...former].map(p => [p.id, p])).values()], false)
    const q = searchText(query)
    const filtered = all.filter(c => (!year || years(c) === year) && (!grade || 'Khối ' + c.grade === grade))
    const selected = filtered.find(c => c.id === scope)
    const classes: Entry[] = selected || status ? [] : filtered.filter(c => searchText(c.name).includes(q)).map(course => ({ course }))
    const history: Entry[] = q || selected ? (selected ? [selected] : filtered).flatMap(course =>
        course.students.filter(p => matches(p, q)).map(pupil => ({ course, pupil, person: people.get(pupil.id) }))) : []
    const seen = new Set(history.map(row => row.pupil?.id))
    const records: Entry[] = !selected && !year && (status || q) ? former
        .filter(p => (!status ? !seen.has(p.id) : statuses(p).includes(status)) &&
            (!grade || 'Khối ' + p.grade === grade) && matches(p, q))
        .map(person => ({ person, pupil: person })) : []
    const pupils = status ? records : [...history, ...records]
    const single = !status && !records.length && new Set(pupils.map(row => row.pupil?.id)).size === 1 ? pupils[0].pupil : undefined
    const rows = [...classes, ...pupils]
    const page = Math.max(1, Math.min(current, Math.ceil(rows.length / 10)))
    const onlyPupils = !!pupils.length && !classes.length
    const hasActions = pupils.some(row => row.person)
    const sheet: WorkbookSheet = {
        name: pupils.length ? 'Kết quả tra cứu' : 'Danh sách lớp',
        columns: [...(pupils.length ? [{ label: 'Mã HS', width: 10 }, { label: 'Học sinh', width: 30 }, { label: 'Trạng thái hiện tại', width: 26 }] : []),
            ...(status ? [numeric('Khối', 8), { label: 'Lớp hiện tại', width: 24 }] : [{ label: 'Lớp', width: 24 }, numeric('Khối', 8),
                { label: 'Năm học', width: 14 }, { label: 'Kết thúc', width: 14, kind: 'date' as const },
                ...(onlyPupils ? [] : [numeric('Sĩ số cuối khóa', 12), numeric('Buổi đã học', 12)]), numeric('Điểm TB', 10), numeric('Chuyên cần (%)', 12)])],
        rows: rows.map(({ course: c, pupil: p, person }) => {
            const metric = p && 'score' in p ? p : c
            return [...(pupils.length ? [p ? 'HS' + p.id : null, p?.name ?? null, person ? statuses(person) : null] : []),
                ...(status ? [person!.grade, person!.current] : [c?.name ?? null, c?.grade ?? person!.grade,
                    c ? years(c) : null, c?.end ?? null, ...(onlyPupils ? [] : [p ? null : c!.size, p ? null : c!.lessons]),
                    metric?.score ?? null, metric?.attendance ?? null])]
        }),
    }
    const visible = rows.slice((page - 1) * 10, page * 10)
    const Container = adminLayout ? 'div' : 'main'
    return <Container className={adminLayout ? cls.page : `${teacherReferenceMain} ${cls.page}`}>
        {!adminLayout && <TeacherListBanner icon={Archive} title="Lưu trữ" />}
        <div className={cls.card}>
        <div className={cls.tools}>
            <TeacherListSearch label="Tìm lớp hoặc học sinh" className={cls.search} value={query} change={v => { setQuery(v); setPage(1) }} placeholder={selected || status ? "Tên, mã HS hoặc số điện thoại..." : "Lớp, tên, mã HS hoặc số điện thoại..."} />
            {!selected && <Filter icon={<FilterIcon />} label="Tất cả trạng thái" options={['Đã học xong', 'Đã nghỉ học', 'Đã khóa']}
                value={status} change={v => { setStatus(v); setYear(''); setPage(1) }} />}
            {!selected && !status && <Filter icon={<CalendarDays />} label="Tất cả năm học" value={year} options={[...new Set(all.map(years))].sort().reverse()}
                change={v => { setYear(v); setPage(1) }} />}
            {!selected && <Filter icon={<Layers />} label="Tất cả khối" value={grade} options={['Khối 10', 'Khối 11', 'Khối 12']}
                change={v => { setGrade(v); setPage(1) }} />}
            {!failed && <ExportButton sheet={sheet} />}
        </div>
        {selected && <div className={cls.scope}>
            <button className={cls.link} onClick={() => { setScope(undefined); setPage(1); setQuery('') }}>‹ Tất cả lớp</button>
            <strong>{selected.name} · {years(selected)}</strong>
            <span>{selected.students.length} học sinh từng theo học</span>
        </div>}
        {failed ? <div className={cls.empty} role="alert">Không tải được danh sách lớp. <RetryButton onClick={() => { setFailed(false); setRetry(retry + 1) }} /></div>
            : !data ? <p role="status" className={cls.empty}>Đang tải lớp đã kết thúc…</p>
            : !rows.length ? <div className={cls.empty} role="status">{selected && !selected.students.length ? 'Lớp này chưa có ghi danh.' : all.length || former.length ? 'Không tìm thấy lớp hoặc học sinh phù hợp.' : 'Chưa có lớp nào kết thúc.'}
                {(q || year || grade || status) && <button className={cls.link} onClick={() => { setScope(undefined); setQuery(''); setStatus(''); setYear(''); setGrade(''); setPage(1) }}>Xóa bộ lọc</button>}</div>
            : <section aria-label="Kết quả tra cứu">
                {single && onlyPupils && <div className={cls.identity}>
                    <span className={cls.bigIcon}><GraduationCap /></span>
                    <div><h2>{single.name}</h2><p><Phone size={16} /> {masked(single.phone)}</p></div>
                    <span className={cls.found}><CircleCheck size={17} /> Đã tìm thấy học sinh</span>
                </div>}
                <div className="overflow-x-auto"><table className={cls.list}>
                    <thead><tr><th>{status ? 'Học sinh' : pupils.length && (!single || !onlyPupils) ? 'Học sinh / Lớp' : 'Lớp'}</th>
                        {status ? <><th>Khối</th><th>Lớp hiện tại</th><th>Trạng thái</th></> : <>
                            <th>Năm học</th>
                            {!onlyPupils && <><th>Sĩ số cuối khóa</th><th>Buổi đã học</th></>}
                            <th>Điểm TB</th><th>Chuyên cần</th>
                        </>}
                        {(hasActions || !onlyPupils) && <th>{hasActions ? 'Thao tác' : ''}</th>}
                    </tr></thead>
                    <tbody>{visible.map(({ course: c, pupil: p, person: record }) => {
                        const metric = p && 'score' in p ? p : c
                        const showName = p && (!single || !onlyPupils || !c)
                        const open = () => { if (c) { setScope(c.id); setPage(1); setQuery('') } }
                        const name = <>
                            <span className={cls.icon}>{showName ? p.name.trim().split(' ').at(-1)?.[0] : <Users size={17} />}</span>
                            <span><strong>{showName ? identity(p) : c?.name}</strong>
                                {showName ? <small>HS{p.id} · {masked(p.phone)}{c && ' · ' + c.name}</small>
                                    : !p && c && <small>Đã kết thúc: {dateText(c.end)}</small>}
                                {!status && record && <small>{statuses(record)}</small>}
                            </span>
                        </>
                        return <tr key={(c?.id ?? '') + '/' + (p?.id ?? '')} onClick={p ? undefined : open} data-class={!p}>
                            <td>{p ? <div className={cls.name}>{name}</div> :
                                <button className={cls.name} aria-label={'Tra cứu học sinh lớp ' + c?.name}>{name}</button>}</td>
                            {status && record ? <>
                                <td data-label="Khối">{record.grade}</td>
                                <td data-label="Lớp hiện tại">{record.current ?? '—'}</td>
                                <td data-label="Trạng thái" className={cls.status}><span className="inline-flex flex-wrap justify-center gap-[4px]">
                                    {record.locked && <TeacherStudentStatus status="Đã khóa" />}
                                    {record.withdrawn && <TeacherStudentStatus status="Đã nghỉ học" />}
                                    {record.finished && <TeacherStudentStatus status="Đã học xong" />}
                                </span></td>
                            </> : <>
                                <td data-label="Năm học" className={cls.wide}>{c ? years(c) : '—'}</td>
                                {!onlyPupils && <><td data-label="Sĩ số cuối khóa">{p ? '—' : c?.size}</td><td data-label="Buổi đã học">{p ? '—' : c?.lessons}</td></>}
                                <td data-label="Điểm TB"><Metric value={metric?.score ?? null} /></td>
                                <td data-label="Chuyên cần"><Metric value={metric?.attendance ?? null} percent /></td>
                            </>}
                            {(hasActions || !onlyPupils) && <td data-label={record ? 'Thao tác' : undefined} className={record ? cls.actionCell : undefined}>
                                {record ? <button className={cls.action} onClick={() => setPerson(record)}>Thao tác</button>
                                    : !p && <ChevronRight size={19} aria-hidden />}
                            </td>}
                        </tr>
                    })}</tbody>
                </table></div>
                <Pager page={page} change={setPage} count={rows.length} unit={pupils.length ? 'kết quả' : 'lớp'} />
            </section>}
        </div>
        {person && <ArchiveActions student={person} admin={adminLayout} refresh={reload} close={() => setPerson(undefined)} />}
    </Container>
}
