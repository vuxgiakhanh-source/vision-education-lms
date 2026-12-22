// Only delay new background connections. Never interrupt a live stream or
// wait indefinitely for an interactive request on a slow network.
let pending: Promise<void> | undefined

export function beforeLiveConnection() {
    return pending
}

export function prioritizeRequest<T>(request: Promise<T>): Promise<T> {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    pending = gate
    function finish() {
        if (pending === gate) pending = undefined
        clearTimeout(timer)
        release()
    }
    const timer = setTimeout(finish, 2000)
    return request.finally(finish)
}
