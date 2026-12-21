// One slot per requested question. A narrower row may displace an earlier
// match only if the displaced slot can still get a different question.
export function matchMatrix(rows: { count: number; ids: string[] }[]) {
    const taken = new Map<string, number>()
    const slots = rows.flatMap((row, index) => Array<number>(row.count).fill(index))
    const result: string[] = []
    function assign(slot: number, seen: Set<string>): boolean {
        for (const id of rows[slots[slot]].ids) {
            if (seen.has(id)) continue
            seen.add(id)
            const earlier = taken.get(id)
            if (earlier === undefined || assign(earlier, seen)) {
                taken.set(id, slot)
                result[slot] = id
                return true
            }
        }
        return false
    }
    for (let slot = 0; slot < slots.length; slot++) {
        if (!assign(slot, new Set())) return { failed: slots[slot], result: [] }
    }
    return { failed: -1, result }
}
