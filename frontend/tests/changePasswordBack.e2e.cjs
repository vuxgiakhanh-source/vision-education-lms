// Local Next on port 5173, with mocked API responses.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const site = 'http://localhost:5173'

async function check(browser, role, forced, destination, offline = false, failedProfile = false) {
    const page = await browser.newPage({ viewport: { width: role === 'student' ? 360 : 1366, height: 800 } })
    page.setDefaultTimeout(8000)
    const profile = { id: 3, role, full_name: 'Minh Anh', is_active: true, must_change_password: forced }
    const token = 'test.' + Buffer.from(JSON.stringify({ id: profile.id })).toString('base64url') + '.test'
    await page.addInitScript(value => {
        if (location.pathname === '/change-password') localStorage.setItem('access_token', value)
    }, token)
    let logouts = 0
    await page.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin === site) return route.continue()
        if (url.pathname === '/me' && failedProfile) return route.fulfill({ status: 500 })
        if (url.pathname === '/me') return route.fulfill({ json: profile })
        if (url.pathname === '/auth/logout' && route.request().method() === 'POST') {
            logouts++
            return offline ? route.abort() : route.fulfill({ status: 204 })
        }
        return route.abort()
    })
    try {
        await page.goto(site + '/change-password')
        const name = failedProfile ? 'Đăng xuất' : forced ? 'Quay lại đăng nhập' : role === 'student' ? 'Quay lại Cài đặt' : 'Quay lại trang chủ'
        const back = page.getByRole('button', { name })
        await back.waitFor()
        if (process.env.QA_DIR && role === 'student' && !offline) {
            await page.screenshot({ path: process.env.QA_DIR + '/UI07-' + (forced ? 'login' : 'settings') + '.png', fullPage: true })
        }
        await back.click()
        await page.waitForURL(site + destination)
        assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), forced ? null : token)
        assert.equal(logouts, forced ? 1 : 0)
        if (forced) assert.equal(await page.evaluate(() => localStorage.getItem('lms-explicit-logout')), '1')
        console.log(role, destination, offline ? 'logout offline' : 'ok')
    } finally {
        await page.close()
    }
}

async function main() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        await check(browser, 'student', true, '/login')
        await check(browser, 'student', false, '/student-settings')
        await check(browser, 'admin', false, '/admin')
        for (const role of ['teacher', 'teaching_assistant']) await check(browser, role, false, '/teacher-dashboard')
        await check(browser, 'teacher', true, '/login', true)
        await check(browser, 'teacher', true, '/login', false, true)
    } finally {
        await browser.close()
    }
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
