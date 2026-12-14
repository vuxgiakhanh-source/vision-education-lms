export type GradeFilePreview = {
    id: string
    name: string
    description: string
    kind: string
    size: number
    updatedAt: Date
    folders: string[]
    file?: File
    sharedClassIds?: string[]
}
