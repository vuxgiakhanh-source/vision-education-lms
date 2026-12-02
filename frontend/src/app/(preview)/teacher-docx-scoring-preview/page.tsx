import { notFound } from 'next/navigation'
import { DocxScoringPreview } from './DocxScoringPreview'

export default function TeacherDocxScoringPreviewPage() {
    if (process.env.NODE_ENV !== 'development') notFound()

    return <DocxScoringPreview />
}
