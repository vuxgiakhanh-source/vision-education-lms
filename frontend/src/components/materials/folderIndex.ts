export function folderIndex<T extends { id: string; parent: string }>(nodes: T[]) {
    const children = new Map<string, T[]>()
    for (const node of nodes) {
        const list = children.get(node.parent) ?? []
        list.push(node)
        children.set(node.parent, list)
    }
    const paths = new Map<string, T[]>()
    function visit(parent: string, path: T[]) {
        for (const node of children.get(parent) ?? []) {
            const next = [...path, node]
            paths.set(node.id, next)
            visit(node.id, next)
        }
    }
    for (const grade of ['10', '11', '12']) visit(grade, [])
    return { paths, children }
}
