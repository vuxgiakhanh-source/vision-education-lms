import type { TuitionCharge } from '../finance'
import { formatCenterDate } from '../../../../lib/date'
import { methods, type Receipt } from '../types/receipt'

const names = [
    'Nguyễn Minh An',
    'Trần Linh Chi',
    'Lê Hương Giang',
    'Phạm Minh Khang',
    'Vũ Bảo Ngọc',
    'Đỗ Hoàng Nam',
    'Trần Ngọc Mai',
    'Lê Thu Hà',
]
export const groups = ['12A', '12B', '12C', '12D', '11A', '11B', '11C', '10A', '10B', '10C']
const students = groups.flatMap((group, i) =>
    Array.from({ length: [28, 26, 22, 20, 24, 23, 25, 24, 21, 19][i] }, (_, j) => {
        const number = i * 30 + j + 1
        return {
            id: 'HS' + String(number).padStart(3, '0'),
            name: names[number - 1] ?? 'Học sinh mẫu ' + number,
            group,
            number,
        }
    }),
)

// Fixture only. Real billing rules have not been agreed.
function fees(number: number) {
    const sessions = number % 5 === 0 ? 7 : 8
    return { sessions, expected: sessions * 240_000 }
}

export function createPreview() {
    const today = formatCenterDate(new Date())
    const [year, month] = today.split('-').map(Number)
    const months = Array.from({ length: 6 }, (_, i) =>
        new Date(Date.UTC(year, month - 6 + i, 1)).toISOString().slice(0, 7),
    )
    const receipts: Receipt[] = []
    months.forEach((key, index) => {
        students.forEach(({ number, id }) => {
            const rank = (number * 7 + Math.floor(number / 30) * 3) % 20
            if (rank < [5, 4, 2, 3, 1, 4][index]) return
            const amount = rank === 7 ? 900_000 : fees(number).expected
            const day = Math.min((number % 24) + 1, key === months[5] ? Number(today.slice(-2)) : 24)
            receipts.push({
                id: receipts.length + 1,
                studentId: id,
                month: key,
                date: key + '-' + String(day).padStart(2, '0'),
                amount,
                method: methods[number % 2],
                note: '',
            })
        })
    })
    return { months, receipts, today }
}

export function previewCharges(month: string): TuitionCharge[] {
    return students.map((student) => {
        const { expected, sessions } = fees(student.number)
        const missed =
            (student.number * 7 + Number(month.slice(-2))) % 10 <
            [2, 4, 6, 9, 3, 8, 5, 6, 4, 7][Math.floor(student.number / 30)]
                ? 1
                : 0
        return { ...student, sessions, attended: sessions - missed, expected }
    })
}
