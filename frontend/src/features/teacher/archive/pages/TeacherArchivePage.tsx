'use client'

import { useCallback, useEffect, useState } from 'react'
import { Archive, Filter as FilterIcon, CalendarDays, ChevronRight, CircleCheck, GraduationCap, Layers, Phone, Users } from 'lucide-react'
import { TeacherListBanner, TeacherListSearch } from '../../../../components/TeacherListControls'
import { rosterIdentities } from '../../../../components/TeacherRosterIdentity'
import { TeacherStudentStatus } from '../../students/components/TeacherStudentStatus'
import { searchText } from '../../../../lib/text'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { dateText, getArchive, masked, matches, numberText, years, statuses, type Former, type Course, type Pupil } from '../services/archiveService'
import { ExportButton, Filter, Metric, Pager } from '../components/ArchiveControls'
import { ArchiveActions } from '../components/ArchiveActions'
import s from '../components/Archive.module.css'

type Entry = { course?: Course; pupil?: Pupil | Former; person?: Former }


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
    const sheet = {
        name: pupils.length ? 'Kết quả tra cứu' : 'Danh sách lớp',
        headers: [...(pupils.length ? ['Mã HS', 'Học sinh', 'Trạng thái hiện tại'] : []),
            ...(status ? ['Khối', 'Lớp hiện tại'] : ['Lớp', 'Khối', 'Năm học', 'Kết thúc',
                ...(onlyPupils ? [] : ['Sĩ số cuối khóa', 'Buổi đã học']), 'Điểm TB', 'Chuyên cần'])],
        rows: rows.map(({ course: c, pupil: p, person }) => {
            const metric = p && 'score' in p ? p : c
            return [...(pupils.length ? [p ? 'HS' + p.id : null, p?.name ?? null, person ? statuses(person) : null] : []),
                ...(status ? [person!.grade, person!.current] : [c?.name ?? null, c?.grade ?? person!.grade,
                    c ? years(c) : null, c ? dateText(c.end) : null, ...(onlyPupils ? [] : [p ? null : c!.size, p ? null : c!.lessons]),
                    metric?.score ?? null, numberText(metric?.attendance ?? null, '%')])]
        }),
    }
    const visible = rows.slice((page - 1) * 10, page * 10)
    const Container = adminLayout ? 'div' : 'main'
    return <Container className={adminLayout ? s.page : 'teacher-reference-main ' + s.page}>
        {!adminLayout && <TeacherListBanner icon={Archive} title="Lưu trữ" />}
        <div className={s.card}>
        <div className={s.tools}>
            <TeacherListSearch label="Tìm lớp hoặc học sinh" className={s.search} value={query} change={v => { setQuery(v); setPage(1) }} placeholder={selected || status ? "Tên, mã HS hoặc số điện thoại..." : "Lớp, tên, mã HS hoặc số điện thoại..."} />
            {!selected && <Filter icon={<FilterIcon />} label="Tất cả trạng thái" options={['Đã học xong', 'Đã nghỉ học', 'Đã khóa']}
                value={status} change={v => { setStatus(v); setYear(''); setPage(1) }} />}
            {!selected && !status && <Filter icon={<CalendarDays />} label="Tất cả năm học" value={year} options={[...new Set(all.map(years))].sort().reverse()}
                change={v => { setYear(v); setPage(1) }} />}
            {!selected && <Filter icon={<Layers />} label="Tất cả khối" value={grade} options={['Khối 10', 'Khối 11', 'Khối 12']}
                change={v => { setGrade(v); setPage(1) }} />}
            {!failed && <ExportButton sheet={sheet} />}
        </div>
        {selected && <div className={s.scope}>
            <button onClick={() => { setScope(undefined); setPage(1); setQuery('') }}>‹ Tất cả lớp</button>
            <strong>{selected.name} · {years(selected)}</strong>
            <span>{selected.students.length} học sinh từng theo học</span>
        </div>}
        {failed ? <div className={s.empty} role="alert">Không tải được danh sách lớp. <button onClick={() => { setFailed(false); setRetry(retry + 1) }}>Thử lại</button></div>
            : !data ? <p role="status" className={s.empty}>Đang tải lớp đã kết thúc…</p>
            : !rows.length ? <div className={s.empty} role="status">{selected && !selected.students.length ? 'Lớp này chưa có ghi danh.' : all.length || former.length ? 'Không tìm thấy lớp hoặc học sinh phù hợp.' : 'Chưa có lớp nào kết thúc.'}
                {(q || year || grade || status) && <button onClick={() => { setScope(undefined); setQuery(''); setStatus(''); setYear(''); setGrade(''); setPage(1) }}>Xóa bộ lọc</button>}</div>
            : <section aria-label="Kết quả tra cứu">
                {single && onlyPupils && <div className={s.identity}>
                    <span className={s.icon}><GraduationCap /></span>
                    <div><h2>{single.name}</h2><p><Phone size={16} /> {masked(single.phone)}</p></div>
                    <span className={s.found}><CircleCheck size={17} /> Đã tìm thấy học sinh</span>
                </div>}
                <div className={s.scroll}><table className={s.list}>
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
                            <span className={s.icon}>{showName ? p.name.trim().split(' ').at(-1)?.[0] : <Users size={17} />}</span>
                            <span><strong>{showName ? identity(p) : c?.name}</strong>
                                {showName ? <small>HS{p.id} · {masked(p.phone)}{c && ' · ' + c.name}</small>
                                    : !p && c && <small>Đã kết thúc: {dateText(c.end)}</small>}
                                {!status && record && <small>{statuses(record)}</small>}
                            </span>
                        </>
                        return <tr key={(c?.id ?? '') + '/' + (p?.id ?? '')} onClick={p ? undefined : open} data-class={!p}>
                            <td>{p ? <div className={s.name}>{name}</div> :
                                <button className={s.name} aria-label={'Tra cứu học sinh lớp ' + c?.name}>{name}</button>}</td>
                            {status && record ? <>
                                <td data-label="Khối">{record.grade}</td>
                                <td data-label="Lớp hiện tại">{record.current ?? '—'}</td>
                                <td data-label="Trạng thái"><span className={s.tags}>
                                    {record.locked && <TeacherStudentStatus status="Đã khóa" />}
                                    {record.withdrawn && <TeacherStudentStatus status="Đã nghỉ học" />}
                                    {record.finished && <TeacherStudentStatus status="Đã học xong" />}
                                </span></td>
                            </> : <>
                                <td data-label="Năm học">{c ? years(c) : '—'}</td>
                                {!onlyPupils && <><td data-label="Sĩ số cuối khóa">{p ? '—' : c?.size}</td><td data-label="Buổi đã học">{p ? '—' : c?.lessons}</td></>}
                                <td data-label="Điểm TB"><Metric value={metric?.score ?? null} /></td>
                                <td data-label="Chuyên cần"><Metric value={metric?.attendance ?? null} percent /></td>
                            </>}
                            {(hasActions || !onlyPupils) && <td data-label={record ? 'Thao tác' : undefined}>
                                {record ? <button className={s.action} onClick={() => setPerson(record)}>Thao tác</button>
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
