import examReview from '../../../../../../components/exams/examReviewClasses'
import { useState } from 'react'
import { useTeacherFolders } from '../../../../materials/components/TeacherFolders'
import type { QuestionClassification } from '../services/reviewPaperService'

export function TeacherReviewQuestionTags({ value, onChange, folders }: {
    value?: QuestionClassification
    onChange: (value?: QuestionClassification) => void
    folders: ReturnType<typeof useTeacherFolders>
}) {
    const [field, setField] = useState<'knowledge' | 'type'>()
    const lessons = folders.options.filter(node => node.kind === 'folder' && node.depth === 2)
    const lesson = lessons.find(node => node.id === value?.knowledge_id)
    const types = folders.options.filter(node => node.kind === 'type' && node.parent === lesson?.id)
    const type = types.find(node => node.id === value?.type_id)

    return <div className={examReview.tags}>
        <div>
            <button type="button" aria-expanded={field === 'knowledge'}
                onClick={() => setField(field === 'knowledge' ? undefined : 'knowledge')}>
                {lesson?.name ?? (value ? 'Bài kiến thức cần kiểm tra' : 'Chọn kiến thức')}
            </button>
            <button type="button" aria-expanded={field === 'type'} disabled={!lesson}
                onClick={() => setField(field === 'type' ? undefined : 'type')}>
                {type?.name ?? 'Chọn dạng bài'}
            </button>
        </div>
        {field === 'knowledge' && <label>Bài kiến thức
            <select aria-label="Bài kiến thức" value={lesson?.id ?? ''} onChange={event => {
                const knowledge_id = event.target.value
                onChange(knowledge_id ? { knowledge_id, type_id: knowledge_id === lesson?.id ? type?.id ?? null : null } : undefined)
                setField(undefined)
            }}>
                <option value="">Chưa xếp kiến thức</option>
                {lessons.map(node => <option value={node.id} key={node.id}>{node.label}</option>)}
            </select>
            {!lessons.length && <small>Tạo Chương và Bài trong cây Ngân hàng câu hỏi để dùng ở đây.</small>}
        </label>}
        {field === 'type' && lesson && <label>Dạng bài
            <select aria-label="Dạng bài" value={type?.id ?? ''} onChange={event => {
                onChange({ knowledge_id: lesson.id, type_id: event.target.value || null })
                setField(undefined)
            }}>
                <option value="">Chưa xếp dạng</option>
                {types.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
            </select>
            {!types.length && <small>Bài này chưa có dạng trong Ngân hàng câu hỏi.</small>}
        </label>}
    </div>
}
