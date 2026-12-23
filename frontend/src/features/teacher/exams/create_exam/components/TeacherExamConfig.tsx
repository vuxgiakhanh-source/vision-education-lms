import { Settings } from 'lucide-react'
import type { ChangeEvent, ReactNode } from 'react'
import type { ExamDraftFields } from '../../drafts/services/draftService'

type ConfigField = 'early_entry' | 'show_correct_answers' | 'save_to_bank'

/** Thẻ "Cấu hình kỳ thi": các công tắc lưu cùng bản nháp. */
export function TeacherExamConfig({ fields, onChange, onShuffleChange, pageView, onPageViewChange, children }: {
    children?: ReactNode
    fields: Pick<ExamDraftFields, ConfigField | 'kind' | 'shuffle_questions'>
    onChange: (name: ConfigField, value: boolean) => void
    onShuffleChange: (value: boolean) => void
    pageView?: boolean
    onPageViewChange: (value: boolean) => void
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
                {fields.kind === 'exam' && <label>
                    <span>Cho phép vào phòng chờ trước 10 phút <small>Đề vẫn mở đúng giờ thi</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('early_entry')} />
                </label>}
                {fields.kind !== 'practice' && <>
                <label>
                    <span>Cho học sinh xem đáp án <small>Khi mọi em đã nộp hoặc phòng đã đóng và các lượt đã chốt</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('show_correct_answers')} />
                </label>
                <label>
                    <span>Đảo câu và phương án <small>{fields.shuffle_questions === null
                        ? 'Đề Word · chưa chọn, mặc định đảo' : 'Đề Word · tắt thì mọi học sinh thấy đúng thứ tự trong tệp'}</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                        checked={fields.shuffle_questions !== false} onChange={event => onShuffleChange(event.target.checked)} />
                </label>
                </>}
                <label>
                    <span>Lưu đề vào Kho đề &amp; câu hỏi <small>Đề mới tải vào Kho khi phát hành</small></span>
                    <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} {...toggle('save_to_bank')} />
                </label>
                {fields.kind !== 'practice' && pageView !== undefined && (
                    <label>
                        <span>Cho học sinh xem cả trang <small>Tôi đã kiểm tra tệp Word gốc và xác nhận không có đáp án hay lời giải.</small></span>
                        <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                            checked={pageView} onChange={event => onPageViewChange(event.target.checked)} />
                    </label>
                )}
            </div>
            {children}
            <p className="exam-config-preview">Điểm hiện ngay sau khi chấm.</p>
        </section>
    )
}
