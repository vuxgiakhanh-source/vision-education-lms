// Run with local Next on port 5173. Only the UI runs here, API permissions are tested in test_admin.py.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

const site = 'http://localhost:5173'

async function check(browser, role, path, width) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    const profile = { id: 3, role, full_name: 'Minh Anh', is_active: true, must_change_password: false }
    const token = 'test.' + Buffer.from(JSON.stringify({ id: profile.id })).toString('base64url') + '.test'
    await page.addInitScript(value => localStorage.setItem('access_token', value), token)
    const finance = []
    await page.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin === site) return route.continue()
        if (url.pathname.startsWith('/teacher/finance')) finance.push(url.pathname)
        if (url.pathname === '/me') return route.fulfill({ json: profile })
        return route.abort()
    })
    try {
        // A neutral history entry lets us verify that Back skips the refused page.
        await page.route(site + '/history-start', route => route.fulfill({ contentType: 'text/html', body: 'Start' }))
        await page.goto(site + '/history-start')
        const ledger = role === 'teacher'
            ? page.waitForRequest(request => new URL(request.url()).pathname === '/teacher/finance')
            : null
        await page.goto(site + path)
        await page.waitForURL(url => url.pathname === '/teacher-finance')
        if (role === 'teacher') {
            await ledger
            await page.locator('a[href="/teacher-finance"]').first().waitFor({ state: 'attached' })
            return
        }
        await page.getByRole('heading', { name: 'Không có quyền truy cập' }).waitFor()
        assert.ok(await page.getByRole('button', { name: 'Đăng xuất' }).isVisible())
        const home = page.getByRole('link', { name: 'Về trang chủ' })
        assert.equal(await home.getAttribute('href'), '/teacher-dashboard')
        await home.click()
        await page.waitForURL(site + '/teacher-dashboard')
        await page.locator('a[href="/teacher-schedule"]').first().waitFor({ state: 'attached' })
        assert.equal(await page.locator('a[href^="/teacher-finance"]').count(), 0)
        assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), token)
        assert.deepEqual(finance, [])
        await page.goBack({ waitUntil: 'commit' })
        assert.equal(new URL(page.url()).pathname, '/history-start')
    } finally {
        console.log(role, path, width, page.url(), finance.length)
        await page.close()
    }
}

async function run() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        await check(browser, 'teaching_assistant', '/teacher-reports', 360)
        await check(browser, 'teaching_assistant', '/teacher-finance?unpaid=2026-12', 1366)
        await check(browser, 'teacher', '/teacher-reports', 1366)
    } finally {
        await browser.close()
    }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
