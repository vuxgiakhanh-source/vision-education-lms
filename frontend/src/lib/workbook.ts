import type { SheetData } from 'write-excel-file/browser'

export type CellValue = string | number | null | undefined
/** Cột tiền và cột số nhận cả chữ (ví dụ "Thiếu đơn giá"), cột ngày nhận chuỗi YYYY-MM-DD. */
export type WorkbookColumn = { label: string; width: number; kind?: 'money' | 'number' | 'date' }
export type WorkbookSheet = { name: string; columns: WorkbookColumn[]; rows: CellValue[][]; total?: CellValue[] }

const line = { borderStyle: 'thin', borderColor: '#C9D8EE', alignVertical: 'center' } as const

function cell(value: CellValue, kind: WorkbookColumn['kind'], bold: boolean) {
    const style = { ...line, ...(bold && { fontWeight: 'bold', backgroundColor: '#EAF1FB' } as const) }
    if (value == null || value === '') return { ...style }
    if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return { ...style, value: new Date(value + 'T00:00:00Z'), format: 'dd/mm/yyyy', align: 'center' } as const
    }
    if (typeof value === 'number') return { ...style, value, align: 'right', ...(kind === 'money' && { format: '#,##0' }) } as const
    return { ...style, value, wrap: true, ...(kind && { align: kind === 'date' ? 'center' : 'right' } as const) } as const
}

/** Khuôn chung cho mọi tệp Excel tạo ở trình duyệt: tiêu đề xanh đậm, kẻ ô, số và ngày đúng kiểu. */
export async function saveWorkbook(fileName: string, sheets: WorkbookSheet[]) {
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    await writeExcelFile(sheets.map(sheet => ({
        sheet: sheet.name,
        stickyRowsCount: 1,
        columns: sheet.columns.map(({ width }) => ({ width })),
        data: [
            sheet.columns.map(({ label }) => ({
                ...line, value: label, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: '#184482', align: 'center', wrap: true,
            })),
            ...sheet.rows.map(row => row.map((value, i) => cell(value, sheet.columns[i].kind, false))),
            ...(sheet.total ? [sheet.total.map((value, i) => cell(value, sheet.columns[i].kind, true))] : []),
        ] as SheetData,
    }))).toFile(fileName + '.xlsx')
}
