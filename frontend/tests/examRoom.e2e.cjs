// Chạy từ test_mobile_pdf_lobby_browser với tài khoản tạm trong MySQL test.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const token = require('node:fs').readFileSync(0, 'utf8').trim()

async function run() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        const page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })
        page.setDefaultTimeout(45000)
        await page.addInitScript(value => localStorage.setItem('access_token', value), token)
        await page.route('**/*', route => {
            const url = new URL(route.request().url())
            if (url.origin === 'http://localhost:5173') return route.continue()
            if (url.origin !== 'http://localhost:8000') return route.abort()
            return route.continue({ url: 'http://127.0.0.1:33921' + url.pathname + url.search })
        })
        const button = name => page.getByRole('button', { name, exact: true })
        await page.goto('http://localhost:5173/student-exams')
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
        await page.getByText('B', { exact: true }).first().tap()
        await page.locator('canvas:visible').first().waitFor({ timeout: 10000 })
        assert.ok(await page.locator('input[type=radio]').nth(1).isChecked())
        await page.context().setOffline(false)
        await button('Câu tiếp theo').tap()
        for (let i = 0; i < 4; i++) await page.getByText(i % 2 ? 'Sai' : 'Đúng', { exact: true }).nth(i).tap()
        await button('Câu tiếp theo').tap()
        await page.locator('input[type=text]:visible').last().fill('3,5')
        await button('Nộp bài').click()
        await page.getByText('Xác nhận nộp', { exact: true }).click()
        await page.getByText('Điểm 1,75/1,75', { exact: true }).waitFor()
    } finally {
        await browser.close()
    }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
