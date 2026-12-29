// Chỉ nhận thông báo đẩy, không lưu trang hay dữ liệu ngoại tuyến.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

// Chỉ mở đường dẫn trong LMS.
function localPath(href) {
    try {
        const url = new URL(href, self.location.origin)
        return url.origin === self.location.origin ? url.pathname + url.search + url.hash : '/'
    } catch {
        return '/'
    }
}

// Android đã hiện logo của ứng dụng nên ảnh kèm làm logo lặp lại. Bỏ hẳn ảnh thì Chrome tự vẽ một ô chữ cái
// thay vào, vì vậy dùng ảnh trong suốt.
const noticeIcon = /Android/.test(self.navigator.userAgent) ? '/ve-blank-96.png' : '/ve-icon-192.png'

self.addEventListener('push', event => {
    let notice = {}
    try {
        notice = event.data.json()
    } catch {
        // iPhone bắt buộc mỗi lần đẩy phải hiện một thông báo, kể cả khi không đọc được nội dung.
    }
    const shown = self.registration.showNotification(notice.title || 'Vision Education', {
        body: notice.body || '',
        icon: noticeIcon,
        // Android tô một màu theo phần không trong suốt để hiện trên thanh trạng thái.
        badge: '/ve-badge-96.png',
        lang: 'vi',
        // Mỗi tin một thẻ riêng: Samsung đếm số thẻ còn trên thanh thông báo để hiện số ở biểu tượng.
        tag: notice.id ? 'notice-' + notice.id : undefined,
        data: { id: notice.id, href: localPath(notice.href || '/') },
    })
    const badge = 'setAppBadge' in self.navigator && Number.isInteger(notice.unread)
        ? self.navigator.setAppBadge(notice.unread).catch(() => {})
        : undefined
    event.waitUntil(Promise.all([shown, badge]))
})

self.addEventListener('notificationclick', event => {
    event.notification.close()
    const { id, href } = event.notification.data || {}
    event.waitUntil((async () => {
        if (href === '/admin/security' || href === '/admin/monitor#alerts') {
            // Không điều hướng một tab đang làm bài hoặc đang nhập liệu.
            await self.clients.openWindow(href)
            return
        }
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        const open = windows.find(client => client.focused) || windows[0]
        if (open) {
            // Trang đang mở tự quyết định có chuyển trang không, để không ngắt bài thi đang làm.
            open.postMessage({ type: 'open-notice', id, href })
            await open.focus()
            return
        }
        const url = new URL(href || '/', self.location.origin)
        if (id) url.searchParams.set('notice', id)
        await self.clients.openWindow(url.href)
    })())
})
