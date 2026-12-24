import { dialogClose, dialogFooter, dialogHead, dialogIcon, dialogTitle, primaryButton, secondaryButton } from './buttonClasses'

// Nét vẽ của CircleHelp và X trong lucide, vì hộp này dựng ngoài cây React.
const svg = (paths: string) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>'

// Hooks and event handlers share this dialog, including guards outside the React tree.
let pending = false
export function confirmDialog(message: string, action = 'Tiếp tục'): Promise<boolean> {
    if (pending) return Promise.resolve(false)
    const dialog = document.createElement('dialog')
    dialog.className = 'm-auto w-[min(28rem,94vw)] rounded-2xl border border-blue-100 bg-white p-6 text-[#142d52] shadow-xl backdrop:bg-slate-950/40'
    dialog.setAttribute('aria-label', 'Xác nhận')
    const head = document.createElement('header')
    head.className = dialogHead
    const icon = document.createElement('span')
    icon.className = dialogIcon
    icon.innerHTML = svg('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>')
    const title = document.createElement('h2')
    title.className = dialogTitle + ' flex-1'
    title.textContent = 'Xác nhận'
    const close = document.createElement('button')
    close.type = 'button'
    close.className = dialogClose
    close.setAttribute('aria-label', 'Đóng')
    close.innerHTML = svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>')
    close.onclick = () => dialog.close()
    head.append(icon, title, close)
    const body = document.createElement('p')
    body.className = 'my-5 text-base leading-relaxed'
    body.textContent = message
    const actions = document.createElement('div')
    actions.className = dialogFooter
    const back = document.createElement('button')
    back.type = 'button'
    back.className = secondaryButton
    back.textContent = 'Quay lại'
    back.onclick = () => dialog.close()
    const submit = document.createElement('button')
    submit.type = 'button'
    submit.className = primaryButton
    submit.textContent = action
    submit.onclick = () => dialog.close('yes')
    actions.append(back, submit)
    dialog.append(head, body, actions)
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
