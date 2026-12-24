import { Check, LockKeyhole, TriangleAlert } from 'lucide-react'

const labels = {
    'Đã khóa': [LockKeyhole, 'bg-amber-50 text-amber-800'],
    'Đang học': [Check, 'bg-green-50 text-green-800'],
    'Chưa xếp lớp': [null, 'bg-amber-50 text-amber-800'],
    'Đã học xong': [Check, 'bg-blue-50 text-blue-800'],
    'Đã nghỉ học': [null, 'bg-slate-100 text-slate-600'],
    'Cần theo dõi': [TriangleAlert, 'bg-amber-50 text-amber-800'],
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
