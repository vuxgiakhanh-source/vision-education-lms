import { RotateCcw } from 'lucide-react'

/** Nút tải lại đi sau câu báo lỗi. */
export function RetryButton({ onClick, disabled, children = 'Thử lại' }: {
    onClick: () => void
    disabled?: boolean
    children?: string
}) {
    return (
        <button type="button" onClick={onClick} disabled={disabled}
            className="ml-1 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[.6rem] border border-[#b9cff0] bg-white px-2.5 py-1 align-middle
                text-[.82rem] leading-none font-[650] whitespace-nowrap text-[#1a5095] no-underline hover:bg-[#edf4ff]
                focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#80acf1] disabled:cursor-default disabled:opacity-50">
            <RotateCcw size={14} aria-hidden="true" />{children}
        </button>
    )
}
