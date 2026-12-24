import { downloadBlob } from '../../../../lib/downloadBlob'
import { saveWorkbook } from '../../../../lib/workbook'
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
    const passwords = result.passwords
    if (!passwords) return
    await saveWorkbook('Tài khoản học sinh', [{
        name: 'Tài khoản học sinh',
        columns: [{ label: 'Họ và tên', width: 32 }, { label: 'Lớp', width: 24 }, { label: 'SĐT đăng nhập', width: 18 },
            { label: 'Mật khẩu ban đầu', width: 22 }],
        rows: result.rows.map((r, i) => [r.name, r.classroom || unassigned, r.phone, passwords[i]]),
    }])
}
