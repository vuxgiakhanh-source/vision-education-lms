// Local Next on port 5173 with mocked API responses.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const site = 'http://localhost:5173'

async function check(browser, role, locale, width) {
    const page = await browser.newPage({ locale, viewport: { width, height: 800 } })
    page.setDefaultTimeout(4500)
    const root = role === 'admin'
    const profile = { id: 3, role, full_name: 'Minh Anh', is_active: true, must_change_password: false }
    const token = 'test.' + Buffer.from(JSON.stringify({ id: profile.id })).toString('base64url') + '.test'
    await page.addInitScript(value => localStorage.setItem('access_token', value), token)
    let permissions = 'granted'
    let revision = 0
    const path = root ? '/admin/journal' : '/teacher/journal'
    await page.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin === site) return route.continue()
        if (url.pathname === '/me') return route.fulfill({ json: profile })
        if (!root && url.pathname === '/changes/stream') {
            return route.fulfill({
                contentType: 'text/event-stream',
                body: 'data: ' + JSON.stringify({ admin_access: String(++revision) }) + '\n\n',
            })
        }
        if (url.pathname.endsWith('/access')) {
            if (permissions === 'offline') return route.fulfill({ status: 500 })
            return route.fulfill({ json: { root, journal: permissions === 'granted', name: 'Minh Anh' } })
        }
        if (url.pathname === path) return route.fulfill({ json: { total: 0, items: [], counts: {} } })
        return route.abort()
    })
    await page.goto(site + (root ? path : '/teacher-journal'))
    const start = page.getByLabel('Từ ngày', { exact: true })
    const end = page.getByLabel('Đến ngày', { exact: true })
    const range = () => page.waitForRequest(req => {
        const url = new URL(req.url())
        return url.pathname === path && url.searchParams.get('start') === '2026-12-03' &&
            url.searchParams.get('end') === '2026-12-23'
    })
    const original = await start.inputValue()
    assert.match(original, /^\d{2}\/\d{2}\/\d{4}$/)
    await start.fill('31/02/2026')
    await page.getByText('Nhập ngày hợp lệ theo DD/MM/YYYY.').waitFor()
    await end.fill('23/12/2026')
    const request = range()
    await start.fill('')
    await start.pressSequentially('03122026')
    await request
    assert.equal(await start.inputValue(), '03/12/2026')
    await page.locator('.journal-date input[type=date]').first().fill('2026-12-17')
    assert.equal(await start.inputValue(), '17/12/2026')
    assert.ok(await start.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.QA_DIR && root) await page.screenshot({ path: process.env.QA_DIR + '/UI08-' + width + '.png' })
    await start.fill('24/12/2026')
    await page.getByText(/Từ ngày phải trước/).waitFor()
    await page.getByRole('button', { name: 'Đặt lại', exact: true }).click()
    assert.equal(await start.inputValue(), original)
    if (!root) {
        await start.fill('04/03/2010')
        permissions = 'offline'
        await page.waitForResponse(r => r.url().endsWith('/teacher/access') && r.status() === 500)
        permissions = 'granted'
        await page.waitForResponse(r => r.url().endsWith('/teacher/access') && r.status() === 200)
        assert.equal(await start.inputValue(), '04/03/2010')
        permissions = 'revoked'
        await page.getByText('Bạn chưa được cấp quyền xem nhật ký.').waitFor()
        assert.equal(await start.count(), 0)
    }
    await page.close()
    console.log(role, locale, width, 'ok')
}

async function main() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        await check(browser, 'admin', 'en-US', 360)
        await check(browser, 'admin', 'vi-VN', 1366)
        await check(browser, 'teaching_assistant', 'en-US', 360)
        await check(browser, 'teacher', 'vi-VN', 1366)
    } finally {
        await browser.close()
    }
}
main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
