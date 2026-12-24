const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

// Nạp accessToken.ts với api giả: mỗi ca quyết định /auth/refresh trả gì.
function load(refresh) {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/auth/session/accessToken.ts'), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText
    const store = new Map()
    const localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key),
    }
    const window = Object.assign(new EventTarget(), { localStorage })
    const api = { post: refresh }
    const axios = { isAxiosError: error => Boolean(error && error.isAxiosError) }
    const mod = {}
    const requireStub = name => (name === 'axios' ? axios : { api })
    new Function('exports', 'require', 'window', 'localStorage', 'atob', code)(
        mod, requireStub, window, localStorage, value => Buffer.from(value, 'base64').toString('binary'),
    )
    return { mod, store }
}

const token = id => `h.${Buffer.from(JSON.stringify({ id })).toString('base64url')}.s`
const httpError = status => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } })
const networkError = () => Object.assign(new Error('Network Error'), { isAxiosError: true })

test('lỗi mạng, quá giờ và 5xx khi làm mới phiên ném lỗi tạm thời, không đánh dấu đăng xuất', async () => {
    for (const error of [networkError(), httpError(500), httpError(502), httpError(408), httpError(429)]) {
        const { mod, store } = load(() => Promise.reject(error))
        store.set('access_token', token(7))
        await assert.rejects(mod.refreshAccessToken(token(7)), mod.RefreshUnavailableError)
        assert.equal(store.get('lms-explicit-logout'), undefined)
        assert.equal(store.get('access_token'), token(7))
    }
})

test('401 và 403 khi làm mới phiên trả null để người gọi đưa về đăng nhập', async () => {
    for (const status of [401, 403]) {
        const { mod } = load(() => Promise.reject(httpError(status)))
        assert.equal(await mod.refreshAccessToken(null), null)
    }
})

test('làm mới thành công lưu token mới của cùng tài khoản', async () => {
    const { mod, store } = load(() => Promise.resolve({ data: { access_token: token(7) } }))
    store.set('access_token', 'old')
    assert.equal(await mod.refreshAccessToken('old'), null) // token cũ không đọc được id: không nhận token khác người
    store.set('access_token', token(7))
    const fresh = token(7).replace('.s', '.t')
    const second = load(() => Promise.resolve({ data: { access_token: fresh } }))
    second.store.set('access_token', token(7))
    assert.equal(await second.mod.refreshAccessToken(token(7)), fresh)
    assert.equal(second.store.get('access_token'), fresh)
})
