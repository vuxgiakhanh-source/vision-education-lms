// Hooks and event handlers share this dialog, including guards outside the React tree.
let pending = false
export function confirmDialog(message: string, action = 'Tiếp tục'): Promise<boolean> {
    if (pending) return Promise.resolve(false)
    const dialog = document.createElement('dialog')
    dialog.className = 'm-auto w-[min(28rem,94vw)] rounded-2xl border border-blue-100 bg-white p-6 text-[#142d52] shadow-xl backdrop:bg-slate-950/40'
    dialog.setAttribute('aria-label', 'Xác nhận')
    const title = document.createElement('h2')
    title.className = 'text-lg font-bold'
    title.textContent = 'Xác nhận'
    const body = document.createElement('p')
    body.className = 'my-5 text-base leading-relaxed'
    body.textContent = message
    const actions = document.createElement('div')
    actions.className = 'flex flex-wrap justify-end gap-3 font-semibold'
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'min-h-11 rounded-xl border border-blue-100 px-4'
    back.textContent = 'Quay lại'
    back.onclick = () => dialog.close()
    const submit = document.createElement('button')
    submit.type = 'button'
    submit.className = 'min-h-11 rounded-xl bg-blue-700 px-4 text-white'
    submit.textContent = action
    submit.onclick = () => dialog.close('yes')
    actions.append(back, submit)
    dialog.append(title, body, actions)
    document.body.append(dialog)
    pending = true
    return new Promise(resolve => {
        dialog.onclose = () => {
            pending = false
            dialog.remove()
            resolve(dialog.returnValue === 'yes')
        }
        dialog.showModal()
    })
}
