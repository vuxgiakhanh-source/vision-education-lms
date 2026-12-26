import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { usePhone } from '../../../../lib/usePhone'
import { errorText, ScoreEntry, SheetDialog, type Sheet, type Scores } from '../../../score_forms/ScoreEntry'
import { useScoreUpdates } from '../../../score_forms/useScoreUpdates'
import s from '../../../score_forms/scoreFormClasses'

type Lesson = { last_item: number; id: number; starts_at: string; name: string; closed_at: string | null }
function lessonTime(row: Lesson) {
    return row.starts_at.slice(0,10).split('-').reverse().join('/') + ' · ' + row.starts_at.slice(11,16)
}

function label(row: Lesson) {
    return row.name + ' · ' + lessonTime(row)
}

type StudentSheet = Sheet & { scores: Scores; lesson: Lesson }

export function StudentScoreForms({ visible }: { visible: boolean }) {
    const url = '/student/score-forms'
    const phone = usePhone()
    const [lessons, setLessons] = useState<Lesson[]>()
    const [selected, setSelected] = useState(0)
    useEffect(() => {
        function selectLinkedSheet() {
            const match = /^#sessions\/score-([0-9]+)$/.exec(window.location.hash)
            if (match) setSelected(Number(match[1]))
        }
        selectLinkedSheet()
        window.addEventListener('hashchange', selectLinkedSheet)
        return () => window.removeEventListener('hashchange', selectLinkedSheet)
    }, [])
    const [revision, setRevision] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [listError, setListError] = useState('')
    const [sentId, setSentId] = useState<number>()
    const [sheet, setSheet] = useState<StudentSheet>()
    const [conflict, setConflict] = useState('')
    const dirty = useRef(false)
    const pending = useRef<AbortController | null>(null)
    const fallback = useScoreUpdates(visible ? url : null, data => {
        if (!Array.isArray(data)) throw new Error('Unexpected score form list')
        pending.current?.abort()
        setLessons(data as Lesson[])
        setListError('')
    })
    const linked = lessons?.find(row => row.id === selected)
    const lesson = linked ?? lessons?.[0]
    useEffect(() => {
        if (visible && selected && window.location.hash === '#sessions/score-' + selected) {
            document.getElementById('sessions/score-' + selected)?.focus()
        }
    }, [visible, selected])
    const sheetUrl = visible && sheet ? url + '/' + sheet.lesson.id : null
    const sheetRequest = useRef<AbortController | null>(null)
    function receiveSheet(data: unknown) {
        if (!sheet) return
        if (data === null) {
            closeSheet()
            setError('Phiếu này không còn khả dụng.')
            return
        }
        const next = data as Sheet & { scores: Scores }
        if (!Array.isArray(next.items) || !Array.isArray(next.scores)) throw new Error('Unexpected score sheet')
        const changed = sheet.closed !== next.closed || sheet.items.length !== next.items.length ||
            sheet.items.some((item, i) => item.id !== next.items[i].id || sheet.scores[i] !== next.scores[i])
        if (changed && (dirty.current || busy)) {
            setConflict('Phiếu đã thay đổi. Phần em đang nhập chưa được lưu. Đóng và mở lại để xem điểm mới.')
            return
        }
        setConflict('')
        if (changed) setSheet({ ...next, lesson: sheet.lesson })
    }
    const sheetFallback = useScoreUpdates(sheetUrl, data => {
        sheetRequest.current?.abort()
        receiveSheet(data)
    })
    const applyFallback = useEffectEvent(receiveSheet)
    useEffect(() => {
        if (!sheetUrl || !sheetFallback) return
        const controller = new AbortController()
        sheetRequest.current = controller
        authenticatedApi.get(sheetUrl, { signal: controller.signal }).then(({ data }) => {
            if (!controller.signal.aborted) applyFallback(data)
        }).catch(e => {
            if (controller.signal.aborted) return
            if (isAxiosError(e) && [401, 403, 404].includes(e.response?.status ?? 0)) applyFallback(null)
            else setConflict('Chưa cập nhật được phiếu. Hãy kiểm tra kết nối.')
        })
        return () => controller.abort()
    }, [sheetUrl, sheetFallback])
    useEffect(() => {
        if (!visible || (!revision && !fallback)) return
        const controller = new AbortController()
        pending.current = controller
        authenticatedApi.get<Lesson[]>(url, { signal: controller.signal }).then(response => {
            if (controller.signal.aborted) return
            setLessons(response.data)
            setListError('')
        }).catch(e => { if (!controller.signal.aborted) setListError(errorText(e)) })
        return () => controller.abort()
    }, [revision, fallback, visible])
    function refresh() {
        setRevision(v => v + 1)
        setError('')
        setSentId(undefined)
    }
    function closeSheet(submittedId?: number) {
        dirty.current = false
        setConflict('')
        setSheet(undefined)
        setError('')
        setSentId(submittedId)
    }
    // Điện thoại chỉ hiện khối này khi có phiếu, có lỗi hoặc em mở từ thông báo.
    if (phone && !lesson && !selected && !sheet && !error && !listError) return null
    return <div className={s.panel + ' max-sm:mt-5! max-sm:mb-0! max-sm:rounded-[18px]! max-sm:border-[#e0e8f3]! max-sm:bg-white! max-sm:[&_button]:min-h-11'} tabIndex={-1} id={selected ? `sessions/score-${selected}` : undefined}>
        <div className={s.bar}><strong>Phiếu nhập điểm</strong>
            <button disabled={busy} onClick={() => refresh()}>Làm mới</button>
        </div>
        {selected > 0 && lessons && !linked && <p role="status">Phiếu đã chọn không còn khả dụng.</p>}
        {lesson && lessons ? <div className={s.bar} style={{ marginTop: 12 }}>
            {lessons.length === 1 ? <div className="min-w-0 text-sm">
                <strong className="block wrap-anywhere">{lesson.name}</strong>
                <span className="text-[#50698b]">{lessonTime(lesson)}{lesson.closed_at ? ' · Đã chốt' : ''}</span>
            </div> :
            <select aria-label="Chọn phiếu nhập điểm" value={lesson.id}
                disabled={busy} onChange={e => { setSelected(Number(e.target.value)); setSentId(undefined); setError('') }}>
                {lessons.map(row => <option key={row.id} value={row.id}>{label(row)}{row.closed_at ? ' · Đã chốt' : ''}</option>)}
            </select>}
            <button className={s.primary} disabled={busy} onClick={async () => {
                setBusy(true)
                setError('')
                setSentId(undefined)
                try { setSheet({ ...(await authenticatedApi.get(url + '/' + lesson.id)).data, lesson }) }
                catch (e) { setError(errorText(e)) }
                finally { setBusy(false) }
            }}>{lesson.closed_at ? 'Xem điểm' : 'Nhập điểm'}</button>
        </div> : !listError && <p role="status">{lessons ? 'Phiếu sẽ hiện khi cô mở nhập điểm và em đã được điểm danh có mặt.' : 'Đang tải phiếu…'}</p>}
        {lesson && sentId === lesson.id && !lesson.closed_at && <p role="status">Đã gửi điểm. Em có thể sửa trước khi cô chốt phiếu.</p>}
        {(error || listError) && <p role="alert">{error || listError}</p>}
        {sheet && <SheetDialog title={label(lessons?.find(row => row.id === sheet.lesson.id) ?? sheet.lesson)}
            cancel={() => closeSheet()} busy={busy}>
            <ScoreEntry key={JSON.stringify([sheet.items, sheet.scores, sheet.closed])}
                sheet={sheet} previous={sheet.scores} url={url + '/' + sheet.lesson.id}
                disabledReason={conflict} onSavingChange={setBusy} onEdit={value => { dirty.current = value }}
                cancel={() => closeSheet()} done={() => closeSheet(sheet.lesson.id)} />
        </SheetDialog>}
    </div>
}
