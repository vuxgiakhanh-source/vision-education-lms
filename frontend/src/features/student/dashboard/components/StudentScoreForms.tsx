import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { errorText, ScoreEntry, SheetDialog, type Sheet, type Scores } from '../../../score-forms/ScoreEntry'
import s from '../../../score-forms/ScoreForm.module.css'

type Lesson = { id: number; starts_at: string; name: string; closed_at: string | null }
function lessonTime(row: Lesson) {
    return row.starts_at.slice(0,10).split('-').reverse().join('/') + ' · ' + row.starts_at.slice(11,16)
}

function label(row: Lesson) {
    return row.name + ' · ' + lessonTime(row)
}

export function StudentScoreForms({ refreshKey }: { refreshKey: string }) {
    const url = '/student/score-forms'
    const [lessons, setLessons] = useState<Lesson[]>()
    const [selected, setSelected] = useState(0)
    const [revision, setRevision] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [listError, setListError] = useState('')
    const [sentId, setSentId] = useState<number>()
    const [sheet, setSheet] = useState<Sheet & { scores: Scores; lesson: Lesson }>()
    const lesson = lessons?.find(row => row.id === selected) ?? lessons?.[0]
    const active = lessons?.find(row => row.id === sheet?.lesson.id)
    const disabledReason = !sheet || sheet.closed ? undefined
        : !active ? 'Phiếu này không còn khả dụng.'
        : active.closed_at ? 'Cô đã chốt phiếu. Đóng và chọn Xem điểm để kiểm tra điểm đã lưu.'
        : undefined
    useEffect(() => {
        if (busy) return
        const controller = new AbortController()
        authenticatedApi.get<Lesson[]>(url, { signal: controller.signal }).then(response => {
            if (controller.signal.aborted) return
            setLessons(response.data)
            setListError('')
        }).catch(e => { if (!controller.signal.aborted) setListError(errorText(e)) })
        return () => controller.abort()
    }, [revision, refreshKey, busy])
    function refresh(submittedId?: number) {
        setRevision(v => v + 1)
        setError('')
        setSentId(submittedId)
    }
    function closeSheet(submittedId?: number) {
        setSheet(undefined)
        refresh(submittedId)
    }
    return <div className={s.panel}>
        <div className={s.bar}><strong>Phiếu nhập điểm</strong>
            <button disabled={busy} onClick={() => refresh()}>Làm mới</button>
        </div>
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
        {sheet && <SheetDialog title={label(sheet.lesson)} cancel={() => closeSheet()} busy={busy}>
            <ScoreEntry sheet={sheet} previous={sheet.scores} url={url + '/' + sheet.lesson.id}
                disabledReason={disabledReason} onSavingChange={setBusy}
                cancel={() => closeSheet()} done={() => closeSheet(sheet.lesson.id)} />
        </SheetDialog>}
    </div>
}
