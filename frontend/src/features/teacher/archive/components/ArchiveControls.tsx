import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { TeacherExcelButton } from '../../../../components/TeacherListControls'
import { numberText, saveWorkbook, type Sheet } from '../services/archiveService'
import s from './Archive.module.css'

export function Filter({ label, icon, value, options, change }: {
    label: string; icon: ReactNode; value: string; options: string[]; change: (v: string) => void
}) {
    return <label className={s.filter}>
        {icon}
        <select aria-label={label} value={value} onChange={e => change(e.target.value)}>
            <option value="">{label}</option>
            {options.map(v => <option key={v}>{v}</option>)}
        </select>
        <ChevronDown size={18} aria-hidden />
    </label>
}

export function ExportButton({ sheet }: { sheet: Sheet }) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(false)
    return <div className={s.export}>
        <TeacherExcelButton busy={busy} disabled={!sheet.rows.length} onClick={async () => {
            setBusy(true)
            setError(false)
            try { await saveWorkbook(sheet) } catch { setError(true) } finally { setBusy(false) }
        }} />
        {error && <small role="alert">Không thể xuất Excel. Thử lại.</small>}
    </div>
}

export function Metric({ value, percent = false }: { value: number | null; percent?: boolean }) {
    if (value == null) return <>—</>
    return <span className={s.metric} data-tone={percent ? value < 80 ? 'red' : 'green' : 'blue'}>
        {numberText(value, percent ? '%' : '')}
    </span>
}

export function Pager({ page, change, count, unit }: { page: number; change: (n: number) => void; count: number; unit: string }) {
    const last = Math.ceil(count / 10)
    const pages = Array.from({ length: last }, (_, i) => i + 1)
        .filter(n => n === 1 || n === last || Math.abs(n - page) <= 1 || last <= 5)
    return <footer className={s.pager}>
        <span aria-live="polite">Hiển thị {page * 10 - 9}–{Math.min(count, page * 10)} trong {count} {unit}</span>
        {last > 1 && <nav aria-label="Phân trang">
            <button disabled={page === 1} aria-label="Trang trước" onClick={() => change(page - 1)}><ChevronLeft /></button>
            {pages.map((n, i) => <span key={n}>
                {n > pages[i - 1] + 1 && <span>…</span>}
                <button aria-label={'Trang ' + n} aria-current={n === page ? 'page' : undefined} onClick={() => change(n)}>{n}</button>
            </span>)}
            <button disabled={page === last} aria-label="Trang sau" onClick={() => change(page + 1)}><ChevronRight /></button>
        </nav>}
    </footer>
}
