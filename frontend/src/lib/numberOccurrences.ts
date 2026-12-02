/** Vị trí của từng số lặp, tính từ 1. Số xuất hiện một lần không cần chú thích. */
export function numberOccurrences(numbers: number[]) {
    const duplicates = new Set<number>()
    const seen = new Map<number, number>()
    for (const number of numbers) {
        if (seen.has(number)) duplicates.add(number)
        else seen.set(number, 0)
    }
    return numbers.map(number => {
        if (!duplicates.has(number)) return null
        const occurrence = (seen.get(number) ?? 0) + 1
        seen.set(number, occurrence)
        return occurrence
    })
}
