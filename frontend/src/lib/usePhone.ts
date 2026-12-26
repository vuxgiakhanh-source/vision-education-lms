import { useSyncExternalStore } from 'react'

// Cùng mốc với lớp max-sm của Tailwind (dưới 40rem).
const phoneQuery = '(width < 40rem)'

function subscribe(onChange: () => void) {
    const media = window.matchMedia(phoneQuery)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
}

/** Màn hẹp cỡ điện thoại. Dùng khi bố cục điện thoại khác hẳn, không chỉ khác lớp Tailwind. */
export function usePhone() {
    return useSyncExternalStore(subscribe, () => window.matchMedia(phoneQuery).matches, () => false)
}
