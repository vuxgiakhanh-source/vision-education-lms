'use client'

import { useEffect } from 'react'

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

function feedback(field: Field) {
    const state = field.validity
    if (state.customError) return field.validationMessage
    if (state.badInput) return 'Giá trị chưa đúng định dạng.'
    if (state.valueMissing) {
        if (field.type === 'file') return 'Vui lòng chọn tệp.'
        if (field instanceof HTMLSelectElement || ['checkbox', 'radio'].includes(field.type))
            return 'Vui lòng chọn một lựa chọn.'
        return 'Vui lòng điền thông tin này.'
    }
    if (field instanceof HTMLInputElement) {
        if (state.rangeUnderflow) return 'Giá trị tối thiểu là ' + field.min + '.'
        if (state.rangeOverflow) return 'Giá trị tối đa là ' + field.max + '.'
        if (field.type === 'email') return 'Vui lòng nhập địa chỉ email hợp lệ.'
        if (state.patternMismatch && field.title) return field.title
    }
    if (state.tooShort && 'minLength' in field) return 'Cần ít nhất ' + field.minLength + ' ký tự.'
    return 'Vui lòng kiểm tra lại định dạng.'
}

export function FormValidation() {
    useEffect(() => {
        let active: Field | undefined
        let previous: string | null = null
        let reporting = false
        const tip = document.createElement('div')
        tip.id = 'vision-field-error'
        tip.setAttribute('role', 'alert')
        tip.style.cssText = 'position:fixed;z-index:2147483646;box-sizing:border-box;width:max-content;max-width:min(300px,92vw);padding:8px 12px;border:1px solid #fecaca;border-radius:10px;background:#fff1f2;color:#991b1b;box-shadow:0 4px 16px #182e561c;font:600 14px/1.45 var(--font-plus-jakarta-sans),sans-serif;overflow-wrap:anywhere;pointer-events:none'
        function clear() {
            if (active) {
                if (previous === null) active.removeAttribute('aria-describedby')
                else active.setAttribute('aria-describedby', previous)
            }
            active = undefined
            tip.remove()
        }
        function invalid(event: Event) {
            const field = event.target
            if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return
            event.preventDefault()
            if (reporting || !field.isConnected) return
            reporting = true
            queueMicrotask(() => { reporting = false })
            clear()
            field.focus()
            active = field
            previous = field.getAttribute('aria-describedby')
            field.setAttribute('aria-describedby', [previous, tip.id].filter(Boolean).join(' '))
            tip.textContent = feedback(field)
            ;(field.closest('dialog[open]') ?? document.body).append(tip)
            const rect = field.getBoundingClientRect()
            const y = rect.bottom + 6 + tip.offsetHeight < innerHeight ? rect.bottom + 6 : rect.top - tip.offsetHeight - 6
            tip.style.top = Math.max(6, Math.min(y, innerHeight - tip.offsetHeight - 6)) + 'px'
            tip.style.left = Math.max(6, Math.min(rect.left, innerWidth - tip.offsetWidth - 6)) + 'px'
        }
        const controller = new AbortController()
        const options = { capture: true, signal: controller.signal }
        document.addEventListener('invalid', invalid, options)
        for (const type of ['input', 'change', 'pointerdown', 'focusout', 'close', 'scroll', 'resize'])
            window.addEventListener(type, clear, options)
        return () => {
            controller.abort()
            clear()
        }
    }, [])
    return null
}
