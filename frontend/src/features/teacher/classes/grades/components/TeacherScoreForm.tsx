import { RetryButton } from '../../../../../components/RetryButton'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { createPortal } from 'react-dom'
import { ClipboardPenLine, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react'
import {
    addScoreItems, closeScoreForm, deleteScoreForm, deleteScoreItem, getScoreForm, renameScoreItem, scoreCorrectionUrl, scoreFormLoadError,
    type ScoreRow, type TeacherSheet,
} from '../services/teacherScoreFormService'
import { errorText, ScoreEntry, SheetDialog } from '../../../../score_forms/ScoreEntry'
import { useScoreUpdates } from '../../../../score_forms/useScoreUpdates'
import s from '../../../../score_forms/scoreFormClasses'

export function TeacherScoreForm({ sid, revision, changed, actions, sessionRemoved }: {
    actions: HTMLSpanElement | null; sid: number; revision: number; changed: () => void
    sessionRemoved?: (error: unknown, id: number, signal: AbortSignal) => Promise<boolean>
}) {
    const [sheet, setSheet] = useState<TeacherSheet>()
    const [error, setError] = useState('')
    type Action = ScoreRow | 'add' | 'close' | 'delete' | 'confirm'
    const [dialog, setDialog] = useState<{ action: Action; original: TeacherSheet }>()
    const editing = dialog?.action
    function setEditing(action?: Action) {
        setDialog(action && sheet ? { action, original: dialog?.original ?? sheet } : undefined)
    }
    const [count, setCount] = useState(1)
    const [titles, setTitles] = useState([''])
    const [expanded, setExpanded] = useState(true)
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [column, setColumn] = useState<{ id: number; version: number }>()
    const [rename, setRename] = useState('')
    const pendingRequest = useRef<AbortController | null>(null)
    const fallback = useScoreUpdates('/teacher/score-forms/' + sid, data => {
        if (!data || typeof data !== 'object' || !('rows' in data) || !Array.isArray(data.rows)) {
            throw new Error('Unexpected teacher score form')
        }
        pendingRequest.current?.abort()
        const next = data as TeacherSheet
        setSheet(next)
        setError('')
    }, revision)
    useEffect(() => {
        if (!fallback) return
        const controller = new AbortController()
        pendingRequest.current = controller
        async function refresh() {
            try {
                const response = await getScoreForm(sid, controller.signal)
                if (!controller.signal.aborted) {
                    setSheet(response)
                    setError('')
                }
            } catch (e) {
                if (controller.signal.aborted) return
                if (isAxiosError(e) && [401, 403, 404].includes(e.response?.status ?? 0)) {
                    setSheet(undefined)
                    setDialog(undefined)
                }
                if (await sessionRemoved?.(e, sid, controller.signal) || controller.signal.aborted) return
                setError(scoreFormLoadError(e))
            }
        }
        void refresh()
        return () => controller.abort()
    }, [sid, revision, fallback, sessionRemoved])
    const cancel = () => {
        setEditing(undefined)
        setColumn(undefined)
        setProblem('')
        setTitles([''])
        setCount(1)
    }
    function done() {
        setSheet(undefined)
        cancel()
        changed()
    }
    async function send(request: () => Promise<unknown>) {
        if (busy || stale) return
        setBusy(true)
        try {
            await request()
            done()
        }
        catch (e) { setProblem(errorText(e)) }
        finally { setBusy(false) }
    }
    const warning = error && !editing && <p className="class-meta" role="alert">
        {sheet ? 'Chưa cập nhật được phiếu. Đang hiển thị dữ liệu lần trước.' : error}{' '}
        <RetryButton onClick={changed} />
    </p>
    if (!sheet && error) return warning
    if (!sheet) return <p>Đang tải phiếu…</p>
    const present = sheet.rows.filter(row => row.present)
    const original = dialog?.original ?? sheet
    const currentRow = typeof editing === 'object' ? sheet.rows.find(row => row.id === editing.id) : undefined
    const structureChanged = original.closed !== sheet.closed || original.items.length !== sheet.items.length ||
        original.items.some((item, i) => item.id !== sheet.items[i]?.id)
    const permissions = sheet.permissions
    const canEdit = permissions?.can_edit_scores === true
    const allowed = !editing || (editing === 'add' ? permissions?.can_add_items :
        editing === 'close' ? permissions?.can_close :
        typeof editing === 'object' ? canEdit : permissions?.can_delete)
    const stale = !allowed || !!error || structureChanged || (typeof editing === 'object'
        ? !currentRow?.present || editing.scores.some((score, i) => score !== currentRow.scores[i])
        : original.version !== sheet.version || (editing === 'close' &&
            (original.rows.length !== sheet.rows.length || original.rows.some((row, i) => {
                const latest = sheet.rows[i]
                return row.id !== latest.id || row.present !== latest.present || row.absent !== latest.absent
            }))))
    const conflict = !allowed ? 'Bạn không còn quyền thực hiện thao tác này trên phiếu hiện tại.' :
        stale ? 'Phiếu đã thay đổi hoặc chưa cập nhật được. Đóng và mở lại để kiểm tra trước khi lưu.' : undefined
    const pending = sheet.rows.filter(row => !row.present && !row.absent).length
    const incomplete = present.filter(row => row.scores.includes(null)).length
    const exists = sheet.items.length > 0
    const limit = 50 - sheet.items.length
    const names = Array.from({ length: count }, (_, i) => titles[i]?.trim() ?? '')
    const keys = [...sheet.items.map(item => item.title), ...names].filter(Boolean).map(v => v.toLocaleLowerCase('vi'))
    const duplicate = new Set(keys).size !== keys.length
    const version = { version: sheet.version, first_item: sheet.items[0]?.id }
    const columnIndex = column ? sheet.items.findIndex(item => item.id === column.id) : -1
    const columnStale = !!column && (columnIndex < 0 || sheet.version !== column.version || !canEdit || !!error)
    const renamed = rename.trim()
    const renameTaken = !!column && sheet.items.some(item => item.id !== column.id &&
        item.title.toLocaleLowerCase('vi') === renamed.toLocaleLowerCase('vi'))
    const columnEmpty = columnIndex >= 0 && sheet.rows.every(row => !row.present || row.scores[columnIndex] === null)
    const canRemoveColumn = !sheet.closed && sheet.items.length > 1 && columnEmpty
    return <>
        {warning}
        {!error && !exists && permissions?.can_add_items && actions && createPortal(
            <button type="button" className="class-button class-primary" onClick={() => setEditing('add')}>
                <Plus size={16} aria-hidden="true" />Tạo phiếu nhập điểm
            </button>, actions
        )}
        {exists && (
            <div className={s.panel}>
                <div className={s.bar}>
                    <div>
                        <strong>Phiếu nhập điểm{sheet.closed ? ' · Đã chốt' : ' · Đang mở'}</strong>
                        <p>Đã nhập đủ {present.length - incomplete}/{present.length} học sinh</p>
                        {!!pending && <p>Còn {pending} học sinh chưa điểm danh.</p>}
                    </div>
                    <div className={s.actions}>
                        <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu gọn' : 'Xem phiếu'}</button>
                        {!error && permissions?.can_add_items && limit > 0 && <button onClick={() => setEditing('add')}>
                            <Plus size={16} />Thêm bài</button>}
                        {!error && permissions?.can_close && <button disabled={!!pending || !present.length} className={s.primary}
                            onClick={() => setEditing('close')}>Chốt phiếu</button>}
                        {!error && permissions?.can_delete && <details className={s.menu} onBlur={e => {
                            if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
                        }} onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}>
                            <summary aria-label="Thao tác phiếu"><Ellipsis size={19} /></summary>
                            <button type="button" className={s.remove} onClick={e => {
                                e.currentTarget.closest('details')!.open = false
                                setEditing('delete')
                            }}><Trash2 size={16} /> Xóa phiếu</button>
                        </details>}
                    </div>
                </div>
                {expanded && <div className={s.scroll}><table>
                    <thead><tr><th>Học sinh</th>{sheet.items.map(item => <th key={item.id}>{canEdit && !error ? <button type="button" className={s.columnTitle}
                        aria-label={'Sửa cột ' + item.title} onClick={() => { setProblem(''); setRename(item.title); setColumn({ id: item.id, version: sheet.version }) }}>
                        {item.title}<Pencil size={13} aria-hidden="true" /></button> : item.title}</th>)}{canEdit && <th>Thao tác</th>}</tr></thead>
                    <tbody>{sheet.rows.map(row => <tr key={row.id}>
                        <td>{row.name} <small>HS{row.id}</small></td>
                        {row.present ? <>{row.scores.map((score, i) => <td key={i}>{score ?? '—'}</td>)}
                            {canEdit && <td><button disabled={!!error} aria-label={'Sửa điểm ' + row.name + ' HS' + row.id} onClick={() => setEditing(row)}>
                                <ClipboardPenLine size={16}/> Sửa</button></td>}</> :
                            <td colSpan={sheet.items.length + (canEdit ? 1 : 0)}>{row.absent ? 'Vắng · Không tính điểm' : 'Chưa điểm danh'}</td>}
                    </tr>)}</tbody>
                </table></div>}
            </div>
        )}
        {column && !editing && <SheetDialog busy={busy} cancel={cancel} title="Sửa cột điểm">
            <form className={s.fields} onSubmit={e => {
                e.preventDefault()
                if (renamed && !renameTaken && !columnStale) void send(() => renameScoreItem(sid, column.id, { ...version, version: column.version, title: renamed }))
            }}>
                <label className={s.column}>Tên bài
                    <input required maxLength={120} value={rename} onChange={e => setRename(e.target.value)} />
                </label>
                {renameTaken && <p role="alert">Tên bài không được trùng.</p>}
                <p>{sheet.closed ? 'Phiếu đã chốt: chỉ đổi được tên bài, điểm giữ nguyên.' : canRemoveColumn
                    ? 'Bài này chưa có điểm nên xóa được.' : sheet.items.length > 1
                        ? 'Chỉ xóa được bài chưa có điểm nào.' : 'Phiếu chỉ còn một bài. Muốn bỏ thì xóa cả phiếu.'}</p>
                <div className={s.actions}>
                    {canRemoveColumn && <button type="button" className={s.remove} disabled={busy || columnStale}
                        onClick={() => send(() => deleteScoreItem(sid, column.id, { ...version, version: column.version }))}>
                        <Trash2 size={16} /> Xóa bài</button>}
                    <button type="button" disabled={busy} onClick={cancel}>Hủy</button>
                    <button className={s.primary} disabled={busy || columnStale || !renamed || renameTaken}>Lưu tên</button>
                </div>
                {columnStale && <p role="alert">Phiếu đã thay đổi. Đóng và mở lại để kiểm tra trước khi lưu.</p>}
                {problem && <p role="alert">{problem}</p>}
            </form>
        </SheetDialog>}
        {editing && <SheetDialog busy={busy} cancel={cancel} title={editing === 'add' ?
            (exists ? 'Thêm bài' : 'Tạo phiếu nhập điểm') : editing === 'close' ? 'Chốt phiếu nhập điểm' :
            editing === 'delete' || editing === 'confirm' ? 'Xóa phiếu nhập điểm' :
            editing.name + ' · HS' + editing.id}>
            {editing === 'add' ? <form className={s.fields} onSubmit={e => {
                e.preventDefault()
                if (!duplicate && names.every(Boolean)) void send(() => addScoreItems(sid, { titles: names, ...version }))
            }}>
                <div className={s.bar}>
                    <strong>{exists ? 'Số đầu điểm thêm' : 'Số đầu điểm'}</strong>
                    <div className={s.actions}>
                        <button type="button" aria-label="Giảm số đầu điểm" disabled={count <= 1}
                            onClick={() => setCount(count - 1)}>−</button>
                        <output className={s.count} aria-label="Số đầu điểm">{count}</output>
                        <button type="button" aria-label="Tăng số đầu điểm" disabled={count >= limit}
                            onClick={() => setCount(count + 1)}>+</button>
                    </div>
                </div>
                {names.map((_, i) => <label className={s.column} key={i}>Cột {sheet.items.length + i + 1}
                    <input required maxLength={120} placeholder="Tên bài" value={titles[i] ?? ''}
                        onChange={e => { const next = titles.slice(); next[i] = e.target.value; setTitles(next) }}/>
                </label>)}
                {duplicate && <p role="alert">Tên bài không được trùng.</p>}
                <button className={s.primary} disabled={busy || stale || duplicate || !names.every(Boolean)}>{exists ? 'Lưu bài' : 'Mở nhập điểm'}</button>
            </form> : editing === 'delete' || editing === 'confirm' ? <div className={s.fields}>
                <p>{editing === 'confirm' ? 'Xóa vĩnh viễn phiếu và toàn bộ điểm đã nhập?' :
                    'Xóa phiếu gồm ' + sheet.items.length + ' đầu điểm của buổi này?'}</p>
                {sheet.marked_students > 0 && <p role="alert">Đã có điểm của {sheet.marked_students} học sinh. Thao tác này không thể hoàn tác.</p>}
                <div className={s.actions}>
                    <button disabled={busy} onClick={cancel}>Hủy</button>
                    {editing === 'delete' && sheet.marked_students > 0 ?
                        <button className={s.remove} disabled={busy || stale} onClick={() => setEditing('confirm')}>Tiếp tục</button> :
                        <button className={s.remove} disabled={busy || stale} onClick={() => send(() => deleteScoreForm(sid, {
                            ...version, confirmed_students: sheet.marked_students,
                        }))}>Xác nhận xóa</button>}
                </div>
            </div> : editing === 'close' ? <div className={s.fields}>
                <p>Còn <b>{incomplete} học sinh</b> chưa nhập đủ điểm. Các ô trống của học sinh có mặt sẽ được tính <b>0 điểm</b>. Học sinh vắng không tính điểm.</p>
                <p>Sau khi chốt, chỉ giáo viên hoặc trợ giảng phụ trách lớp có thể sửa điểm.</p>
                <div className={s.actions}><button disabled={busy} onClick={cancel}>Hủy</button>
                    <button disabled={busy || stale || !!pending || !present.length} className={s.primary} onClick={() => send(() => closeScoreForm(sid, {
                        ...version, present: present.map(row => row.id),
                    }))}>Xác nhận chốt</button></div>
            </div> : <ScoreEntry teacher sheet={original} previous={editing.scores} disabledReason={conflict} onSavingChange={setBusy}
                url={scoreCorrectionUrl(sid, editing.id)} done={done} cancel={cancel} />}
            {conflict && typeof editing === 'string' && <p role="alert">{conflict}</p>}
            {problem && <p role="alert">{problem}</p>}
        </SheetDialog>}
    </>
}
