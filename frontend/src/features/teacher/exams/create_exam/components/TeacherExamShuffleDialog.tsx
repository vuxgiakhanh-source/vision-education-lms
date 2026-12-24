import { secondaryButton } from '../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../components/DialogHead'
import { Shuffle } from 'lucide-react'
import { useEffect, useRef } from 'react'

/**
 * Hỏi cô có đảo câu và phương án không, lần đầu mở duyệt một đề Word của kỳ thi nháp.
 * Cô chọn thì gọi onChoose rồi mở màn duyệt. Đóng hộp thoại (Esc, Để sau) thì không lưu gì và không mở duyệt.
 */
export function TeacherExamShuffleDialog({ open, onChoose, onCancel }: {
    open: boolean
    onChoose: (shuffle: boolean) => void
    onCancel: () => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        const element = dialog.current
        if (!element) return
        if (open && !element.open) element.showModal()
        if (!open && element.open) element.close()
    }, [open])

    return (
        <dialog ref={dialog} className="exam-card exam-publish-dialog exam-shuffle-dialog" aria-labelledby="exam-shuffle-title"
            aria-describedby="exam-shuffle-help" onClose={() => { if (open) onCancel() }}>
            <DialogHead icon={Shuffle} title="Đề này có đảo câu không?" id="exam-shuffle-title" flush />
            <div id="exam-shuffle-help" className="exam-shuffle-options">
                <button className="exam-button exam-shuffle-option" type="button" autoFocus onClick={() => onChoose(true)}>
                    <strong>Đảo câu</strong>
                    <span>Mỗi học sinh nhận thứ tự câu và phương án khác nhau. Học sinh xem từng câu.</span>
                </button>
                <button className="exam-button exam-shuffle-option" type="button" onClick={() => onChoose(false)}>
                    <strong>Không đảo</strong>
                    <span>Mọi học sinh thấy đúng thứ tự trong tệp Word.</span>
                </button>
            </div>
            <p className="exam-review-note">Có thể đổi lại trong Cấu hình kỳ thi trước khi tạo kỳ thi.</p>
            <div className="exam-paper-picker-actions">
                <button className={secondaryButton} type="button" onClick={onCancel}>Để sau</button>
            </div>
        </dialog>
    )
}
