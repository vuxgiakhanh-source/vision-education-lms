import { reviewScoreLadder, partPointsInCents, type ReviewPartScore } from './reviewScoring'

export function TeacherReviewSectionPoints({ points, onChange }: { points: string; onChange: (points: string) => void }) {
    const invalid = points !== '' && partPointsInCents(points) === null

    return (
        <label>
            Điểm phần
            <span className="exam-review-points-field">
                <input type="text" inputMode="decimal" value={points} onChange={event => onChange(event.target.value)}
                    aria-invalid={invalid || undefined} />
                <span aria-hidden="true">điểm</span>
            </span>
        </label>
    )
}

export function TeacherReviewTrueFalseScoring({ score, counts, onChange }: {
    score: ReviewPartScore
    counts: number[]
    onChange: (score: ReviewPartScore) => void
}) {
    const stepped = score.mode === 'thpt'

    return (
        <div className="exam-review-true-false-scoring">
            <label className="exam-review-true-false-switch">
                <span>Chấm theo bậc thang THPT</span>
                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                    checked={stepped}
                    onChange={event => onChange({ ...score, mode: event.target.checked ? 'thpt' : 'equal' })} />
            </label>
            {/* 0 ý đúng luôn 0 điểm, đủ ý luôn trọn điểm; câu 1 ý và câu 4 ý (thang THPT) không có mức nào để sửa. */}
            {stepped && counts.filter(count => count > 1 && count < 4).map(count => {
                const ladder = reviewScoreLadder(score, count)
                return (
                    <fieldset key={count} className="exam-review-score-ladder">
                        <legend>Tỉ lệ điểm cho câu {count} ý (0–1)</legend>
                        {ladder.map((ratio, level) => level > 0 && level < count && (
                            <label key={level}>
                                {level}/{count} ý đúng
                                <input type="text" inputMode="decimal" value={ratio.replace('.', ',')}
                                    onChange={event => onChange({
                                        ...score,
                                        ladders: { ...score.ladders, [count]: ladder.map((value, index) => index === level ? event.target.value : value) },
                                    })} />
                            </label>
                        ))}
                    </fieldset>
                )
            })}
        </div>
    )
}
