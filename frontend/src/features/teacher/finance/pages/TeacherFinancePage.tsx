'use client'

import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { TeacherExcelButton } from '../../../../components/TeacherListControls'
import { randomUuid } from '../../../../lib/randomUuid'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { Wallet, Coins, Tag, LayoutGrid, History, HandCoins, Download, Search, Users, CircleCheck, Clock, ChevronRight, CalendarDays, Maximize2, ReceiptText } from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { money, period, showDate, summary, totals, type Balance } from '../finance'
import { formatCenterDate } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { directory } from '../../students/services/studentDirectoryService'
import type { Row } from '../../students/studentRows'
import { cancelReceipt, postAttendancePayment, readLedger, type Charge, type Ledger, type Payment } from '../services/teacherTuitionService'
import { TeacherPrices } from '../components/TeacherPrices'
import { downloadFinance, financeSheets, type FinanceSheet } from '../downloadFinance'
import { TeacherAdjustmentDialog, type Adjustment } from '../components/TeacherAdjustmentDialog'
import { cashAmount, receiptStatus, methods, type Receipt } from '../types/receipt'
import { TeacherReceiptDialog, type Selection } from '../components/TeacherReceiptDialog'
import { TeacherFinanceCharts } from '../components/TeacherFinanceCharts'
import { TeacherHistoryRow, TeacherTuitionRow, type HistoryReceipt } from '../components/TeacherFinanceRows'
import s from '../teacherFinanceClasses'

import { TeacherPayroll } from '../components/TeacherPayroll'
import { teacherReferenceMain } from '../../../../components/layout/teacher/teacherShellClasses'

const tabs = [
    ['Tổng quan', LayoutGrid],
    ['Thu học phí', HandCoins],
    ['Lịch sử thu', History],
    ['Lương trợ giảng', Coins],
    ['Đơn giá', Tag],
] as const
type SentPayment = { month: string; name: string; charge: Charge; payload: Payment; lost: boolean }

function paidNotice(amount: number, name: string) {
    return 'Đã ghi nhận ' + money(amount) + ' cho ' + name + '. Phiếu đã lưu, không cần thu lại.'
}

const headings = [
    ['Lớp học', 'HS có khoản phải thu', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Chưa đóng đủ', ''],
    ['Học sinh', 'Số buổi', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Trạng thái', 'Thao tác'],
    ['Ngày thu', 'Học sinh', 'Kỳ học phí', 'Số tiền', 'Hình thức', 'Trạng thái', 'Phiếu thu'],
]

function balance(student: Row | undefined, id: string, name: string, expected: number, paid: number, charge?: Charge): Balance {
    return {
        id, name, group: student?.group || 'Chưa xếp lớp', expected, paid, due: charge?.missing ? 0 : Math.max(0, expected - paid),
        credit: charge?.credit, outgoing: charge?.outgoing, lessons: charge?.lessons, missing: charge?.missing,
        status: charge?.missing ? 'Thiếu đơn giá' : paid > expected ? 'Đóng thừa' :
            !expected ? (charge?.lessons?.length ? 'Miễn phí' : 'Không phát sinh') : paid === expected ? 'Đã đóng đủ' : paid ? 'Đóng một phần' : 'Chưa đóng',
    }
}

/** Hai lớp trùng tên khác khối được thêm số khối để không gộp công nợ vào một dòng. */
function distinctGroups(rows: Row[]): Row[] {
    const grades = new Map<string, Set<number>>()
    for (const { group, classroom } of rows) {
        if (classroom) grades.set(group, (grades.get(group) ?? new Set()).add(classroom.grade))
    }
    return rows.map(row => row.classroom && grades.get(row.group)!.size > 1
        ? { ...row, group: row.group + ' · Khối ' + row.classroom.grade } : row)
}

function receiptRows(ledger: Ledger | undefined, students: Map<string, Row>): HistoryReceipt[] {
    return (ledger?.receipts ?? []).map(row => {
        const studentId = 'HS' + row.student_id
        const charge = row.charge_id == null ? undefined : ledger?.charges.find(charge => charge.id === row.charge_id)
        return {
            id: row.id, studentId, month: row.period.slice(0, 7), date: row.received_on, amount: row.amount,
            kind: row.kind, replacement: row.replacement_id,
            method: row.kind === 'carry' ? 'Cấn trừ' : row.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
            note: row.kind === 'carry' ? 'Chuyển sang tháng sau ' + money(row.amount)
                : row.kind === 'refund' ? row.cancellation_reason ?? ''
                : [row.replaces_id && 'Thay phiếu #' + row.replaces_id, row.replacement_id && 'Phiếu mới #' + row.replacement_id].filter(Boolean).join(' · '),
            student: balance(students.get(studentId), studentId, row.student, charge?.amount ?? 0, charge?.paid ?? 0),
            cancellation: row.cancelled_at ? { reason: row.cancellation_reason ?? '', date: row.cancelled_at.slice(0, 10) } : undefined,
        }
    })
}

export function TeacherFinancePage({ unpaidPeriod }: { unpaidPeriod?: string }) {
    const today = formatCenterDate(new Date())
    const [month, setMonth] = useState(unpaidPeriod ?? today.slice(0, 7))
    const [tab, setTab] = useState(unpaidPeriod ? 1 : 0)
    const [showTrend, setShowTrend] = useState(false)
    const [group, setGroup] = useState('')
    const [query, setQuery] = useState('')
    const [status, setStatus] = useState(unpaidPeriod ? 'Chưa đóng đủ' : '')
    const [day, setDay] = useState('')
    const [method, setMethod] = useState('')
    const [receivedMonth, setReceivedMonth] = useState(today.slice(0, 7))
    const [customPeriod, setCustomPeriod] = useState(false)
    const [adjustment, setAdjustment] = useState<Adjustment>()
    const [selection, setSelection] = useState<Selection>()
    const [notice, setNotice] = useState('')
    const [selected, setSelected] = useState<readonly FinanceSheet[]>(financeSheets)
    const [busy, setBusy] = useState(false)
    const [students, setStudents] = useState<Row[]>()
    const [directoryError, setDirectoryError] = useState(false)
    const [snapshot, setSnapshot] = useState<{ key: string; ledger: Ledger }>()
    const [loadError, setLoadError] = useState('')
    const [actionError, setActionError] = useState('')
    const [receiptCancelled, setReceiptCancelled] = useState(false)
    const [saving, setSaving] = useState(false)
    const [reload, setReload] = useState(0)
    const [trend, setTrend] = useState<{ key: string; paid: number }[] | null>([])
    // Phiếu đang gửi. Mất phản hồi thì giữ nguyên cả nội dung lẫn mã: gửi lại y hệt, máy chủ chỉ ghi một lần.
    const payment = useRef<SentPayment>(null)
    const [paymentLost, setPaymentLost] = useState(false)
    const expanded = useRef<HTMLDialogElement>(null)
    const [listExpanded, setListExpanded] = useState(false)
    useEffect(() => {
        if (listExpanded) expanded.current?.showModal()
    }, [listExpanded])
    const live = useLiveRevision(true, 'finance')
    const attendance = useLiveRevision(tab < 3, 'reports')
    const roster = useLiveRevision(true, 'directory', 'classes', 'schedule')
    const key = month + '/' + receivedMonth
    const ledger = snapshot?.key === key && loadError !== key ? snapshot.ledger : undefined
    const ready = !!ledger && !!students && !directoryError
    const shownMonth = tab === 2 ? receivedMonth : month
    const [year, calendarMonth] = today.split('-').map(Number)
    const recentMonths = Array.from({ length: 6 }, (_, index) =>
        new Date(Date.UTC(year, calendarMonth - 1 - index, 1)).toISOString().slice(0, 7))
    const monthOptions = [...new Set([shownMonth, ...recentMonths])].sort().reverse()

    useEffect(() => {
        const controller = new AbortController()
        directory(controller.signal).then(rows => {
            if (!controller.signal.aborted) {
                setStudents(distinctGroups(rows))
                setDirectoryError(false)
            }
        }).catch(() => { if (!controller.signal.aborted) setDirectoryError(true) })
        return () => controller.abort()
    }, [roster, reload])

    useEffect(() => {
        const controller = new AbortController()
        readLedger(month, receivedMonth, controller.signal).then(ledger => {
            if (!controller.signal.aborted) {
                setSnapshot({ key, ledger })
                // Lần thu mất phản hồi nay đã thấy phiếu trong sổ: xong, không để cô phải đoán.
                const sent = payment.current
                if (sent?.lost && ledger.receipts.some(row => row.id === sent.payload.client_key && !row.cancelled_at)) {
                    payment.current = null
                    setPaymentLost(false)
                    setSelection(undefined)
                    setActionError('')
                    setNotice(paidNotice(sent.payload.amount, sent.name))
                }
                setLoadError('')
            }
        }).catch(() => { if (!controller.signal.aborted) setLoadError(key) })
        return () => controller.abort()
    }, [month, receivedMonth, key, reload, live, attendance])

    useEffect(() => {
        if (!showTrend) return
        const controller = new AbortController()
        const [year, lastMonth] = today.split('-').map(Number)
        const months = Array.from({ length: 6 }, (_, index) =>
            new Date(Date.UTC(year, lastMonth - 6 + index, 1)).toISOString().slice(0, 7))
        Promise.all(months.map(async key => {
            const snapshot = await readLedger(key, key, controller.signal)
            return { key, paid: receiptRows(snapshot, new Map()).reduce((sum, r) => sum + cashAmount(r), 0) }
        })).then(rows => { if (!controller.signal.aborted) setTrend(rows) })
            .catch(() => { if (!controller.signal.aborted) setTrend(null) })
        return () => controller.abort()
    }, [live, reload, showTrend, today])

    const studentsById = new Map((students ?? []).map(student => [student.id, student]))
    const charges = new Map((ledger?.charges ?? []).map(row => ['HS' + row.student_id, row]))
    const rows = [...charges].map(([id, row]) => balance(studentsById.get(id), id, row.student, row.amount, row.paid, row))
    const groups = [...new Set([...(group ? [group] : []), ...(students ?? []).map(row => row.group), ...rows.map(row => row.group)])].sort()
    function openReceipt(selection: Selection) {
        setNotice('')
        setReceiptCancelled(false)
        setActionError('')
        // Mở phiếu mới là khoản thu mới. Khoản cũ đã ghi thì máy chủ thấy số đã thu lệch và từ chối.
        payment.current = null
        setPaymentLost(false)
        setSelection(selection)
    }
    function viewReceipt(receipt: HistoryReceipt) {
        openReceipt({ student: receipt.student, receipt })
    }
    const byClass = summary(rows)
    const total = totals(rows)
    const matches = rows.filter(
        (r) => (!group || r.group === group) && searchText(r.name + ' ' + r.id).includes(searchText(query)),
    )
    const visible = matches.filter((r) => !status || (status === 'Đã đóng đủ hoặc thừa' ? r.expected > 0 && !r.missing && r.paid >= r.expected : status === 'Chưa đóng đủ' ? r.due > 0 : r.status === status))
    const allHistory = receiptRows(ledger, studentsById)
    const days = [...new Set(allHistory.map((r) => r.date))]
    const history = allHistory.filter(
        (r) =>
            (!group || r.student.group === group) &&
            (!method || r.method === method) &&
            (!day || r.date === day) &&
            (!status || status === receiptStatus(r)) &&
            searchText(r.student.name + ' ' + r.studentId + ' #' + r.id).includes(searchText(query)),
    )
    const net = history.reduce((sum, r) => sum + cashAmount(r), 0)
    const filtered = totals(visible)
    // Phải thu trừ Đã thu chỉ bằng Còn thiếu khi không ai đóng thừa, nên ghi rõ phần thừa.
    const surplus = visible.reduce((sum, row) => sum + (row.missing ? 0 : Math.max(0, row.paid - row.expected)), 0)
    function switchTab(next: number, selectedGroup = '') {
        setListExpanded(false)
        setCustomPeriod(false)
        setActionError('')
        setTab(next)
        resetFilters(selectedGroup)
        setNotice('')
    }
    function resetFilters(selectedGroup = '') {
        setDay('')
        setMethod('')
        setGroup(selectedGroup)
        setQuery('')
        setStatus('')
    }
    function changeMonth(value: string) {
        if (value < '2000-01' || value > '2100-12') return
        if (tab === 2) {
            setReceivedMonth(value)
            setDay('')
        } else setMonth(value)
        setActionError('')
        setCustomPeriod(false)
        setNotice('')
    }
    async function write(action: () => Promise<void>, sent?: SentPayment) {
        if (saving) return false
        setSaving(true)
        setActionError('')
        try {
            await action()
            setSnapshot(undefined)
            setListExpanded(false)
            return true
        } catch (problem) {
            const detail = isAxiosError(problem) ? problem.response?.data?.detail : null
            if (detail?.code === 'receipt_cancelled') {
                // Chỉ bỏ mã khi máy chủ xác nhận phiếu cũ đã hủy. Lỗi mạng phải giữ mã để gửi lại.
                payment.current = null
                setPaymentLost(false)
                setReceiptCancelled(true)
                setActionError(detail.message)
            } else if (sent && !detail && (!isAxiosError(problem) || !problem.response || problem.response.status >= 500)) {
                sent.lost = true
                setPaymentLost(true)
                setActionError('Mất kết nối khi đang lưu nên chưa rõ phiếu đã vào sổ chưa. Khi có mạng, bấm Kiểm tra lại. Hệ thống không ghi hai lần.')
            } else {
                if (sent && isAxiosError(problem) && problem.response?.status === 409) {
                    // Máy chủ tra mã trước: từ chối nghĩa là phiếu này chưa từng được ghi.
                    payment.current = null
                    setPaymentLost(false)
                }
                setActionError(typeof detail === 'string' ? detail : 'Chưa xác nhận được thao tác. Vui lòng thử lại.')
            }
            return false
        } finally {
            setSaving(false)
            setReload(n => n + 1)
        }
    }
    async function save(entry: Receipt) {
        if (entry.cancellation) {
            const receipt = ledger?.receipts.find(row => row.id === entry.id)
            if (!receipt || !await write(() => cancelReceipt(receipt, entry.cancellation!.reason))) return
            setNotice('Đã hủy phiếu và cập nhật số tiền còn thiếu.')
        } else {
            const method = entry.method === 'Tiền mặt' ? 'cash' : 'transfer'
            if (!payment.current?.lost) {
                const charge = charges.get(entry.studentId)
                if (!charge) {
                    setActionError('Học phí đã thay đổi. Đóng và mở lại sổ để kiểm tra.')
                    return
                }
                if (!selection || selection.student.expected !== charge.amount || selection.student.paid !== charge.paid || charge.missing) {
                    setActionError('Học phí đã thay đổi. Đóng và mở lại phiếu để kiểm tra.')
                    return
                }
                payment.current = {
                    month, name: selection.student.name, charge, lost: false,
                    payload: { amount: entry.amount, received_on: entry.date, method, client_key: randomUuid() },
                }
            }
            const sent = payment.current
            if (!await write(() => postAttendancePayment(sent.month, sent.charge, sent.payload), sent)) return
            payment.current = null
            setPaymentLost(false)
            setReceivedMonth(sent.payload.received_on.slice(0, 7))
            setNotice(paidNotice(sent.payload.amount, sent.name))
        }
        setSelection(undefined)
    }
    const metrics = [
        ['Tổng phải thu', money(total.expected), Wallet],
        ['Đã thu', money(total.paid), CircleCheck],
        ['Còn thiếu', money(total.due), Clock],
        ['Chưa đóng đủ', total.unpaid + ' học sinh', Users],
    ] as const
    const exportRows = tab === 0 ? rows : visible
    const listTitle = tab === 0 ? 'Công nợ theo lớp' : tabs[tab][0]
    const filters = (
        <div className={s.filters}>
            <label>
                <Search size={17} />
                <input
                    type="search"
                    aria-label="Tìm kiếm"
                    placeholder={tab === 1 ? 'Tìm tên, mã học sinh…' : 'Tên, mã học sinh, số phiếu…'}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
            </label>
            <select aria-label="Lớp" value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">Tất cả lớp</option>
                {groups.map((g) => (
                    <option key={g}>{g}</option>
                ))}
            </select>
            {tab === 2 && (
                <>
                    <select
                        aria-label="Hình thức"
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                    >
                        <option value="">Mọi hình thức</option>
                        {[...methods, 'Cấn trừ'].map((m) => (
                            <option key={m}>{m}</option>
                        ))}
                    </select>
                    <select aria-label="Ngày thu" value={day} onChange={(e) => setDay(e.target.value)}>
                        <option value="">Tất cả ngày</option>
                        {days.map((date) => (
                            <option key={date} value={date}>
                                {showDate(date)}
                            </option>
                        ))}
                    </select>
                </>
            )}
            <select aria-label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Tất cả trạng thái</option>
                {(tab === 1
                    ? ['Chưa đóng đủ', 'Đã đóng đủ hoặc thừa', 'Chưa đóng', 'Đóng một phần', 'Đã đóng đủ', 'Miễn phí', 'Thiếu đơn giá', 'Đóng thừa']
                    : ['Đã thu', 'Đã hủy', 'Đã sửa', 'Đã hoàn', 'Chuyển dư']
                ).map((item) => (
                    <option key={item}>{item}</option>
                ))}
            </select>
            {(query || group || day || method || status) && (
                <button className={s.clear} onClick={() => resetFilters()}>
                    Xóa lọc
                </button>
            )}
            {!listExpanded && <button type="button" className={s.expandButton} onClick={() => setListExpanded(true)}>
                <Maximize2 size={16} aria-hidden="true" /> Phóng to
            </button>}
        </div>
    )
    const table = (
        <div className={s.scroll} key={[tab, group, month, receivedMonth, status, query, day, method].join(':')}>
            <table aria-label={listTitle}>
                <thead><tr>{(headings[tab] ?? []).map((heading, i) => (
                    <th key={heading || i} className={['Phải thu', 'Đã thu', 'Còn thiếu', 'Số tiền'].includes(heading)
                        ? s.amountCell : undefined}>{heading}</th>
                ))}</tr></thead>
                <tbody>
                    {tab === 0 ? byClass.map(row => (
                        <tr key={row.group}>
                            <td><button type="button" onClick={() => switchTab(1, row.group)}>{row.group}</button></td>
                            <td>{row.count}</td>
                            <td className={s.amountCell}>{money(row.expected)}</td>
                            <td className={s.amountCell}>{money(row.paid)}</td>
                            <td className={s.due + " " + s.amountCell}>{money(row.due)}</td>
                            <td>{row.unpaid} học sinh</td>
                            <td><button type="button" aria-label={'Thu học phí lớp ' + row.group} onClick={() => switchTab(1, row.group)}>
                                <ChevronRight size={17} />
                            </button></td>
                        </tr>
                    )) : tab === 1 ? visible.map(student => (
                        <TeacherTuitionRow key={student.id} month={month} student={student} setSelection={openReceipt}
                            onSurplus={() => { setActionError(''); setNotice(''); setAdjustment({student, month}) }}
                            disabled={saving || loadError === key} />
                    )) : history.map(receipt => <TeacherHistoryRow key={receipt.id} receipt={receipt} onView={viewReceipt} />)}
                </tbody>
            </table>
            {!(tab === 0 ? byClass.length : tab === 1 ? visible.length : history.length) &&
                    <p className="p-6 text-center">{tab === 0 && !rows.length ? 'Tháng này chưa có khoản phải thu.' : 'Không có kết quả phù hợp.'}</p>}
        </div>
    )
    const ledgerList = <>
        {filters}
        <div className={s.summary} aria-live="polite">
            {tab === 1 ? <>
                <span><b>{visible.length}</b> học sinh</span>
                <span>Phải thu <b>{money(filtered.expected)}</b></span>
                <span>Đã thu <b>{money(filtered.paid)}</b></span>
                <span>Còn thiếu <b className={s.due}>{money(filtered.due)}</b></span>
                {surplus > 0 && <span>Đóng thừa <b>{money(surplus)}</b></span>}
            </> : <>
                <span><b>{history.length}</b> phiếu</span>
                <span>Đã hủy <b>{history.filter(row => receiptStatus(row) === 'Đã hủy').length}</b></span>
                <span>Thực thu <b>{money(net)}</b></span>
            </>}
        </div>
        {table}
    </>
    async function exportList() {
        setActionError('')
        setBusy(true)
        setNotice('')
        try {
            if (tab === 1) await downloadFinance(month, visible, [], ['Học phí'])
            else await downloadFinance(receivedMonth, rows, history, ['Lịch sử thu'])
        } catch {
            setActionError('Chưa xuất được Excel. Vui lòng thử lại.')
        } finally {
            setBusy(false)
        }
    }
    const navigation = (
        <nav className={s.tabs} aria-label="Tài chính">
            {tabs.map(([name, Icon], i) => (
                <button key={name} aria-label={name} aria-pressed={tab === i} onClick={() => switchTab(i)}>
                    <Icon />{i === 3 ? <><span className={s.longSalary}>Lương trợ giảng</span><span className={s.shortSalary}>Lương</span></> : name}
                </button>
            ))}
        </nav>
    )
    return (
        <main className={`${teacherReferenceMain} ${s.page}`}>
            <header className={s.banner}>
                <Wallet />
                <h1>Tài chính</h1>
            </header>
            {tab === 3 ? <>{navigation}<TeacherPayroll today={today} /></> : tab === 4 ? <TeacherPrices navigation={navigation} today={today} /> : <>
            <div className={s.toolbar}>
                {navigation}
                <div className={s.tools}>
                    <label className={s.month}>
                        <CalendarDays size={17} />
                        {customPeriod ? <span className="relative flex min-h-9 items-center pr-2">
                            {tab === 2 ? 'Thu tháng' : 'Tháng'} {period(shownMonth)}
                            <input type="month" min="2000-01" max="2100-12" autoFocus className="absolute! inset-0! h-full! w-full! cursor-pointer opacity-0!"
                                aria-label={tab === 2 ? 'Tháng thu' : 'Kỳ học phí'} defaultValue={shownMonth}
                                onClick={e => e.currentTarget.showPicker?.()} onChange={e => changeMonth(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Escape') setCustomPeriod(false) }} />
                        </span>
                            : <select aria-label={tab === 2 ? 'Tháng thu' : 'Kỳ học phí'} value={shownMonth}
                                onChange={e => e.target.value === 'custom' ? setCustomPeriod(true) : changeMonth(e.target.value)}>
                                {monthOptions.map(option => <option key={option} value={option}>
                                    {tab === 2 ? 'Thu tháng' : 'Tháng'} {period(option)}
                                </option>)}
                                <option value="custom">Chọn tháng khác…</option>
                            </select>}
                    </label>
                    {tab !== 0 && (
                        <TeacherExcelButton
                            busy={busy}
                            disabled={!ready || !(tab === 1 ? visible.length : history.length)}
                            onClick={exportList}
                        />
                    )}
                </div>
            </div>
            {notice && (
                <p className={s.notice} role="status">
                    {notice}
                </p>
            )}
            {loadError === key && <p className={s.notice} role="alert">Chưa tải được sổ học phí.{' '}
                <RetryButton onClick={() => setReload(n => n + 1)} /></p>}
            {directoryError && <p className={s.notice} role="alert">Chưa tải được danh sách học sinh.{' '}
                <RetryButton onClick={() => setReload(n => n + 1)} /></p>}
            {ready && tab < 2 && rows.some(row => row.missing) &&
                <p className={s.notice} role="alert">Có buổi thiếu đơn giá. Tổng tiền tạm tính chỉ gồm các buổi đã có giá.{' '}
                    <button type="button" className="cursor-pointer" onClick={() => switchTab(4)}>Nhập đơn giá</button></p>}
            {actionError && !selection && !adjustment && <p className={s.notice} role="alert">{actionError}</p>}
            {!ready && loadError !== key && !directoryError && <p role="status">Đang tải sổ học phí…</p>}
            {ready && tab === 0 && (
                <div className={s.metrics}>
                    {metrics.map(([label, value, Icon]) => (
                        <article key={label}>
                            <Icon />
                            <div>
                                {label}
                                <strong>{value}</strong>
                            </div>
                        </article>
                    ))}
                </div>
            )}
            {ready && tab === 0 && (
                <div className={s.workspace}>
                    <div className={s.content}>
                        <TeacherFinanceCharts
                            rows={rows}
                            trend={trend}
                            month={month}
                            showTrend={showTrend}
                            setShowTrend={value => { setTrend([]); setShowTrend(value) }}
                            setMonth={changeMonth}
                            switchTab={switchTab}
                            setStatus={setStatus}
                        />
                        <section className={s.card}>
                            <h2>Công nợ theo lớp<small>{byClass.length} lớp</small>
                                <button type="button" className={s.expandButton} onClick={() => setListExpanded(true)}>
                                    <Maximize2 size={16} aria-hidden="true" /> Phóng to
                                </button>
                            </h2>
                            {!listExpanded && table}
                        </section>
                    </div>
                    <aside className={`${s.card} ${s.quick}`}>
                        <h2>
                            <Download size={19} />
                            Xuất nhanh
                        </h2>
                        <small>
                            Tháng {period(month)} · {exportRows.length} học sinh
                        </small>
                        <fieldset disabled={busy}>
                            <legend className="sr-only">Chọn trang tính</legend>
                            {financeSheets.map((sheet) => (
                                <label key={sheet}>
                                    <input
                                        type="checkbox"
                                        checked={selected.includes(sheet)}
                                        onChange={(e) =>
                                            setSelected(
                                                e.target.checked
                                                    ? [...selected, sheet]
                                                    : selected.filter((x) => x !== sheet),
                                            )
                                        }
                                    />
                                    {sheet}
                                </label>
                            ))}
                        </fieldset>
                        <TeacherExcelButton
                            busy={busy}
                            disabled={!exportRows.length || !selected.length}
                            onClick={async () => {
                                setActionError('')
                                setBusy(true)
                                setNotice('')
                                try {
                                    const controller = new AbortController()
                                    const fromMonth = selected.includes('Lịch sử thu') && month !== receivedMonth
                                        ? await readLedger(month, month, controller.signal) : ledger
                                    await downloadFinance(month, exportRows, receiptRows(fromMonth, studentsById), selected)
                                } catch {
                                    setActionError('Chưa xuất được Excel. Vui lòng thử lại.')
                                } finally {
                                    setBusy(false)
                                }
                            }}
                        />
                    </aside>
                </div>
            )}
            {ready && tab !== 0 && !listExpanded && (
                <section className={`${s.card} ${s.ledger}`}>
                    {ledgerList}
                </section>
            )}
            {adjustment && <TeacherAdjustmentDialog groupOf={uid => studentsById.get('HS' + uid)?.group} data={adjustment} today={today} busy={saving}
                error={actionError} close={() => { setAdjustment(undefined); setActionError('') }}
                save={async (action, message) => {
                    if (await write(action)) {
                        setNotice(message)
                        setSelection(undefined)
                        setAdjustment(undefined)
                    }
                }}/>}
            {selection && !adjustment && (
                <TeacherReceiptDialog
                    selection={selection}
                    month={selection.receipt?.month ?? month}
                    today={today}
                    onSave={save}
                    onEdit={() => {
                        const receipt = ledger?.receipts.find(r => r.id === selection.receipt?.id)
                        if (receipt && !receipt.cancelled_at) {
                            setActionError('')
                            setAdjustment({ student: selection.student, month: receipt.period.slice(0, 7), receipt })
                        } else setActionError('Phiếu đã thay đổi. Mở lại lịch sử.')
                    }}
                    receiptCancelled={receiptCancelled}
                    busy={saving}
                    unavailable={!ready && !paymentLost}
                    lost={paymentLost}
                    error={actionError || (!ready ? 'Chờ cập nhật sổ. Nếu tải lỗi, hãy đóng và thử tải lại.' : '')}
                    onClose={() => setSelection(undefined)}
                />
            )}
            {listExpanded && <dialog ref={expanded} className={tab === 0 ? s.expanded : `${s.expanded} ${s.ledger}`} onClose={() => setListExpanded(false)}
                aria-labelledby="finance-list-title">
                <DialogHead icon={ReceiptText} title={listTitle} id="finance-list-title" flush closeLabel="Đóng danh sách" />
                {!ready ? <p role="alert">Sổ chưa sẵn sàng. Đóng danh sách để kiểm tra và tải lại.</p>
                    : tab === 0 ? table : ledgerList}
            </dialog>}
            </>}
        </main>
    )
}
