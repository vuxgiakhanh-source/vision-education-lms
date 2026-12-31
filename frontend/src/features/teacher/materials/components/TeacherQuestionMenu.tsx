import { Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const item = 'flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-[.55rem] px-3 text-left font-semibold text-[#17375e] hover:bg-[#eef4fd] focus-visible:outline-2 focus-visible:outline-[#0a57d0] disabled:cursor-default disabled:opacity-50'

/** Nút "…" của một câu: Chỉnh sửa, Sao chép, Xóa. Bảng chọn nổi trên cùng nên không bị khung cuộn cắt. */
export function TeacherQuestionMenu({ disabled, deleting, edit, copy, remove }: {
    disabled: boolean
    deleting: boolean
    edit: () => void
    copy: () => void
    remove: () => void
}) {
    const trigger = useRef<HTMLButtonElement>(null)
    const menu = useRef<HTMLDivElement>(null)
    // Bấm lại nút khi bảng đang mở: trình duyệt đóng bảng trước, lần bấm đó không được mở lại.
    const wasOpen = useRef(false)
    const [place, setPlace] = useState<{ top: number; right: number }>()
    useEffect(() => {
        if (!place) return
        const element = menu.current!
        element.showPopover()
        element.querySelector('button')?.focus()
        const hide = () => setPlace(undefined)
        // Trang còn trôi nốt sau khi chạm thì chưa đóng, chỉ đóng khi nút đã rời chỗ thật.
        const start = trigger.current!.getBoundingClientRect().top
        const moved = () => {
            if (Math.abs(trigger.current!.getBoundingClientRect().top - start) > 24) hide()
        }
        window.addEventListener('scroll', moved, true)
        window.addEventListener('resize', hide)
        return () => {
            window.removeEventListener('scroll', moved, true)
            window.removeEventListener('resize', hide)
        }
    }, [place])
    function run(action: () => void) {
        setPlace(undefined)
        trigger.current?.focus()
        action()
    }
    const actions = [
        { name: 'Chỉnh sửa', Icon: Pencil, action: edit, off: disabled },
        { name: 'Sao chép', Icon: Copy, action: copy, off: false },
        { name: 'Xóa', Icon: Trash2, action: remove, off: disabled || deleting },
    ]
    return <>
        <button ref={trigger} type="button" title="Thao tác khác" aria-label="Thao tác khác" aria-haspopup="true"
            aria-expanded={!!place} onPointerDown={() => { wasOpen.current = !!place }} onClick={event => {
                const closing = wasOpen.current
                wasOpen.current = false
                if (closing) {
                    setPlace(undefined)
                    return
                }
                const box = event.currentTarget.getBoundingClientRect()
                // Gần đáy màn hình thì mở lên trên.
                setPlace({
                    top: box.bottom + 150 > window.innerHeight ? box.top - 142 : box.bottom + 4,
                    right: document.documentElement.clientWidth - box.right,
                })
            }}>
            <Ellipsis />
        </button>
        {place && createPortal(<div ref={menu} popover="auto" role="group" aria-label="Thao tác với câu hỏi" style={{ top: place.top, right: place.right }}
            onToggle={event => { if (event.newState === 'closed') setPlace(undefined) }}
            className="fixed inset-auto m-0 w-44 rounded-[.8rem] border border-[#d5e2f3] bg-white p-1.5 text-[.9rem] shadow-[0_10px_25px_#13366d2e]">
            {actions.map(({ name, Icon, action, off }) => <button key={name} type="button" disabled={off} onClick={() => run(action)}
                className={name === 'Xóa' ? `${item} text-[#af2c3b]!` : item}>
                <Icon size={17} aria-hidden="true" />{name}
            </button>)}
        </div>, document.body)}
    </>
}
