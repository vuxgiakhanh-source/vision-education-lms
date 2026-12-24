import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { TeacherExcelButton } from '../../../../components/TeacherListControls'
import { numberText, saveWorkbook, type Sheet } from '../services/archiveService'

export function Filter({ label, icon, value, options, change }: {
    label: string; icon: ReactNode; value: string; options: string[]; change: (v: string) => void
}) {
    return <label className="relative grid min-h-[2.45rem] items-center rounded-[.65rem] border border-[#ccd9ed] bg-white text-[#314767]
        [&>svg]:pointer-events-none [&>svg]:absolute [&>svg]:left-[15px] [&>svg]:w-[19px]
        [&>svg:last-child]:right-[13px] [&>svg:last-child]:left-auto [&>svg:last-child]:w-[16px]
        max-[780.98px]:[&>svg]:left-[8px] max-[780.98px]:[&>svg]:w-[15px]
        max-[780.98px]:[&>svg:last-child]:right-[6px] max-[780.98px]:[&>svg:last-child]:w-[14px]
        max-[380.98px]:[&>svg:first-child]:hidden">
        {icon}
        <select aria-label={label} value={value} onChange={e => change(e.target.value)}
            className="min-h-[2.3rem] w-full cursor-pointer appearance-none rounded-[inherit] [border:0] bg-transparent py-0 pr-[39px] pl-[44px]
                font-semibold text-[#132848] [&::picker-icon]:hidden
                max-[780.98px]:pr-[20px] max-[780.98px]:pl-[29px] max-[780.98px]:text-[.81rem] max-[380.98px]:pl-[7px]">
            <option value="">{label}</option>
            {options.map(v => <option key={v}>{v}</option>)}
        </select>
        <ChevronDown size={18} aria-hidden />
    </label>
}

export function ExportButton({ sheet }: { sheet: Sheet }) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(false)
    return <div className="max-[780.98px]:col-span-full max-[780.98px]:[&_button]:w-full">
        <TeacherExcelButton busy={busy} disabled={!sheet.rows.length} onClick={async () => {
            setBusy(true)
            setError(false)
            try { await saveWorkbook(sheet) } catch { setError(true) } finally { setBusy(false) }
        }} />
        {error && <small role="alert" className="text-[#a42a36]">Không thể xuất Excel. Thử lại.</small>}
    </div>
}

const metric = `inline-flex min-w-[3.4rem] justify-center rounded-[15px] bg-[#e1ebff] px-[.65rem] py-[.22rem] font-[750] text-[#104290]
    data-[tone=green]:bg-[#ddf6e9] data-[tone=green]:text-[#08673c] data-[tone=red]:bg-[#ffeaed] data-[tone=red]:text-[#a82032]
    max-[820.98px]:min-w-[48px] max-[820.98px]:px-[8px] max-[820.98px]:py-[2px]`

export function Metric({ value, percent = false }: { value: number | null; percent?: boolean }) {
    if (value == null) return <>—</>
    return <span className={metric} data-tone={percent ? value < 80 ? 'red' : 'green' : 'blue'}>
        {numberText(value, percent ? '%' : '')}
    </span>
}

const pagerFlex = 'flex items-center gap-[7px] max-[820.98px]:gap-[4px]'
const pagerButton = `grid h-[37px] min-w-[38px] place-items-center rounded-[9px] border border-(--line) font-[650] [&_svg]:w-[17px]
    [&:not(:disabled):hover]:border-[#8eaddb] [&[aria-current]]:border-[#154a91] [&[aria-current]]:bg-[#154a91] [&[aria-current]]:text-white
    max-[820.98px]:h-[35px] max-[820.98px]:min-w-[32px]`

export function Pager({ page, change, count, unit }: { page: number; change: (n: number) => void; count: number; unit: string }) {
    const last = Math.ceil(count / 10)
    const pages = Array.from({ length: last }, (_, i) => i + 1)
        .filter(n => n === 1 || n === last || Math.abs(n - page) <= 1 || last <= 5)
    return <footer className="flex flex-wrap items-center justify-between gap-[10px] border-t border-t-(--line) px-[.4rem] pt-[.85rem] pb-0 text-[.85rem]
        max-[820.98px]:justify-center max-[820.98px]:px-0">
        <span aria-live="polite">Hiển thị {page * 10 - 9}–{Math.min(count, page * 10)} trong {count} {unit}</span>
        {last > 1 && <nav aria-label="Phân trang" className={pagerFlex}>
            <button disabled={page === 1} aria-label="Trang trước" onClick={() => change(page - 1)} className={pagerButton}><ChevronLeft /></button>
            {pages.map((n, i) => <span key={n} className={pagerFlex}>
                {n > pages[i - 1] + 1 && <span className={pagerFlex}>…</span>}
                <button aria-label={'Trang ' + n} aria-current={n === page ? 'page' : undefined} onClick={() => change(n)} className={pagerButton}>{n}</button>
            </span>)}
            <button disabled={page === last} aria-label="Trang sau" onClick={() => change(page + 1)} className={pagerButton}><ChevronRight /></button>
        </nav>}
    </footer>
}
