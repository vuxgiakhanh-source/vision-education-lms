type ExamClass = { class_id: number | null; class_name: string | null }

export function examClassKey(row: ExamClass) {
    return String(row.class_id ?? 'individual')
}

// Dùng mã lớp làm khóa. Chỉ thêm mã vào nhãn khi có nhiều lớp cùng tên.
export function examClassLabels(rows: ExamClass[], missing: string) {
    const names = new Map(rows.map(row => [examClassKey(row), row.class_name ?? missing]))
    const counts = new Map<string, number>()
    for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
    for (const [id, name] of names) {
        if (id !== 'individual' && counts.get(name)! > 1) names.set(id, name + ' · #' + id)
    }
    return new Map([...names].sort((a, b) => a[1].localeCompare(b[1], 'vi', { numeric: true })))
}
