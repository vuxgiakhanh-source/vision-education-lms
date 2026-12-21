import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

type Field = {
    title: string
    label: string
    initial?: string
    maxLength?: number
    max?: number
    optional?: boolean
    danger?: boolean
    confirmation?: boolean
    submit: string
}

export function useInputDialog() {
    const [field, setField] = useState<Field>()
    const modal = useRef<HTMLDialogElement>(null)
    const resolve = useRef<(value: string | null) => void>(undefined)
    function ask(options: Field) {
        if (resolve.current) return Promise.resolve(null)
        return new Promise<string | null>(done => {
            resolve.current = done
            setField(options)
        })
    }
    function finish(value: string | null) {
        modal.current?.close()
        resolve.current?.(value)
        resolve.current = undefined
        setField(undefined)
    }
    useEffect(() => {
        if (!field) return
        const dialog = modal.current!
        dialog.showModal()
        dialog.querySelector('input')?.focus()
        return () => dialog.close()
    }, [field])
    useEffect(() => () => { resolve.current?.(null) }, [])

    async function confirmAction(label: string, submit: string, danger = false) {
        return await ask({ title: 'Xác nhận', label, submit, danger, confirmation: true }) !== null
    }
    const inputDialog = field && createPortal(<dialog ref={modal} aria-label={field.title}
        className="m-auto w-[min(28rem,94vw)] rounded-2xl border border-blue-100 bg-white p-5 text-[#142d52] shadow-xl backdrop:bg-slate-950/40"
        onCancel={event => { event.preventDefault(); event.stopPropagation(); finish(null) }}>
        <form className="grid gap-5" onSubmit={event => {
            event.preventDefault()
            event.stopPropagation()
            if (field.confirmation) return finish('yes')
            const value = String(new FormData(event.currentTarget).get('value')).trim()
            if (field.optional || value) finish(value)
        }}>
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">{field.title}</h2>
                <button type="button" aria-label="Đóng" className="grid size-11 place-items-center rounded-xl hover:bg-blue-50" onClick={() => finish(null)}><X size={19} /></button>
            </div>
            {field.confirmation ? <p>{field.label}</p> : <label className="grid gap-2 text-sm font-semibold">{field.label}
                <input className="min-h-11 min-w-0 rounded-xl border border-blue-200 px-3 text-base font-normal focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    name="value" defaultValue={field.initial} required={!field.optional}
                    type={field.max ? 'number' : 'text'} min={field.max ? 1 : undefined} max={field.max}
                    pattern={field.max || field.optional ? undefined : '.*\\S.*'} maxLength={field.maxLength} />
            </label>}
            <div className="flex flex-wrap justify-end gap-2 font-semibold">
                <button type="button" className="min-h-11 rounded-xl border border-blue-100 px-4" onClick={() => finish(null)}>Quay lại</button>
                <button className={`min-h-11 rounded-xl px-4 text-white ${field.danger ? 'bg-red-700' : 'bg-blue-700'}`}>{field.submit}</button>
            </div>
        </form>
    </dialog>, document.body)
    return { ask, confirmAction, inputDialog }
}
