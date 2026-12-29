const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const site = 'http://localhost:' + (process.env.TEST_PORT || '5173')

async function main() {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
    try {
        const page = await browser.newPage()
        page.setDefaultTimeout(12000)
        const token = 'test.' + Buffer.from('{"id":3}').toString('base64url') + '.test'
        await page.addInitScript(value => localStorage.setItem('access_token', value), token)
        const saved = []
        await page.route('**/*', route => {
            const req = route.request()
            const url = new URL(req.url())
            if (url.origin === site) return route.continue()
            if (url.pathname === '/me')
                return route.fulfill({ json: { id: 3, role: 'admin', full_name: 'Admin', is_active: true, must_change_password: false } })
            if (url.pathname.endsWith('/access'))
                return route.fulfill({ json: { root: true, manage: true, name: 'Admin' } })
            if (url.pathname === '/admin/accounts') {
                if (req.method() === 'POST') {
                    saved.push(req.postDataJSON().phone)
                    return route.fulfill({ json: { id: 15 } })
                }
                return route.fulfill({ json: [] })
            }
            return route.abort()
        })
        await page.goto(site + '/admin/accounts')
        await page.getByRole('button', { name: 'Tạo tài khoản' }).click()
        await page.locator('input[name=name]').fill('Minh Anh')
        await page.locator('select[name=role]').selectOption('student')
        const phone = page.locator('input[name=phone]')
        const number = '0831234567'
        await phone.pressSequentially(number)
        assert.equal(await phone.inputValue(), number)
        await phone.pressSequentially('8')
        assert.equal(await phone.inputValue(), number + '8')
        const save = page.getByRole('button', { name: 'Lưu tài khoản' })
        await save.click()
        await page.getByText(/Nhập họ tên và số điện thoại/).waitFor()
        assert.deepEqual(saved, [])
        for (const input of [number, '083 123 4567', '+84831234567', '(+84) 831 234 567']) {
            await phone.fill('')
            await phone.focus()
            await page.keyboard.insertText(input)
            assert.equal(await phone.inputValue(), number)
        }
        await page.locator('input[name=school]').fill('THPT Minh Anh')
        await page.locator('select[name=grade]').selectOption('10')
        const posted = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/admin/accounts'))
        await save.click()
        const person = (await posted).postDataJSON()
        assert.equal(person.phone, number)
        assert.equal(person.school, 'THPT Minh Anh')
        assert.equal(person.grade, 10)
        console.log('Account phone checks passed')
    } finally {
        await browser.close()
    }
}
main().catch(err => { console.error(err); process.exitCode = 1 })
