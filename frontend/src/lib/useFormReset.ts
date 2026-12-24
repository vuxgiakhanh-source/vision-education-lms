import { useEffect, useRef, type RefObject } from 'react'

/** Form gọi reset() thì ô tự vẽ cũng phải xóa phần đang hiển thị. */
export function useFormReset(field: RefObject<HTMLInputElement | null>, onReset: () => void) {
    const latest = useRef(onReset)
    useEffect(() => { latest.current = onReset })
    useEffect(() => {
        const form = field.current?.form
        if (!form) return
        const reset = () => latest.current()
        form.addEventListener('reset', reset)
        return () => form.removeEventListener('reset', reset)
    }, [field])
}
