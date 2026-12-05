import { Settings } from 'lucide-react'
import type { ChangeEvent } from 'react'
import type { ExamDraftFields } from '../../drafts/draftService'

type ConfigField = 'early_entry' | 'show_correct_answers' | 'save_to_bank'

/** Thẻ "Cấu hình kỳ thi": các công tắc lưu cùng bản nháp. */
export function TeacherExamConfig({ fields, onChange }: {
    fields: Pick<ExamDraftFields, ConfigField>
    onChange: (name: ConfigField, value: boolean) => void
}) {
    const toggle = (name: ConfigField) => ({
        checked: fields[name], onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(name, event.target.checked),
    })
    return (
        <section className="exam-card exam-config-card" aria-labelledby="exam-config-title">
            <header className="exam-card-head">
                <h2 id="exam-config-title"><Settings aria-hidden="true" />Cấu hình kỳ thi</h2>
            </header>
            <div className="exam-config-list">
                <label>
                    <span>Tự động nộp bài khi hết giờ <small>Luôn bật</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} defaultChecked disabled />
                </label>
                <label>
                    <span>Cho phép vào phòng chờ trước 10 phút <small>Đề vẫn mở đúng giờ thi</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('early_entry')} />
                </label>
                <label>
                    <span>Cho học sinh xem đáp án <small>Khi mọi em đã nộp hoặc phòng đã đóng và các lượt đã chốt</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('show_correct_answers')} />
                </label>
                <label>
                    <span>Lưu đề vào Kho đề &amp; câu hỏi <small>Đề mới tải vào Kho khi phát hành</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('save_to_bank')} />
                </label>
            </div>
            <p className="exam-config-preview">Điểm hiện ngay sau khi chấm.</p>
        </section>
    )
}
