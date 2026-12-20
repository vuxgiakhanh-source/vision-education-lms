export type GradeFilePreview = {
    id: string
    grade?: number
    name: string
    description: string
    kind: string
    size: number
    updatedAt: Date
    folders: string[]
    file?: File
    sharedClassIds?: string[]
}
