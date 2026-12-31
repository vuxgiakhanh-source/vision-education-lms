import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Scope = 'documents' | 'questions'
export type Folder = { id: string; name: string; parent: string; kind: 'folder' | 'type' }
export type Tree = { nodes: Folder[]; version: number; assignments: Record<string, string> }

export async function readFolders(scope: Scope, signal?: AbortSignal) {
    return (await authenticatedApi.get<Tree>('/teacher/materials/folders/' + scope, { signal })).data
}

export async function saveFolders(scope: Scope, tree: Tree) {
    return (await authenticatedApi.put<Tree>('/teacher/materials/folders/' + scope, tree)).data
}

export { folderIndex } from '../../../../components/materials/folderIndex'
