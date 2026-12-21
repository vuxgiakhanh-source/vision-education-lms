import { confirmDialog } from '../../../../../components/confirmDialog'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/**
 * Khi `active`, hỏi lại trước khi rời trang: đóng tab, tải lại, và mọi liên kết trong ứng dụng (đường dẫn, nút Quay
 * lại, menu bên) trước khi Next.js chuyển trang.
 */
export function useConfirmLeave(active: boolean, message: string) {
    const router = useRouter()
    useEffect(() => {
        if (!active) return
        const warnBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        const confirmLeave = async (event: MouseEvent) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const link = event.target instanceof Element ? event.target.closest('a[href]') : null
            if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return
            const next = new URL(link.href, window.location.href)
            if (next.origin !== window.location.origin) return
            if (next.pathname === window.location.pathname && next.search === window.location.search) return
            event.preventDefault()
            event.stopPropagation()
            const from = window.location.href
            if (await confirmDialog(message, 'Rời trang') && window.location.href === from && link.isConnected) {
                router.push(next.href)
            }
        }
        window.addEventListener('beforeunload', warnBeforeUnload)
        document.addEventListener('click', confirmLeave, true)
        return () => {
            window.removeEventListener('beforeunload', warnBeforeUnload)
            document.removeEventListener('click', confirmLeave, true)
        }
    }, [active, message, router])
}
