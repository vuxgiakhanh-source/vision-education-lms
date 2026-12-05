import type { useExamDraft } from '../../drafts/useExamDraft'

type ExamDraftState = ReturnType<typeof useExamDraft>

const saveMessage: Record<ExamDraftState['status'], string> = {
    idle: '',
    loading: '',
    gone: '',
    loadFailed: '',
    pending: 'Đang chờ lưu…',
    saving: 'Đang lưu…',
    saved: 'Đã lưu bản nháp.',
    local: 'Đã lưu trên thiết bị này. Bản nháp chưa đồng bộ lên hệ thống.',
    error: 'Chưa lưu được. Hãy thử lưu lại trước khi rời trang.',
    conflict: 'Bản nháp đã được cập nhật ở nơi khác.',
    invalid: 'Kiểm tra lại thông tin chưa hợp lệ.',
    deleting: 'Đang xóa bản nháp…',
    deleteFailed: 'Chưa xóa được bản nháp. Hãy thử lại.',
    signedOut: 'Phiên đăng nhập đã thay đổi nên chưa lưu được. Thay đổi vẫn giữ trên máy này; đăng nhập lại rồi bấm Thử lưu lại.',
}

/** Trạng thái tự lưu ở chân form, kèm nút Thử lưu lại và hai cách xử lý khi tab khác sửa cùng ô. */
export function TeacherExamSaveStatus({ draft, publishing }: { draft: ExamDraftState; publishing: boolean }) {
    const { status, message, retry, resolveConflict } = draft
    const canRetry = status === 'local' || status === 'error' || status === 'invalid' || status === 'signedOut'
    const detailed = status === 'conflict' || status === 'invalid' || status === 'signedOut'
    return (
        <>
            <div className="exam-save-feedback">
                <p role="status">{publishing ? 'Đang tạo kỳ thi…' : detailed ? message || saveMessage[status] : saveMessage[status]}</p>
            </div>
            {canRetry && <button className="exam-button" type="button" onClick={() => void retry()}>Thử lưu lại</button>}
            {status === 'conflict' && (
                <>
                    <button className="exam-button" type="button" onClick={() => void resolveConflict('server')}>Dùng giá trị đã lưu</button>
                    <button className="exam-button" type="button" onClick={() => void resolveConflict('local')}>Giữ thay đổi của tôi</button>
                </>
            )}
        </>
    )
}
