import { dialogFooter, primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { useState } from 'react'
import { Plus, Trash2, Grid3x3 } from 'lucide-react'
import type { Question } from '../services/teacherQuestionService'
import { TeacherBankDialog } from './TeacherBankLayout'
import type { useTeacherFolders } from './TeacherFolders'
import { matchMatrix } from './questionMatrix'
import { answerIssue, formatOf, formats, levels, randomQuestions } from './questionSelection'
import b from './teacherBankClasses'

export function TeacherQuestionMatrixDialog({ questions, folders, grade, apply, close }: {
    questions: Question[]
    folders: ReturnType<typeof useTeacherFolders>
    grade: string
    apply: (ids: string[]) => void
    close: () => void
}) {
    const blank = { branch: '', level: '', format: '', count: '1' }
    const [rows, setRows] = useState([blank])
    const [error, setError] = useState('')
    const candidates = questions.filter(q => (!grade || q.grade === grade) && !answerIssue(q))
        .map(q => ({ q, path: folders.ancestors(q.id, q.grade) }))
    const pools = rows.map(row => candidates.filter(({ q, path }) =>
        (!row.branch || path.includes(row.branch)) && (!row.level || q.level === row.level)
        && (!row.format || row.format === formatOf(q))).map(({ q }) => q))
    const total = rows.reduce((sum, row) => sum + Number(row.count), 0)
    function update(index: number, patch: Partial<typeof blank>) {
        setRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
        setError('')
    }
    return <TeacherBankDialog icon={Grid3x3} wide title="Chọn câu theo ma trận" close={close}>
        <form onSubmit={event => {
            event.preventDefault()
            if (total > 100 || rows.some(row => !Number.isInteger(Number(row.count)) || Number(row.count) < 1)) {
                setError('Mỗi dòng cần ít nhất 1 câu. Tổng không quá 100 câu.')
                return
            }
            const { failed, result } = matchMatrix(rows.map((row, i) => ({
                count: Number(row.count),
                ids: randomQuestions(pools[i], pools[i].length).map(q => q.id),
            })))
            if (failed >= 0) {
                setError(`Dòng ${failed + 1} không đủ câu riêng. Giảm số câu hoặc điều chỉnh các nhóm trùng nhau.`)
                return
            }
            apply(result)
        }}>
            <p className="text-sm text-slate-600">{grade ? 'Khối ' + grade : 'Tất cả khối'} · {candidates.length} câu đủ đáp án.
                Ma trận dùng toàn bộ câu trong khối, độc lập với các bộ lọc khác.</p>
            {rows.map((row, i) => <fieldset className={b.matrixRow} key={i}>
                <legend>Nhóm {i + 1} · {pools[i].length} câu phù hợp</legend>
                <label>Kiến thức<select value={row.branch} onChange={e => update(i, { branch: e.target.value })}>
                    <option value="">Mọi chương, bài và dạng</option>
                    {folders.options.map(node => <option key={node.id} value={node.id}>{node.label}</option>)}
                    {row.branch && !folders.options.some(n => n.id === row.branch) && <option value={row.branch}>Nhánh đã bị xóa</option>}
                </select></label>
                <label>Mức độ<select value={row.level} onChange={e => update(i, { level: e.target.value })}>
                    <option value="">Mọi mức độ</option>
                    {levels.map(value => <option key={value}>{value}</option>)}
                </select></label>
                <label>Hình thức<select value={row.format} onChange={e => update(i, { format: e.target.value })}>
                    <option value="">Mọi hình thức</option>
                    {Object.entries(formats).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
                </select></label>
                <label>Số câu<input type="number" min={1} max={100} required value={row.count} onChange={e => update(i, { count: e.target.value })} /></label>
                <button type="button" aria-label={`Bỏ nhóm ${i + 1}`} disabled={rows.length === 1}
                    onClick={() => { setRows(rows.filter((_, j) => i !== j)); setError('') }}><Trash2 /></button>
            </fieldset>)}
            <button type="button" className={b.outline} disabled={rows.length >= 100}
                onClick={() => { setRows([...rows, blank]); setError('') }}><Plus /> Thêm nhóm</button>
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <div className={dialogFooter}>
                <button className={secondaryButton} type="button" onClick={close}>Hủy</button>
                <button className={primaryButton}>{'Thay lựa chọn bằng ' + total + ' câu'}</button>
            </div>
        </form>
    </TeacherBankDialog>
}
