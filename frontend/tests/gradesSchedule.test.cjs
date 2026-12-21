const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function mount(file) {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/teacher/classes', file), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    const state = [], effects = [], requests = []
    let slot
    const versions = { schedule: 0, reports: 0, class_catalog: 0 }
    const mocks = {
        useCallback(fn, deps) {
            const i = slot++
            if (!state[i]?.deps.every((v, j) => Object.is(v, deps[j]))) state[i] = { fn, deps }
            return state[i].fn
        },
        useRef: current => state[slot++] ??= { current },
        isAxiosError: error => !!error.response,
        useState(initial) {
            const i = slot++
            if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
            return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
        },
        useEffect(effect, deps) {
            const i = slot++
            if (effects[i]?.deps.every((v, j) => Object.is(v, deps[j]))) return
            effects[i]?.cleanup?.()
            effects[i] = { deps, cleanup: effect() }
        },
        useLiveRevision: (active, ...topics) => active && topics.map(t => versions[t]).join(),
        getClasses: async () => [1, 2].map(id => ({ id, grade: 12, name: 'A' + versions.class_catalog })),
        lessonOptions: rows => rows.map(row => ({ id: row.id, label: row.date })),
        formatDayMonthYear: date => date,
        getReportWeeks: () => new Promise(resolve => requests.push(resolve)),
        formatCenterDate: () => '2026-12-21',
        getTeacherClassAttendanceSchedule: () => new Promise(resolve => requests.push(resolve)),
        getSessionGrades: async () => ({ current: { students: [] } }),
        getReport: async () => ({ current: { students: [] } }),
    }
    const hooks = {}
    new Function('require', 'exports', code)(() => mocks, hooks)
    function render(active = true) {
        slot = 0
        return hooks.useTeacherReportSelection?.(1, 'A', '2026-12')
            ?? hooks.useTeacherClassGrades({ classId: 1, active, title: 'A' })
    }
    return { render, requests, versions }
}

test('session grades follow schedule changes and ignore stale responses', async () => {
    const { render, requests, versions } = mount('grades/useTeacherClassGrades.ts')
    render().setMode('session')
    render()
    requests[0]({ sessions: [{ id: 1 }, { id: 2 }], defaultSessionId: 1 })
    await Promise.resolve()
    render().setSessionId(2)
    versions.reports++
    render()
    assert.equal(requests.length, 1)
    versions.schedule++
    render()
    requests[1]({ sessions: [{ id: 1 }, { id: 2, date: '2026-12-23' }], defaultSessionId: 1 })
    await Promise.resolve()
    assert.equal(render().sessionId, 2)
    assert.equal(render().schedule.sessions[1].date, '2026-12-23')
    versions.schedule++
    render()
    versions.schedule++
    render()
    requests[3]({ sessions: [{ id: 1 }], defaultSessionId: 1 })
    requests[2]({ sessions: [{ id: 2 }], defaultSessionId: 2 })
    await Promise.resolve()
    assert.equal(render().sessionId, 1)
    versions.schedule++
    render(false)
    assert.equal(requests.length, 4)
    const { sessionRemoved } = render()
    const signal = new AbortController().signal
    const check = status => sessionRemoved({ response: { status } }, 1, signal)
    assert.equal(await check(403), false)
    const unchanged = check(404)
    requests.at(-1)({ sessions: [{ id: 1 }] })
    assert.equal(await unchanged, false)
    const removed = check(404)
    requests.at(-1)({ sessions: [] })
    assert.equal(await removed, true)
    requests[4]({ sessions: [{ id: 1 }] })
    await Promise.resolve()
    assert.equal(render().sessionId, 0)
})

test('report export follows moves, requires reselection after cancellation and refreshes weeks', async () => {
    const { render, requests, versions } = mount('reports/useTeacherReportSelection.ts')
    const resolve = async data => {
        requests.at(-1)(data)
        await new Promise(done => setImmediate(done))
    }
    render().setBySession(true)
    render()
    const first = { id: 1, date: '2026-12-21' }
    await resolve({ sessions: [first, { id: 2, date: '2026-12-22' }] })
    render().setSession(2)
    versions.schedule++
    assert.equal(render().valid, false)
    await resolve({ sessions: [first, { id: 2, date: '2027-01-03' }] })
    assert.equal(render().exportMonth, '2027-01')
    assert.equal(render().exportSession, 2)
    assert.equal(render().valid, true)
    versions.schedule++
    render()
    await resolve({ sessions: [first] })
    assert.equal(render().session, 0)
    assert.equal(render().valid, false)
    render().setSession(1)
    versions.class_catalog++
    assert.equal(render().valid, false)
    await Promise.resolve()
    assert.match(render().caption, /A1/)
    render().chooseClasses([1, 2])
    render()
    await resolve([{ week: 2, first: first.date, last: first.date }])
    assert.equal(render().exportSession, 2)
    versions.schedule++
    render()
    await resolve([])
    assert.equal(render().valid, false)
})
