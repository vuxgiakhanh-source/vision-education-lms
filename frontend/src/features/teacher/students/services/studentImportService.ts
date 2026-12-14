import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { empty, unassigned, type Row } from '../studentRows'

const url = '/teacher/students'
type DirectoryEntry = {
    id: number
    full_name: string
    phone_number: string
    parent_phone: string | null
    school_name: string | null
    classroom: string | null
    grade: number
}

export async function directory(signal: AbortSignal): Promise<Row[]> {
    const { data } = await authenticatedApi.get<DirectoryEntry[]>(url, { signal })
    return data.map(student => {
        const group = student.classroom ?? unassigned
        return {
            ...empty, id: 'HS' + student.id, name: student.full_name, group,
            profile: {
                name: student.full_name, phone: student.phone_number,
                guardian: student.parent_phone ?? 'Chưa cập nhật',
                meta: [group, 'Khối ' + student.grade, student.school_name].filter(Boolean).join(' · '),
                percent: 0, present: 'Chưa có dữ liệu', score: '—', alert: false,
                other: '—', note: '', records: [],
            },
        }
    })
}

export type ImportResult = {
    fingerprint: string
    rows: { line: number; name: string; phone: string; parent: string; grade: string; school: string; classroom: string; errors: string[] }[]
    passwords: string[] | null
}

export async function downloadTemplate() {
    const { data } = await authenticatedApi.get<Blob>(url + '/imports/template', { responseType: 'blob' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(data)
    a.download = 'Mau-nhap-hoc-sinh.xlsx'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export async function uploadStudents(file: File, fingerprint?: string) {
    const form = new FormData()
    form.append('file', file)
    if (fingerprint) form.append('fingerprint', fingerprint)
    return (await authenticatedApi.postForm<ImportResult>(url + '/imports', form, { timeout: 300000 })).data
}

export async function downloadAccounts(result: ImportResult) {
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    const passwords = result.passwords
    if (!passwords) return
    const data = result.rows.map((r, i) => [r.name, r.phone, passwords[i], r.classroom || unassigned])
    await writeExcelFile([['Họ tên', 'SĐT đăng nhập', 'Mật khẩu tạm', 'Lớp'], ...data], {
        columns: [34, 22, 26, 26].map(width => ({ width })), stickyRowsCount: 1,
    }).toFile('Tai-khoan-hoc-sinh.xlsx')
}
