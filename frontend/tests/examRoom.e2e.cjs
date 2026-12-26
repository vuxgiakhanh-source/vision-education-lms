// Chạy từ test_mobile_pdf_lobby_browser với tài khoản tạm trong MySQL test.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const token = require('node:fs').readFileSync(0, 'utf8').trim()

async function run() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        const page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })
        page.setDefaultTimeout(45000)
        const expiry = process.argv[2] === 'expiry'
        if (!expiry) await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }))
        await page.addInitScript(value => {
            if (location.pathname === '/student-exams') localStorage.setItem('access_token', value)
        }, token)
        await page.route('**/*', route => {
            const url = new URL(route.request().url())
            if (url.origin === 'http://localhost:5173') return route.continue()
            if (url.origin !== 'http://localhost:8000') return route.abort()
            return route.continue({ url: 'http://127.0.0.1:33921' + url.pathname + url.search })
        })
        const button = name => page.getByRole('button', { name, exact: true })
        await page.goto('http://localhost:5173/student-exams')
        if (expiry) {
            await button('Vào thi').tap()
            await page.getByText('B', { exact: true }).first().tap()
            await page.getByText('Chờ đồng bộ', { exact: true }).waitFor()
            await page.setViewportSize({ width: 1366, height: 900 })
            const draft = page.getByRole('status').filter({ hasText: 'Đã lưu tạm' })
            await draft.waitFor()
            assert.equal(await draft.getAttribute('data-confirmed'), null)
            await page.setViewportSize({ width: 360, height: 800 })
            await page.getByText('Chờ đồng bộ', { exact: true }).waitFor()
            await page.evaluate(() => window.dispatchEvent(new Event('offline')))
            await page.getByText('Chưa đồng bộ, đừng đóng trang', { exact: true }).waitFor()
            const versions = []
            page.on('request', request => {
                if (request.url().endsWith('/answers')) versions.push(request.postDataJSON().base_version)
            })
            const settled = page.waitForRequest(r => r.url().includes('/review?'), { timeout: 5000 })
            // Advance only the client clock. Server still accepts the last save.
            await page.evaluate(() => {
                const now = Date.now
                Date.now = () => now() + 86_400_000
                window.dispatchEvent(new Event('offline'))
                document.dispatchEvent(new Event('visibilitychange'))
            })
            await settled
            assert.deepEqual(versions, [0])
            return
        }
        const preload = page.waitForResponse(r => r.url().endsWith('/lobby/pdf') && r.status() === 200)
        await button('Vào phòng chờ').click()
        await (await preload).finished()
        const start = button('Bắt đầu làm bài')
        assert.ok(await start.isDisabled())
        assert.equal(await page.locator('canvas').count(), 0)
        const response = page.waitForResponse(r => r.url().endsWith('/start') && r.status() === 200)
        await start.tap()
        assert.ok((await (await response).json()).lobby_pdf_key)
        await page.context().setOffline(true)
        await page.locator('canvas:visible').first().waitFor({ timeout: 10000 })
        const menu = page.getByRole('navigation', { name: 'Menu học sinh' })
        assert.equal(await menu.count(), 0)
        await button('Trả lời').tap()
        await page.getByText('B', { exact: true }).first().tap()
        await button('Về đề').tap()
        assert.ok(await button('Trả lời').evaluate(el => el.getBoundingClientRect().top < innerHeight))
        assert.ok(await page.locator('input[type=radio]').nth(1).isChecked())
        const saved = () => page.waitForResponse(r => r.url().endsWith('/answers') &&
            r.request().method() === 'PUT' && r.status() === 200, { timeout: 5000 })
        // A different device changes the password while this attempt is offline.
        const other = await browser.newContext()
        try {
            const changed = await other.request.put('http://127.0.0.1:33921/change-password', {
                headers: { Authorization: 'Bearer ' + token },
                data: { current_password: 'exam-test-initial', new_password: 'exam-test-replaced' },
            })
            assert.equal(changed.status(), 200)
        } finally {
            await other.close()
        }
        const revoked = page.waitForResponse(r => r.url().endsWith('/activity/pulse') && r.status() === 401)
        const reconnect = saved()
        await page.context().setOffline(false)
        await (await reconnect).finished()
        await revoked
        await button('Câu tiếp theo').tap()
        for (let i = 0; i < 4; i++) await page.getByText(i % 2 ? 'Sai' : 'Đúng', { exact: true }).nth(i).tap()
        await button('Câu tiếp theo').tap()
        await page.locator('input[type=text]:visible').last().fill('3,5')
        // The last edit must leave before the next 15-second autosave, without submitting.
        const leaving = saved()
        await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
        const finalSave = await leaving
        assert.equal(Object.keys(finalSave.request().postDataJSON().answers).length, 3)
        await finalSave.finished()
        await button('Nộp bài').click()
        await page.getByText('Xác nhận nộp', { exact: true }).click()
        await page.getByText('Điểm 1,75/1,75', { exact: true }).waitFor()
        await page.getByRole('heading', { level: 1, name: 'Phòng thi ảo', exact: true }).waitFor()
        await menu.waitFor()
        await button('Về danh sách').click()
        await page.waitForURL('**/login')
        assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), null)
    } finally {
        await browser.close()
    }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
