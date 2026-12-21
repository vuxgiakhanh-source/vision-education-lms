import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Scope = 'documents' | 'questions'
export type Folder = { id: string; name: string; parent: string; kind: 'folder' | 'type' }
export type Tree = { nodes: Folder[]; version: number; assignments: Record<string, string> }

export async function readFolders(scope: Scope, signal: AbortSignal) {
    return (await authenticatedApi.get<Tree>('/teacher/materials/folders/' + scope, { signal })).data
}

export async function saveFolders(scope: Scope, tree: Tree) {
    return (await authenticatedApi.put<Tree>('/teacher/materials/folders/' + scope, tree)).data
}

export function folderIndex(nodes: Folder[]) {
    const children = new Map<string, Folder[]>()
    for (const node of nodes) {
        const list = children.get(node.parent) ?? []
        list.push(node)
        children.set(node.parent, list)
    }
    const paths = new Map<string, Folder[]>()
    function visit(parent: string, path: Folder[]) {
        for (const node of children.get(parent) ?? []) {
            const next = [...path, node]
            paths.set(node.id, next)
            visit(node.id, next)
        }
    }
    for (const grade of ['10', '11', '12']) visit(grade, [])
    return { paths, children }
}
