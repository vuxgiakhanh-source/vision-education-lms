const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const { renderToStaticMarkup } = require('react-dom/server')

function loadComponent(file, mocks) {
    const source = fs.readFileSync(path.join(__dirname, '../src/features', file), 'utf8')
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    })
    const component = {}
    new Function('require', 'exports', outputText)(id => mocks[id] ?? require(id), component)
    return component
}

// Render the actual form with a controlled stream, retaining its dialog across updates.
function mount() {
    const scoreFormClasses = loadComponent('score-forms/scoreFormClasses.ts', {})
    const state = []
    let slot, receive
    const mocks = {
        react: {
            useState(initial) {
                const i = slot++
                if (!(i in state)) state[i] = initial
                return [state[i], value => { state[i] = value }]
            },
            useEffect() {},
            useRef: current => ({ current }),
        },
        'react-dom': { createPortal: child => child },
        '../../../../score-forms/useScoreUpdates': { useScoreUpdates: (_, listener) => { receive = listener } },
        '../../../../score-forms/scoreFormClasses': scoreFormClasses,
        '../../../../score-forms/ScoreEntry': loadComponent('score-forms/ScoreEntry.tsx', {
            './scoreFormClasses': scoreFormClasses,
            '../auth/session/authenticatedApi': {},
        }),
        '../services/teacherScoreFormService': { scoreCorrectionUrl: () => '/score' },
    }
    const component = loadComponent('teacher/classes/grades/components/TeacherScoreForm.tsx', mocks)
    function render() {
        slot = 0
        return component.TeacherScoreForm({ sid: 1, actions: {} })
    }
    render()
    return sheet => {
        receive(sheet)
        return render()
    }
}

const open = {
    items: [{ id: 1, title: 'KT' }], closed: false, version: 1,
    rows: [{ id: 2, name: 'An', present: true, scores: [8] }],
    permissions: { can_add_items: true, can_close: true, can_delete: false, can_edit_scores: true },
}

test('score form actions follow server permissions and attendance', () => {
    const update = mount()
    const html = sheet => renderToStaticMarkup(update(sheet))
    assert.match(html({ ...open, items: [] }), /Tạo phiếu nhập điểm/)
    assert.match(html(open), /Thêm bài.*Chốt phiếu.*Sửa điểm An/)
    assert.doesNotMatch(html(open), /Xóa phiếu|Thao tác phiếu/)
    assert.match(html({ ...open, permissions: { ...open.permissions, can_delete: true } }), /Xóa phiếu/)
    const pending = { id: 3, name: 'Bình', present: false, absent: false, scores: [] }
    assert.match(html({ ...open, rows: [...open.rows, pending] }), /<button disabled=""[^>]*>Chốt phiếu/)
    const closed = { ...open, closed: true, permissions: { can_edit_scores: true } }
    assert.match(html(closed), /Sửa điểm An/)
    assert.doesNotMatch(html(closed), /Thêm bài|Chốt phiếu|Xóa phiếu/)
    assert.doesNotMatch(html({ ...open, permissions: undefined }), /Sửa điểm|Thêm bài|Chốt phiếu|Xóa phiếu/)
})

test('a live closure blocks the assistant’s open score editor', () => {
    const update = mount()
    function findEdit(node) {
        if (Array.isArray(node)) return node.map(findEdit).find(Boolean)
        if (!node?.props) return
        if (node.props['aria-label'] === 'Sửa điểm An HS2') return node
        return findEdit(node.props.children)
    }
    findEdit(update(open)).props.onClick()
    assert.match(renderToStaticMarkup(update(open)), /Lưu điểm/)
    const closed = update({ ...open, closed: true, version: 2, permissions: { can_edit_scores: false } })
    const html = renderToStaticMarkup(closed)
    assert.match(html, /không còn quyền/)
    assert.doesNotMatch(html, /Lưu điểm|Sửa điểm An|<th>Thao tác/)
})

test('cover and swap shortcuts open only the selected session form, without class panels', () => {
    let active = 'attendance'
    let onKeyDown
    const jsx = require('react/jsx-runtime')
    const { TeacherClassDetail } = loadComponent('teacher/classes/components/TeacherClassDetail.tsx', {
        'react/jsx-runtime': {
            ...jsx,
            jsx(type, props, key) {
                if (props.role === 'tablist') onKeyDown = props.onKeyDown
                return jsx.jsx(type, props, key)
            },
        },
        react: {
            useState: initial => initial === 'attendance' ? [active, value => { active = value }] :
                require('react').useState(initial),
        },
        '../../../auth/guards/AuthGuard': { useAuthProfile: () => ({ role: 'teaching_assistant' }) },
        '../../students/components/TeacherStudentPreviewProvider': { useTeacherStudentPreview: () => ({ newStudents: [] }) },
        '../../students/mock/teacherClassStudents.mock': { classStudentPreview: {} },
        '../attendance/components/TeacherLiveClassAttendance': {
            TeacherLiveClassAttendance: ({ active }) => active ? 'Attendance active' : null,
        },
        '../grades/components/TeacherScoreForm': { TeacherScoreForm: ({ sid }) => 'Form ' + sid },
        '../../sessions/components/TeacherSessionDialog': { formatLessonDate: date => date },
        '../../../../lib/date': { formatCenterDateTime: () => '' },
        './teacherClassesPageClasses': loadComponent('teacher/classes/components/teacherClassesPageClasses.ts', {}),
        ...Object.fromEntries([
            '../attendance/components/TeacherClassAttendance', '../attendance/components/TeacherClassAttendanceSchedule',
            '../attendance/mock/teacherClassAttendance.mock', '../files/components/TeacherClassFiles',
            '../files/components/TeacherGradeFiles', '../grades/components/TeacherClassGrades',
            '../reports/components/TeacherClassReport', '../students/components/TeacherClassStudents',
            '../students/components/TeacherOfficialRoster', '../sessions/components/TeacherClassSessions',
            '../sessions/components/TeacherScheduledSessions',
        ].map(id => [id, {}])),
    })
    for (const [duty, id] of [['cover', 42], ['swap', 56]]) {
        const props = { liveOnly: true, added: [], initialAttendance: { duty, id, classId: 3, date: '2026-12-26' } }
        const render = () => renderToStaticMarkup(require('react').createElement(TeacherClassDetail, props))
        active = 'attendance'
        const initial = render()
        assert.match(initial, /Điểm danh.*Phiếu nhập điểm.*Attendance active/)
        assert.doesNotMatch(initial, /Form |Học sinh|Báo cáo|Điểm số|Tài liệu/)
        const press = key => onKeyDown({ key, preventDefault() {}, currentTarget: { querySelectorAll: () => [] } })
        press('ArrowRight')
        const grades = render()
        assert.match(grades, new RegExp('Form ' + id))
        assert.doesNotMatch(grades, /Attendance active|Form 3/)
        press('ArrowLeft')
        assert.equal(render(), initial)
    }
})
