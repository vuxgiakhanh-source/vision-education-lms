import { partPointsInCents, type ReviewPartScore } from '../reviewScoring'

// Không truyền onChange: chỉ hiển thị (đề đã phát hành, thang điểm sửa ở nơi khác).
export function TeacherReviewSectionPoints({ points, onChange }: { points: string; onChange?: (points: string) => void }) {
    const invalid = points !== '' && partPointsInCents(points) === null

    return (
        <label>
            Điểm phần
            <span className="exam-review-points-field">
                <input type="text" inputMode="decimal" value={points} onChange={event => onChange?.(event.target.value)}
                    readOnly={!onChange} aria-invalid={invalid || undefined} />
                <span aria-hidden="true">điểm</span>
            </span>
        </label>
    )
}

export function TeacherReviewTrueFalseScoring({ score, onChange }: {
    score: ReviewPartScore
    onChange?: (score: ReviewPartScore) => void
}) {
    // Bật: câu 4 ý theo bậc thang THPT, câu khác 4 ý chia đều theo ý. Tắt: mọi câu chia đều theo ý.
    return (
        <div className="exam-review-true-false-scoring">
            <label className="exam-review-true-false-switch">
                <span>Chấm theo bậc thang THPT</span>
                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                    checked={score.mode === 'thpt'} disabled={!onChange}
                    onChange={event => onChange?.({ ...score, mode: event.target.checked ? 'thpt' : 'equal' })} />
            </label>
        </div>
    )
}
