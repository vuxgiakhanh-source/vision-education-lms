const channelName = 'vision-teacher-schedule'

export function notifyScheduleChange() {
    // Only invalidate other tabs. Each tab fetches its own authenticated data.
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(channelName)
    channel.postMessage('changed')
    channel.close()
}

export function subscribeScheduleChanges(invalidate: () => void) {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName)
    channel?.addEventListener('message', invalidate)
    return () => channel?.close()
}
