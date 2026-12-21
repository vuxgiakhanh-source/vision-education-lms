import { joinSchedule, splitSchedule, toDraftFields, type ExamDraftAudience, type ExamDraftFields } from './services/draftService'

const fieldLabels = {
    kind: 'Loại bài',
    homework_week: 'Tuần học',
    homework_mode: 'Cách đặt hạn',
    practice_grade: 'Khối của đề',
    practice_tags: 'Thẻ phân loại',
    title: 'Tên kỳ thi',
    description: 'Mô tả',
    paper_id: 'Đề thi',
    source_file_id: 'Tệp đề đã tải',
    audience: 'Đối tượng tham gia',
    show_correct_answers: 'Cho học sinh xem đáp án',
    early_entry: 'Cho phép vào phòng chờ trước 10 phút',
    save_to_bank: 'Lưu đề vào Kho đề & câu hỏi',
    shuffle_questions: 'Đảo câu và phương án',
    page_view: 'Cho học sinh xem cả trang',
    duration_minutes: 'Thời lượng làm bài',
    opens_date: 'Ngày mở',
    opens_time: 'Giờ mở',
    closes_date: 'Ngày đóng',
    closes_time: 'Giờ đóng',
}

function splitFields(fields: ExamDraftFields) {
    const { opens_at, closes_at, ...rest } = toDraftFields(fields)
    const [opens_date, opens_time] = splitSchedule(opens_at)
    const [closes_date, closes_time] = splitSchedule(closes_at)
    return { ...rest, opens_date, opens_time, closes_date, closes_time }
}

function sameAudience(first: ExamDraftAudience | null | undefined, second: ExamDraftAudience | null | undefined) {
    return (first?.class_ids.join(',') ?? '') === (second?.class_ids.join(',') ?? '') &&
        (first?.student_ids.join(',') ?? '') === (second?.student_ids.join(',') ?? '')
}

export function mergeDraftEdits(
    base: ExamDraftFields | undefined,
    local: ExamDraftFields,
    remote: ExamDraftFields,
    resolution?: 'local' | 'server',
) {
    const before = base && splitFields(base)
    const mine = splitFields(local)
    const theirs = splitFields(remote)
    const conflicts: string[] = []

    function merge<Key extends keyof typeof mine>(key: Key) {
        const same = (first: typeof mine, second: typeof mine | undefined) => key === 'audience'
            ? sameAudience(first.audience, second?.audience)
            : key === 'practice_tags' ? JSON.stringify(first[key]) === JSON.stringify(second?.[key])
            : first[key] === second?.[key]
        if (same(mine, theirs) || (before && same(mine, before))) return theirs[key]
        if (before && same(theirs, before)) return mine[key]
        conflicts.push(fieldLabels[key])
        return resolution === 'server' ? theirs[key] : mine[key]
    }

    const fields: ExamDraftFields = {
        kind: merge('kind'),
        homework_week: merge('homework_week'),
        homework_mode: merge('homework_mode'),
        practice_grade: merge('practice_grade'),
        practice_tags: merge('practice_tags'),
        paper_id: merge('paper_id'),
        source_file_id: merge('source_file_id'),
        title: merge('title'),
        description: merge('description'),
        opens_at: joinSchedule(merge('opens_date'), merge('opens_time')),
        closes_at: joinSchedule(merge('closes_date'), merge('closes_time')),
        duration_minutes: merge('duration_minutes'),
        audience: merge('audience'),
        show_correct_answers: merge('show_correct_answers'),
        early_entry: merge('early_entry'),
        save_to_bank: merge('save_to_bank'),
        shuffle_questions: merge('shuffle_questions'),
        page_view: merge('page_view'),
    }
    return { fields, conflicts }
}

export function sameDraftFields(first: ExamDraftFields, second: ExamDraftFields) {
    return JSON.stringify(first.practice_tags ?? null) === JSON.stringify(second.practice_tags ?? null) &&
        sameAudience(first.audience, second.audience) &&
        (first.source_file_id ?? null) === (second.source_file_id ?? null) &&
        (first.show_correct_answers ?? false) === (second.show_correct_answers ?? false) &&
        (Object.keys(first) as (keyof ExamDraftFields)[]).every((key) =>
            key === 'practice_tags' || key === 'audience' || key === 'source_file_id' || key === 'show_correct_answers' || first[key] === second[key],
        )
}

/** Áp lần lượt các bản sửa chưa lưu (của tab này và bản khôi phục) lên một nội dung gốc, ưu tiên chữ trong máy. */
export function replayDraftEdits(entries: { base?: ExamDraftFields; fields: ExamDraftFields }[], view: ExamDraftFields) {
    return entries.reduce((current, entry) => mergeDraftEdits(entry.base, entry.fields, current, 'local').fields, view)
}
