export const allExamsId = 'all'

export const sampleExams = [
    { id: allExamsId, name: 'Tất cả kỳ thi' },
    { id: 'exam-03', name: 'Đề luyện thi số 03' },
    { id: 'exam-02', name: 'Đề luyện thi số 02' },
]

export const sampleClasses = [
    { id: '12a', name: 'Lớp 12A' },
    { id: '12b', name: 'Lớp 12B' },
]

const students = {
    '12a': [
        'Nguyễn Minh An', 'Trần Linh Chi', 'Lê Hương Giang', 'Phạm Tuấn Hải', 'Đỗ Ngọc Mai', 'Hà Minh Khang',
        'Ngô Bảo Ngọc', 'Lý Thanh Tùng', 'Võ Hà Anh', 'Phan Minh Quân', 'Đặng Thu Hằng', 'Lê Đức Anh',
        'Trịnh Phương Thảo', 'Hoàng Anh Duy', 'Lâm Tiến Đạt', 'Bùi Diệu Linh', 'Vũ Quốc Bảo', 'Mai Thảo Vy',
    ],
    '12b': [
        'Vũ Minh Anh', 'Bùi Khánh Linh', 'Nguyễn Hải Nam', 'Lê Hà My', 'Mai Quang Huy', 'Trần Gia Hân',
        'Đỗ Minh Khang', 'Phạm Ngọc Hân', 'Võ Trung Kiên', 'Trịnh Mai Phương', 'Đặng Bảo Trâm', 'Lâm Anh Tú',
        'Ngô Thuỳ Dương', 'Phan Quốc Việt', 'Hoàng Gia Bảo', 'Lý Thùy Trang', 'Nguyễn Đức Minh', 'Trần Ngọc Ánh',
    ],
}

type ClassId = keyof typeof students
type Result = readonly [score: number, seconds: number]

const results: Record<string, Record<ClassId, readonly Result[]>> = {
    'exam-03': {
        '12a': [[9.75, 1484], [9.50, 1568], [9.25, 1681], [9, 1758], [8.75, 1807], [8.50, 1862]],
        '12b': [[9.50, 1514], [9.25, 1638], [9, 1711], [8.75, 1768], [8.50, 1827], [8.25, 1852]],
    },
    'exam-02': {
        '12a': [[9, 1570], [9.25, 1674], [8.25, 1840], [9.50, 1647], [8.75, 1736], [8.50, 1869]],
        '12b': [[8.75, 1790], [9.50, 1663], [9.25, 1607], [9, 1797], [8.50, 1803], [8, 1882]],
    },
}

export function getSampleLeaderboard(examId: string, classId: ClassId) {
    const selectedExam = results[examId]
    const selectedExams = examId === allExamsId ? Object.values(results) : selectedExam ? [selectedExam] : []
    if (!selectedExams.length) return []

    return students[classId].map((name, index) => {
        let totalScore = 0
        let totalSeconds = 0
        for (const exam of selectedExams) {
            const entries = exam[classId]
            const [score, seconds] = entries[index] ?? [7.75 - (index - entries.length) * .25, 1890 + index * 17]
            totalScore += score
            totalSeconds += seconds
        }
        return {
            name,
            isSelf: classId === '12a' && index === 5,
            score: totalScore / selectedExams.length,
            seconds: totalSeconds / selectedExams.length,
        }
    }).sort((a, b) => b.score - a.score || a.seconds - b.seconds)
}
