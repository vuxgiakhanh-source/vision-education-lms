import { Fragment, useEffect, useState } from 'react'
import { ExamQuestionTable, startsNewLine, useMetafileDisplaySize } from './ExamQuestionText'
import { MathFormula } from '../../lib/math'
import { loadDocxReviewImage, type DocxReviewBlock } from './examSourceService'

export function ExamDocxBlocks({ blocks, sourceFileId }: { blocks: DocxReviewBlock[]; sourceFileId: number }) {
    return blocks.map((block, index) => {
        if (block.kind === 'table' && block.rows) return <ExamQuestionTable key={index} rows={block.rows}
            renderCell={cell => <ExamDocxBlocks blocks={cell} sourceFileId={sourceFileId} />} />
        // NFC lần nữa ở trình duyệt: đề gõ bằng "Unicode tổ hợp" mà dữ liệu đến chưa chuẩn hóa thì font serif vẽ
        // dấu rời ("đồ` thị"). Backend đã chuẩn hóa; đây là lớp an toàn cho kết quả cũ hoặc nguồn khác.
        if (block.kind === 'text') {
            const text = <span key={index}>{block.text.normalize('NFC')}</span>
            return startsNewLine(blocks, index) ? <Fragment key={index}><br />{text}</Fragment> : text
        }
        // Công thức đã đổi được sang LaTeX thì vẽ bằng KaTeX: rõ hơn ảnh xem trước của MathType và không cần tải ảnh.
        if (block.kind === 'formula' && block.latex) return <MathFormula key={index} latex={block.latex} className="exam-docx-math" />
        if (block.ref) {
            return <DocxImage key={index} sourceFileId={sourceFileId} reference={block.ref} formula={block.kind === 'formula'} latex={block.latex} />
        }
        return <DocxAssetFallback key={index} latex={block.latex} />
    })
}

function DocxAssetFallback({ latex }: { latex: string }) {
    return latex ? <MathFormula latex={latex} className="exam-docx-math" /> : <span className="exam-docx-asset">[Đối chiếu ảnh hoặc công thức trong Word]</span>
}

function DocxImage({ sourceFileId, reference, formula, latex }: {
    sourceFileId: number
    reference: string
    formula: boolean
    latex: string
}) {
    const [url, setUrl] = useState<string | 'failed' | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        let imageUrl: string | undefined
        void loadDocxReviewImage(sourceFileId, reference, controller.signal).then(
            (image) => {
                if (controller.signal.aborted) return
                imageUrl = URL.createObjectURL(image)
                setUrl(imageUrl)
            },
            () => { if (!controller.signal.aborted) setUrl('failed') },
        )
        return () => {
            controller.abort()
            if (imageUrl) URL.revokeObjectURL(imageUrl)
        }
    }, [sourceFileId, reference])
    const displaySize = useMetafileDisplaySize(reference)
    if (url === null) return <span className="exam-docx-asset">Đang mở ảnh…</span>
    if (url === 'failed') return <DocxAssetFallback latex={latex} />
    return <img className="exam-docx-inline-image" src={url} alt={formula ? latex || 'Công thức trong tệp Word' : 'Hình trong tệp Word'}
        style={displaySize.style} onLoad={displaySize.onLoad} onError={() => setUrl('failed')} />
}
