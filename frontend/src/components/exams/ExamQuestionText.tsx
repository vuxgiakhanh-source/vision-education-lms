'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MathFormula } from '../../lib/math'
import type { ExamQuestionBlock } from './examPaperTypes'
import styles from './ExamPaper.module.css'

export type LoadExamImage = (reference: string, signal: AbortSignal) => Promise<Blob>

export function ExamQuestionTable<Block>({ rows, renderCell }: {
    rows: Block[][][]
    renderCell: (blocks: Block[]) => ReactNode
}) {
    return <div className={styles.questionTableScroll} role="region" aria-label="Bảng trong đề" tabIndex={0}>
        <table className={styles.questionTable}>
            <tbody>
                {rows.map((row, rowIndex) => <tr key={rowIndex}>
                    {row.map((cell, columnIndex) => <td key={columnIndex}>{renderCell(cell)}</td>)}
                </tr>)}
            </tbody>
        </table>
    </div>
}

function QuestionImage({ reference, loadImage, alt, lazy }: {
    reference: string
    loadImage: LoadExamImage
    alt: string
    lazy: boolean
}) {
    const [url, setUrl] = useState<string | 'failed' | null>(null)
    const [nearViewport, setNearViewport] = useState(!lazy)
    const placeholder = useRef<HTMLSpanElement>(null)
    useEffect(() => {
        if (nearViewport || !placeholder.current) return
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) setNearViewport(true)
        }, { rootMargin: '200px' })
        observer.observe(placeholder.current)
        return () => observer.disconnect()
    }, [nearViewport])
    useEffect(() => {
        if (!nearViewport) return
        const controller = new AbortController()
        let objectUrl: string | undefined
        void loadImage(reference, controller.signal).then(blob => {
            if (controller.signal.aborted) return
            objectUrl = URL.createObjectURL(blob)
            setUrl(objectUrl)
        }).catch(() => {
            if (!controller.signal.aborted) setUrl('failed')
        })
        return () => {
            controller.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [reference, loadImage, nearViewport])

    if (url === 'failed') return <span role="status">[Không tải được hình]</span>
    if (!url) return <span ref={placeholder}>{nearViewport ? 'Đang tải hình…' : '[Hình minh họa]'}</span>

    return <img className={styles.questionImage} src={url} alt={alt} onError={() => setUrl('failed')} />
}

export function ExamQuestionText({ blocks, edit, loadImage, lazyImages = false }: {
    blocks?: ExamQuestionBlock[]
    edit?: string
    loadImage: LoadExamImage
    lazyImages?: boolean
}) {
    const editedText = edit?.split(/(\$[^$]+\$)/).map((part, index) =>
        part.startsWith('$') && part.endsWith('$') ? <MathFormula key={index} latex={part.slice(1, -1)} /> : part,
    )
    const originalBlocks = edit === undefined ? blocks : blocks?.filter(block => block.kind !== 'text' && !block.latex)
    return <>{editedText}{originalBlocks?.map((block, index) => {
        if (block.kind === 'table' && block.rows) return <ExamQuestionTable key={index} rows={block.rows}
            renderCell={cell => <ExamQuestionText blocks={cell} loadImage={loadImage} lazyImages={lazyImages} />} />
        if (block.latex && block.kind === 'formula') return <MathFormula key={index} latex={block.latex} />
        if (block.kind !== 'text' && block.ref) return <QuestionImage key={`${index}:${block.ref}`} reference={block.ref}
            loadImage={loadImage} lazy={lazyImages} alt={block.text || (block.kind === 'formula' ? 'Công thức trong đề' : 'Hình minh họa trong đề')} />
        return <span key={index}>{block.kind === 'text' ? block.text : '[Hình hoặc công thức chưa hiển thị]'}</span>
    })}</>
}
