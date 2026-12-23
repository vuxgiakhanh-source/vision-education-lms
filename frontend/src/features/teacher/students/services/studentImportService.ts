import { downloadBlob } from '../../../../lib/downloadBlob'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { unassigned } from '../studentRows'

const url = '/teacher/students'

export type ImportResult = {
    fingerprint: string
    rows: { line: number; class_id: number | null; name: string; phone: string; parent: string; date_of_birth?: string | null; grade: string; school: string; classroom: string; errors: string[] }[]
    passwords: string[] | null
}

export async function downloadTemplate() {
    const { data } = await authenticatedApi.get<Blob>(url + '/imports/template', { responseType: 'blob' })
    downloadBlob(data, 'Mau-nhap-hoc-sinh.xlsx')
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
    await writeExcelFile([['Họ tên', 'SĐT đăng nhập', 'Mật khẩu ban đầu', 'Lớp'], ...data], {
        columns: [34, 22, 26, 26].map(width => ({ width })), stickyRowsCount: 1,
    }).toFile('Tai-khoan-hoc-sinh.xlsx')
}
