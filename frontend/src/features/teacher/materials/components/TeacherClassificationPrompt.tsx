import { dialogFooter, primaryButton } from '../../../../components/buttonClasses'
import { useEffect, useState } from 'react'
import { ClipboardCopy } from 'lucide-react'
import { folderIndex, readFolders, type Tree } from '../services/teacherFolderService'
import { TeacherBankDialog } from './TeacherBankLayout'
import b from './teacherBankClasses'

function buildPrompt(tree: Tree) {
    const { paths } = folderIndex(tree.nodes)
    const lessons = [...paths.values()].filter(path => path.length === 2 && path[1].kind === 'folder')
    if (!lessons.length) return ''
    const lines = lessons.flatMap(([chapter, lesson]) => [
        'Khối ' + chapter.parent + ' / ' + chapter.name + ' / ' + lesson.name + ' · Mã bài ' + lesson.id,
        ...tree.nodes.filter(node => node.kind === 'type' && node.parent === lesson.id)
            .map(node => '  ' + node.name + ' · Mã dạng ' + node.id),
    ])
    return [
        'Hãy gắn nhãn từng câu trong tệp Word tôi gửi để nhập vào Vision Education LMS.',
        'Giữ nguyên nội dung, thứ tự, số câu, phương án, đáp án, công thức, bảng, hình và định dạng Word.',
        'Chỉ chèn một thẻ ngay sau đầu câu, ví dụ Câu 12. [[LMS:MÃ_BÀI|MÃ_DẠNG|2]] Nội dung gốc.',
        'Dùng mã bài và mã dạng đúng như danh mục bên dưới. Dạng phải nằm ngay dưới bài đã chọn.',
        'Mức độ dùng 1 cho Nhận biết, 2 cho Thông hiểu, 3 cho Vận dụng, 4 cho Vận dụng cao.',
        'Dùng dấu - ở mục thiếu hoặc chưa chắc. Nếu chưa chắc bài, để cả mã bài lẫn mã dạng là -.',
        'Giữ nguyên dấu phân cách |. Ví dụ [[LMS:MÃ_BÀI|-|1]] khi biết bài nhưng chưa xác định dạng.',
        'Đừng tự tạo mã, đừng gắn nhiều thẻ cho một câu. Trả lại tệp DOCX đã chèn thẻ.',
        '',
        'Danh mục hiện tại từ Ngân hàng câu hỏi',
        ...lines,
    ].join('\n')
}

export function TeacherClassificationPrompt() {
    const [busy, setBusy] = useState(false)
    const [fallback, setFallback] = useState('')
    const [status, setStatus] = useState('')

    useEffect(() => {
        if (!status) return
        const timeout = window.setTimeout(() => setStatus(''), 4500)
        return () => window.clearTimeout(timeout)
    }, [status])

    async function copy(value: string) {
        try {
            await navigator.clipboard.writeText(value)
            setFallback('')
            setStatus('Đã sao chép vào clipboard')
        } catch {
            setFallback(value)
        }
    }

    async function fetchPrompt() {
        setBusy(true)
        setFallback('')
        setStatus('')
        try {
            const tree = await readFolders('questions', new AbortController().signal)
            const value = buildPrompt(tree)
            if (value) await copy(value)
            else setStatus('Chưa có bài nào trong cây Ngân hàng câu hỏi.')
        } catch {
            setStatus('Chưa tải được cây kiến thức. Bấm Lấy prompt để thử lại.')
        } finally {
            setBusy(false)
        }
    }

    return <>
        <button type="button" className={b.outline + ' ' + b.promptButton} disabled={busy} aria-busy={busy}
            onClick={() => void fetchPrompt()}>
            <ClipboardCopy aria-hidden="true" />{busy ? 'Đang lấy prompt…' : 'Lấy prompt'}
        </button>
        <span role="status" className={status ? b.promptToast : undefined}>{status}</span>
        {fallback && <TeacherBankDialog icon={ClipboardCopy} title="Sao chép prompt" close={() => setFallback('')} wide>
            <p>Trình duyệt chưa cho sao chép tự động. Cô có thể chọn và sao chép đoạn dưới.</p>
            <textarea className={b.promptText} aria-label="Prompt gắn nhãn đề Word" readOnly value={fallback}
                rows={14} onFocus={event => event.currentTarget.select()} />
            <div className={dialogFooter}>
                <button type="button" className={primaryButton}
                    onClick={() => void copy(fallback)}>Thử sao chép lại</button>
            </div>
        </TeacherBankDialog>}
    </>
}
