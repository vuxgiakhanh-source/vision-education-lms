import { Check, LockKeyhole, Star, TriangleAlert } from 'lucide-react'

export function previewStatus(student: { alert: boolean; score: string }) {
    if (student.alert) return 'Cần theo dõi'
    if (student.score === '—') return 'Chưa đánh giá'
    // Minh họa nhãn trong danh sách mẫu, chưa dùng để xếp loại dữ liệu thật.
    return Number(student.score.replace(',', '.')) >= 9 ? 'Xuất sắc' : 'Bình thường'
}

const labels = {
    'Đã khóa': [LockKeyhole, 'bg-amber-50 text-amber-800'],
    'Đang học': [Check, 'bg-green-50 text-green-800'],
    'Chưa xếp lớp': [null, 'bg-amber-50 text-amber-800'],
    'Đã học xong': [Check, 'bg-blue-50 text-blue-800'],
    'Đã nghỉ học': [null, 'bg-slate-100 text-slate-600'],
    'Cần theo dõi': [TriangleAlert, 'bg-amber-50 text-amber-800'],
    'Xuất sắc': [Star, 'bg-blue-50 text-blue-800'],
    'Bình thường': [Check, 'bg-green-50 text-green-800'],
    'Chưa đánh giá': [null, 'bg-slate-100 text-slate-600'],
} as const

export function TeacherStudentStatus({ status }: { status: keyof typeof labels }) {
    const [Icon, color] = labels[status]
    return (
        <span
            className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold whitespace-nowrap ${color}`}
        >
            {Icon && <Icon size={14} aria-hidden="true" />}
            {status}
        </span>
    )
}
