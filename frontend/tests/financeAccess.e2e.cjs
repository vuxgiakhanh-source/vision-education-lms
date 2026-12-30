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

async function checkReceiptRecovery(browser, width) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    page.setDefaultTimeout(7000)
    const profile = { id: 2, role: 'teacher', full_name: 'Minh Anh', is_active: true, must_change_password: false }
    const token = 'test.' + Buffer.from(JSON.stringify({ id: profile.id })).toString('base64url') + '.test'
    await page.addInitScript(value => {
        localStorage.setItem('access_token', value)
        Object.defineProperty(crypto, 'randomUUID', { value: undefined })
    }, token)
    const payments = []
    let offline = false
    await page.route('**/*', route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === site) return route.continue()
        switch (url.pathname) {
            case '/me': return route.fulfill({ json: profile })
            case '/teacher/access': return route.fulfill({ json: { accounts: false, journal: false } })
            case '/teacher/students': return route.fulfill({ json: [] })
            case '/teacher/classes/attendance/monthly-totals':
                return route.fulfill({ json: [{ class_id: 1, class_name: '12A1', grade: 12, present: 3, absent: 1 }] })
            case '/teacher/finance':
                if (offline) return route.fulfill({ status: 500, json: {} })
                return route.fulfill({ json: { receipts: [], charges: [
                    { id: 1, student_id: 4, student: 'Mai', lessons: [], missing: false, amount: 50000, paid: payments.length * 10000 },
                ] } })
            case '/teacher/finance/attendance/receipts':
                payments.push(request.postDataJSON())
                offline = true
                return route.fulfill({ status: 204 })
            default: return route.abort()
        }
    })
    try {
        await page.goto(site + '/teacher-finance')
        const main = page.locator('main').last()
        await main.getByText('75,0%', { exact: true }).waitFor()
        await main.getByText('HS có khoản phải thu', { exact: true }).waitFor({ state: 'attached' })
        await main.getByText('Thu học phí', { exact: true }).click()
        if (width > 1000) await main.getByText('Phóng to', { exact: true }).click()
        const collect = page.getByRole('button', { name: 'Thu tiền Mai' })
        await collect.click()
        await page.locator('input[name=amount]').fill('10000')
        const date = page.getByRole('textbox', { name: 'Ngày thu', exact: true })
        const confirm = page.getByText('Xác nhận thu', { exact: true })
        await date.fill('31/12/1999')
        await confirm.click()
        assert.match(await date.evaluate(input => input.validationMessage), /01\/01\/2000/)
        assert.equal(payments.length, 0)
        await date.fill('01/01/2000')
        assert.equal(await page.locator('input[name=date]').inputValue(), '2000-01-01')
        await confirm.click()
        const error = main.getByRole('alert').filter({ hasText: 'Chưa tải được sổ' })
        await error.waitFor()
        const success = main.getByRole('status').filter({ hasText: 'Phiếu đã lưu' })
        const color = el => getComputedStyle(el).color
        assert.notEqual(await success.evaluate(color), await error.evaluate(color))
        assert.doesNotMatch(await main.innerText(), /(?:^|\s)0 (?:học sinh|₫)/u)
        assert.equal(await main.locator('table').count(), 0)
        assert.equal(await main.getByText('Xuất Excel', { exact: true }).isDisabled(), true)
        offline = false
        await error.getByText('Thử lại').click()
        await main.getByText('40.000 ₫', { exact: true }).first().waitFor()
        await collect.click()
        await page.getByRole('dialog', { name: 'Xác nhận thu học phí' }).waitFor()
        assert.equal(await page.locator('input[name=amount]').inputValue(), '40000')
        await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
        assert.match(await main.innerText(), /40[.]000/)
        assert.equal(payments.length, 1)
        assert.equal(payments[0].previous_paid, 0)
        assert.equal(payments[0].expected, 50000)
        assert.match(payments[0].client_key, /^[a-f0-9-]{36}$/)
        console.log('Receipt recovery', width, 'OK')
    } finally {
        await page.close()
    }
}

async function run() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        await check(browser, 'teaching_assistant', '/teacher-reports', 360)
        await check(browser, 'teaching_assistant', '/teacher-finance?unpaid=2026-12', 1366)
        await check(browser, 'teacher', '/teacher-reports', 1366)
        for (const width of [360, 1366]) await checkReceiptRecovery(browser, width)
    } finally {
        await browser.close()
    }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
