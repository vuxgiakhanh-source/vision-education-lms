'use client'

import { useState } from 'react'
import {
    Wallet,
    LayoutGrid,
    History,
    HandCoins,
    Download,
    Search,
    Users,
    CircleCheck,
    Clock,
    ChevronRight,
    CalendarDays,
} from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { balances, historyFor, money, period, showDate, summary, totals } from '../finance'
import { createPreview, groups, previewCharges } from '../mock/financePreview'
import { downloadFinance, financeSheets, type FinanceSheet } from '../downloadFinance'
import { methods, type Receipt } from '../types/receipt'
import { TeacherReceiptDialog, type Selection } from '../components/TeacherReceiptDialog'
import { TeacherFinanceCharts } from '../components/TeacherFinanceCharts'
import { TeacherHistoryRow, TeacherTuitionRow, type HistoryReceipt } from '../components/TeacherFinanceRows'
import s from '../TeacherFinance.module.css'

const tabs = [
    ['Tổng quan', LayoutGrid],
    ['Thu học phí', HandCoins],
    ['Lịch sử thu', History],
] as const
const headings = [
    ['Lớp học', 'Sĩ số', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Chưa đóng đủ', ''],
    ['Học sinh', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Trạng thái', 'Thao tác'],
    ['Ngày thu', 'Học sinh', 'Kỳ học phí', 'Số tiền', 'Hình thức', 'Trạng thái', 'Phiếu thu'],
]
export function TeacherFinancePage() {
    const [preview] = useState(createPreview)
    const [receipts, setReceipts] = useState(preview.receipts)
    const [month, setMonth] = useState(preview.months[5])
    const [tab, setTab] = useState(0)
    const [showTrend, setShowTrend] = useState(false)
    const [group, setGroup] = useState('')
    const [query, setQuery] = useState('')
    const [status, setStatus] = useState('')
    const [day, setDay] = useState('')
    const [method, setMethod] = useState('')
    const [receivedMonth, setReceivedMonth] = useState(preview.months[5])
    const [selection, setSelection] = useState<Selection>()
    const [notice, setNotice] = useState('')
    const [selected, setSelected] = useState<readonly FinanceSheet[]>(financeSheets)
    const [busy, setBusy] = useState(false)
    function balancesFor(key: string) {
        return balances(key, receipts, previewCharges(key))
    }
    function viewReceipt(receipt: HistoryReceipt) {
        const student = balancesFor(receipt.month).find(row => row.id === receipt.studentId)
        setSelection({ student: student ?? receipt.student, receipt })
    }
    const rows = balancesFor(month)
    const byClass = summary(rows)
    const total = totals(rows)
    const matches = rows.filter(
        (r) => (!group || r.group === group) && searchText(r.name + ' ' + r.id).includes(searchText(query)),
    )
    const visible = matches.filter((r) => !status || (status === 'Chưa đóng đủ' ? r.due > 0 : r.status === status))
    const allHistory = historyFor(rows, receipts, receivedMonth, true)
    const days = [...new Set(allHistory.map((r) => r.date))]
    const history = allHistory.filter(
        (r) =>
            (!group || r.student.group === group) &&
            (!method || r.method === method) &&
            (!day || r.date === day) &&
            (!status || status === (r.cancellation ? 'Đã hủy' : 'Đã thu')) &&
            searchText(r.student.name + ' ' + r.studentId + ' #' + r.id).includes(searchText(query)),
    )
    const net = history.reduce((sum, r) => sum + (r.cancellation ? 0 : r.amount), 0)
    const filtered = totals(visible)
    const receiptMonths = [...new Set([...preview.months, ...receipts.map((r) => r.date.slice(0, 7))])].sort().reverse()
    function switchTab(next: number, selectedGroup = '') {
        setTab(next)
        setDay('')
        setMethod('')
        setGroup(selectedGroup)
        setQuery('')
        setStatus('')
        setNotice('')
    }
    function save(entry: Receipt) {
        if (entry.cancellation) {
            setReceipts((old) => old.map((r) => (r.id === entry.id ? entry : r)))
            setNotice('Đã hủy phiếu #' + entry.id + ' và cập nhật số tiền còn thiếu.')
        } else {
            setReceivedMonth(entry.date.slice(0, 7))
            setReceipts((old) => [...old, { ...entry, id: old.length + 1 }])
            setNotice(
                'Đã ghi nhận ' + money(entry.amount) + ' cho ' + selection?.student.name + ' · ' + entry.studentId,
            )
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
    async function exportList() {
        setBusy(true)
        setNotice('')
        try {
            if (tab === 1) await downloadFinance(month, visible, receipts, ['Học phí'])
            else await downloadFinance(receivedMonth, rows, history, ['Lịch sử thu'], true)
        } catch {
            setNotice('Chưa xuất được Excel. Vui lòng thử lại.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <main className={`teacher-reference-main ${s.page}`}>
            <header className={s.banner}>
                <Wallet />
                <h1>Tài chính</h1>
                <span>Dữ liệu mẫu · Tải lại sẽ đặt lại</span>
            </header>
            <div className={s.toolbar}>
                <nav className={s.tabs} aria-label="Tài chính">
                    {tabs.map(([name, Icon], i) => (
                        <button key={name} aria-pressed={tab === i} onClick={() => switchTab(i)}>
                            <Icon />
                            {name}
                        </button>
                    ))}
                </nav>
                <div className={s.tools}>
                    <label className={s.month}>
                        <CalendarDays size={17} />
                        <select
                            aria-label={tab === 2 ? 'Tháng thu' : 'Kỳ học phí'}
                            value={tab === 2 ? receivedMonth : month}
                            onChange={(e) => {
                                if (tab === 2) {
                                    setReceivedMonth(e.target.value)
                                    setDay('')
                                } else setMonth(e.target.value)
                                setNotice('')
                            }}
                        >
                            {(tab === 2 ? receiptMonths : [...preview.months].reverse()).map((key) => (
                                <option key={key} value={key}>
                                    {tab === 2 ? 'Thu tháng' : 'Tháng'} {period(key)}
                                </option>
                            ))}
                        </select>
                    </label>
                    {tab !== 0 && (
                        <button
                            className={s.primary}
                            disabled={busy || !(tab === 1 ? visible.length : history.length)}
                            onClick={exportList}
                        >
                            <Download size={17} />
                            {busy ? 'Đang xuất…' : 'Xuất Excel'}
                        </button>
                    )}
                </div>
            </div>
            {notice && (
                <p className={s.notice} role="status">
                    {notice}
                </p>
            )}
            {tab === 0 && (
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
            {tab === 0 && (
                <div className={s.workspace}>
                    <div className={s.content}>
                        <TeacherFinanceCharts
                            rows={rows}
                            total={total}
                            byClass={byClass}
                            trend={preview.months.map(key => ({ key, paid: totals(balancesFor(key)).paid }))}
                            month={month}
                            showTrend={showTrend}
                            setShowTrend={setShowTrend}
                            setMonth={setMonth}
                            switchTab={switchTab}
                            setStatus={setStatus}
                        />
                        <section className={s.card}>
                            <h2>
                                Công nợ theo lớp<small>{byClass.length} lớp</small>
                            </h2>
                            <div className={s.scroll} key={month}>
                                <table>
                                    <thead>
                                        <tr>
                                            {headings[0].map((h) => (
                                                <th key={h}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {tab === 0 &&
                                            byClass.map((r) => (
                                                <tr key={r.group}>
                                                    <td>
                                                        <button onClick={() => switchTab(1, r.group)}>
                                                            Toán {r.group}
                                                        </button>
                                                    </td>
                                                    <td>{r.count}</td>
                                                    <td>{money(r.expected)}</td>
                                                    <td>{money(r.paid)}</td>
                                                    <td className={s.due}>{money(r.due)}</td>
                                                    <td>{r.unpaid} học sinh</td>
                                                    <td>
                                                        <button
                                                            aria-label={'Thu học phí lớp ' + r.group}
                                                            onClick={() => switchTab(1, r.group)}
                                                        >
                                                            <ChevronRight size={17} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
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
                        <button
                            className={s.primary}
                            disabled={busy || !exportRows.length || !selected.length}
                            onClick={async () => {
                                setBusy(true)
                                setNotice('')
                                try {
                                    await downloadFinance(month, exportRows, receipts, selected)
                                } catch {
                                    setNotice('Chưa xuất được Excel. Vui lòng thử lại.')
                                } finally {
                                    setBusy(false)
                                }
                            }}
                        >
                            <Download size={17} />
                            {busy ? 'Đang xuất…' : 'Xuất Excel'}
                        </button>
                    </aside>
                </div>
            )}
            {tab !== 0 && (
                <section className={`${s.card} ${s.ledger}`}>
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
                                    {methods.map((m) => (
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
                                ? ['Chưa đóng đủ', 'Chưa đóng', 'Đóng một phần', 'Đã đóng đủ']
                                : ['Đã thu', 'Đã hủy']
                            ).map((item) => (
                                <option key={item}>{item}</option>
                            ))}
                        </select>
                        {(query || group || day || method || status) && (
                            <button className={s.clear} onClick={() => switchTab(tab)}>
                                Xóa lọc
                            </button>
                        )}
                    </div>
                    <div className={s.summary} aria-live="polite">
                        {tab === 1 ? (
                            <>
                                <span>
                                    <b>{visible.length}</b> học sinh
                                </span>
                                <span>
                                    Đã thu <b>{money(filtered.paid)}</b>
                                </span>
                                <span>
                                    Còn thiếu <b className={s.due}>{money(filtered.due)}</b>
                                </span>
                            </>
                        ) : (
                            <>
                                <span>
                                    <b>{history.length}</b> phiếu
                                </span>
                                <span>
                                    Đã hủy <b>{history.filter((r) => r.cancellation).length}</b>
                                </span>
                                <span>
                                    Thực thu <b>{money(net)}</b>
                                </span>
                            </>
                        )}
                    </div>
                    <div className={s.scroll} key={[tab, group, month, status, query, day, method].join(':')}>
                        <table aria-label={tabs[tab][0]}>
                            <thead>
                                <tr>
                                    {headings[tab].map((h) => (
                                        <th key={h}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {tab === 1
                                    ? visible.map((r) => (
                                          <TeacherTuitionRow key={r.id} student={r} setSelection={setSelection} />
                                      ))
                                    : history.map((r) => (
                                          <TeacherHistoryRow key={r.id} receipt={r} onView={viewReceipt} />
                                      ))}
                            </tbody>
                        </table>
                        {!(tab === 1 ? visible.length : history.length) && (
                            <p className="p-6 text-center">Không có kết quả phù hợp.</p>
                        )}
                    </div>
                </section>
            )}
            {selection && (
                <TeacherReceiptDialog
                    selection={selection}
                    month={selection.receipt?.month ?? month}
                    today={preview.today}
                    onSave={save}
                    onClose={() => setSelection(undefined)}
                />
            )}
        </main>
    )
}
