import { CloudUpload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useFormReset } from '../lib/useFormReset'

/** Ô chọn tệp: bấm hoặc kéo thả vào khung. Vẫn là input file thật nên form và kiểm tra bắt buộc chạy như thường. */
export function FileInput({ name, label, accept, hint, multiple, required, disabled, describedBy }: {
    name: string
    label: string
    accept?: string
    hint?: string
    multiple?: boolean
    required?: boolean
    disabled?: boolean
    describedBy?: string
}) {
    const field = useRef<HTMLInputElement>(null)
    const [chosen, setChosen] = useState<string[]>([])
    useFormReset(field, () => setChosen([]))
    return (
        <span className="relative flex! min-w-0 items-center gap-3 rounded-xl border border-dashed border-[#a9c4ea] bg-[#f7faff] px-3 py-2.5 text-[#234e89]
            hover:border-[#5c8fe0] hover:bg-[#edf4ff] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#80acf1] has-disabled:opacity-60">
            <span className="grid! size-9 flex-none place-items-center rounded-[.65rem] bg-[#e2edfd]"><CloudUpload size={19} aria-hidden="true" /></span>
            <span className="grid! min-w-0 gap-0.5">
                <b className="truncate text-[.9rem] font-bold">
                    {!chosen.length ? `Chọn tệp hoặc kéo thả vào đây` : chosen.length === 1 ? chosen[0] : `Đã chọn ${chosen.length} tệp`}
                </b>
                <small className="line-clamp-2 text-[.78rem] font-medium wrap-anywhere text-[#526885]">
                    {chosen.length > 1 ? chosen.join(', ') : chosen.length ? 'Bấm để chọn tệp khác' : hint}
                </small>
            </span>
            <input ref={field} type="file" name={name} aria-label={label} aria-describedby={describedBy} accept={accept}
                multiple={multiple} required={required} disabled={disabled}
                className="absolute! inset-0! m-0! h-full! min-h-0! w-full! cursor-pointer border-0! p-0! opacity-0! file:h-full file:cursor-pointer disabled:cursor-default"
                onChange={event => setChosen(Array.from(event.target.files ?? [], file => file.name))} />
        </span>
    )
}
