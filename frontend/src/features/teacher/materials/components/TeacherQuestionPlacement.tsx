import { TeacherAddFolder } from './TeacherAddFolder'
import type { useTeacherFolders } from './TeacherFolders'

/** Chọn Chương, Bài, Dạng trong cây kiến thức chung. `value` là mục sâu nhất đã chọn. */
export function TeacherQuestionPlacement({ folders, grade, value, change, oldTopic }: {
    folders: ReturnType<typeof useTeacherFolders>
    grade: string
    value: string
    change: (id: string) => void
    /** Chủ đề gõ tay của câu cũ chưa xếp vào cây. */
    oldTopic?: string
}) {
    const nodes = folders.all.filter(node => node.grade === grade)
    const selected = nodes.find(node => node.id === value)
    const path = selected ? [...selected.ancestorIds, selected.id] : []
    const folderPath = path.filter(id => nodes.find(node => node.id === id)?.kind === 'folder')
    const chapter = folderPath[0] ?? ''
    // Cây cũ có thể có bài lồng trong bài: ô Bài giữ bài sâu nhất.
    const lesson = folderPath.length > 1 ? folderPath[folderPath.length - 1] : ''
    const type = selected?.kind === 'type' ? selected.id : ''
    const chapters = nodes.filter(node => node.kind === 'folder' && node.depth === 1)
    const lessons = nodes.filter(node => node.kind === 'folder' && node.depth > 1 && node.ancestorIds[0] === chapter)
    const types = nodes.filter(node => node.kind === 'type' && node.parent === lesson)

    if (!folders.ready) return <p role="status">{folders.error || 'Đang tải chương, bài và dạng…'}</p>
    return <>
        {chapters.length > 0 && <label>
            Chương
            <select value={chapter} required={!oldTopic} onChange={event => change(event.target.value)}>
                <option value="">{oldTopic ? `Chưa xếp (đang ghi: ${oldTopic})` : 'Chọn chương'}</option>
                {chapters.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
            </select>
        </label>}
        {!chapters.length && <p>Khối {grade} chưa có chương nào. Thêm chương để lọc được câu hỏi.</p>}
        {!chapter && <TeacherAddFolder key={'chapter-' + grade} label="Thêm chương" start={!chapters.length} folders={folders}
            parent={grade} kind="folder" onAdded={change} />}
        {chapter && <>
            {lessons.length > 0 && <label>
                Bài
                <select value={lesson} onChange={event => change(event.target.value || chapter)}>
                    <option value="">Cả chương</option>
                    {lessons.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
                </select>
            </label>}
            {!lesson && <TeacherAddFolder key={'lesson-' + chapter} label="Thêm bài" folders={folders}
                parent={chapter} kind="folder" onAdded={change} />}
        </>}
        {lesson && <>
            {types.length > 0 && <label>
                Dạng
                <select value={type} onChange={event => change(event.target.value || lesson)}>
                    <option value="">Chưa xếp dạng</option>
                    {types.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
                </select>
            </label>}
            {!type && <TeacherAddFolder key={'type-' + lesson} label="Thêm dạng" folders={folders}
                parent={lesson} kind="type" onAdded={change} />}
        </>}
    </>
}
