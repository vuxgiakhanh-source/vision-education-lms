'use client'

import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react'
import { MathFormula } from '../../lib/math'
import type { ExamQuestionBlock } from './examPaperTypes'

export type LoadExamImage = (reference: string, signal: AbortSignal) => Promise<Blob>

export function ExamQuestionTable<Block>({ rows, renderCell }: {
    rows: Block[][][]
    renderCell: (blocks: Block[]) => ReactNode
}) {
    return <div className="min-w-0 max-w-full overflow-x-auto my-[.5rem]" role="region" aria-label="Bảng trong đề" tabIndex={0}>
        <table className="border-collapse [&_img]:max-w-full [&_img]:h-auto">
            <tbody>
                {rows.map((row, rowIndex) => <tr key={rowIndex}>
                    {row.map((cell, columnIndex) => <td key={columnIndex} className="min-w-[4rem] p-[.35rem] border border-current text-center max-[480.98px]:min-w-[2.75rem] max-[480.98px]:p-[.25rem] max-[480.98px]:wrap-anywhere">{renderCell(cell)}</td>)}
                </tr>)}
            </tbody>
        </table>
    </div>
}

const METAFILE_REFERENCE = /\.(wmf|emf)$/i

/** Ảnh WMF/EMF được backend đổi sang PNG ở 192 dpi (gấp đôi 96 dpi của CSS): hiển thị ở 1/2 kích thước điểm ảnh
 * để công thức cao bằng chữ trong dòng như trong Word. Trước khi biết kích thước thì tạm giới hạn cao 1,5em (vẫn
 * thấy chữ thay thế nếu ảnh hỏng) để dòng chữ không bị đẩy ra gấp đôi rồi co lại. Ảnh thường giữ kích thước gốc. */
export function useMetafileDisplaySize(reference: string): {
    style?: CSSProperties
    onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void
} {
    const [width, setWidth] = useState<number | null>(null)
    if (!METAFILE_REFERENCE.test(reference)) return {}
    return {
        style: width === null ? { maxBlockSize: '1.5em' } : { inlineSize: `${width}px` },
        onLoad: event => setWidth(Math.max(1, event.currentTarget.naturalWidth / 2)),
    }
}

function QuestionImage({ reference, loadImage, alt, lazy, formula }: {
    reference: string
    loadImage: LoadExamImage
    alt: string
    lazy: boolean
    formula: boolean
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
    const displaySize = useMetafileDisplaySize(reference)

    // Công thức nằm giữa câu: chỗ chờ và báo lỗi ngắn gọn để không làm vỡ dòng chữ.
    if (url === 'failed') return <span role="status">{formula ? '[Không tải được công thức]' : '[Không tải được hình]'}</span>
    if (!url) {
        if (formula) return <span ref={placeholder} className="inline-block min-w-[1.5em] text-[#64748b] text-[.85em] text-center" title="Đang tải công thức">
            {nearViewport ? '…' : '[công thức]'}
        </span>
        return <span ref={placeholder}>{nearViewport ? 'Đang tải hình…' : '[Hình minh họa]'}</span>
    }

    return <img className={formula ? 'inline-block max-w-full h-auto align-middle' : 'block max-w-full max-h-[min(17rem,35dvh)] h-auto my-[.45rem] object-contain'} src={url} alt={alt}
        style={displaySize.style} onLoad={displaySize.onLoad} onError={() => setUrl('failed')} />
}

/** Chỗ sang đoạn mới trong đề Word. Bộ đọc ghi đoạn mới bằng khối chữ "\n"; đề đọc trước đó không có khối này, nhưng
 * chữ trong một đoạn luôn nằm chung một khối nên hai khối chữ liền nhau là hai đoạn. Hình và bảng tự đứng riêng dòng. */
export function startsNewLine(blocks: { kind: ExamQuestionBlock['kind']; text: string }[], index: number): boolean {
    const block = blocks[index], previous = blocks[index - 1], next = blocks[index + 1]
    if (block.kind !== 'text' || !previous) return false
    const standsAlone = (item?: { kind: string }) => item?.kind === 'image' || item?.kind === 'table'
    if (block.text === '\n') return !standsAlone(previous) && !standsAlone(next)
    return previous.kind === 'text' && block.text.trim() !== '' && previous.text.trim() !== ''
}

/* Nội dung cô sửa (`content.edits`) là chữ thuần: công thức có LaTeX ghi dạng `$LaTeX$`, còn hình, bảng và công
 * thức chỉ có ảnh ghi bằng mốc `[[hình 1]]`, `[[bảng 1]]`, `[[công thức 2]]` để giữ đúng chỗ trong câu. Số đếm riêng
 * theo từng loại trên các khối của chính phần đó (thân câu hoặc một phương án), kể cả công thức đã có LaTeX, nên
 * không đổi khi công thức được bổ sung LaTeX sau này. Mốc chỉ trỏ được tới khối có sẵn của phần đó: mốc lạ hiện
 * nguyên chữ, không tải được ảnh nào ngoài đề. Grammar phải khớp `exams/domain/question_edits.py` ở backend. */
type EditableBlock = { kind: ExamQuestionBlock['kind']; text: string; latex: string }

const ASSET_LABELS = { image: 'hình', formula: 'công thức', table: 'bảng' } as const
const EDIT_PARTS = /(\$[^$]+\$|\[\[(?:hình|công thức|bảng) \d{1,3}\]\])/

export function assetTokens(blocks: EditableBlock[]): (string | null)[] {
    const counts = { image: 0, formula: 0, table: 0 }
    return blocks.map(block => {
        if (block.kind === 'text') return null
        counts[block.kind] += 1
        return `[[${ASSET_LABELS[block.kind]} ${counts[block.kind]}]]`
    })
}

/** Chữ đưa vào ô sửa khi cô chưa sửa phần này. */
export function questionEditText(blocks: EditableBlock[]): string {
    const tokens = assetTokens(blocks)
    return blocks.map((block, index) => {
        if (block.kind === 'text') return (block.text !== '\n' && startsNewLine(blocks, index) ? '\n' : '') + block.text.normalize('NFC')
        return block.kind === 'formula' && block.latex ? '$' + block.latex + '$' : tokens[index]
    }).join('')
}

export type QuestionEditPart<Block> = string | { latex: string } | { block: Block }

/** Tách nội dung đã sửa thành chữ, công thức `$...$` và khối gốc theo mốc. `rest`: khối ảnh/bảng/công thức chưa có
 * LaTeX mà nội dung sửa không có mốc (bản sửa cũ trước khi có mốc, hoặc cô lỡ xóa mốc), hiện tiếp sau phần chữ để
 * không mất. Công thức đã có LaTeX mà không có mốc thì coi như cô đã sửa hoặc bỏ nó trong chữ. */
export function splitQuestionEdit<Block extends EditableBlock>(edit: string, blocks: Block[]): {
    parts: QuestionEditPart<Block>[]
    rest: Block[]
} {
    const tokens = assetTokens(blocks)
    const byToken = new Map(tokens.flatMap((token, index) => token ? [[token, blocks[index]] as const] : []))
    const used = new Set<string>()
    const parts = edit.normalize('NFC').split(EDIT_PARTS).map((part, index): QuestionEditPart<Block> => {
        if (index % 2 === 0) return part
        if (part.startsWith('$')) return { latex: part.slice(1, -1) }
        const block = byToken.get(part)
        if (!block) return part
        used.add(part)
        return { block }
    }).filter(part => part !== '')
    const rest = blocks.filter((block, index) => block.kind !== 'text' && !block.latex && !used.has(tokens[index] ?? ''))
    return { parts, rest }
}

/** Bản sửa cũ: thêm mốc ở cuối cho các khối đang hiện sau phần chữ (đúng chỗ học sinh đang thấy), để cô thấy và
 * kéo về đúng chỗ, và để công thức được bổ sung LaTeX sau này vẫn có mốc mà hiện. Chỉ gọi một lần khi mở bản sửa,
 * không gọi lại theo từng lần gõ (gõ dở vào mốc sẽ bị thêm mốc mới ở cuối). */
export function questionEditWithMissingTokens(edit: string, blocks: EditableBlock[]): string {
    const tokens = assetTokens(blocks)
    const { rest } = splitQuestionEdit(edit, blocks)
    return edit + rest.map(block => tokens[blocks.indexOf(block)]).join('')
}

type ReferencedBlock = EditableBlock & { ref?: string }

/** Chuyển mốc của bản sửa từ các khối đã lưu sang các khối của lần đọc tệp mới (bộ đọc có thể tách khối khác đi
 * hoặc bổ sung LaTeX). Khối ghép theo `ref` (cùng tệp ảnh trong Word), khối không có ref (bảng) ghép theo loại, theo
 * thứ tự xuất hiện. Mốc của khối không còn trong lần đọc mới bị bỏ thay vì trỏ nhầm sang khối khác; trả về các
 * mốc đã bỏ để báo cô. Mốc nằm trong `$...$` là chữ của công thức, giữ nguyên. */
export function rebaseQuestionEdit(edit: string, saved: ReferencedBlock[], fresh: ReferencedBlock[]): {
    edit: string
    dropped: string[]
} {
    const identity = (blocks: ReferencedBlock[]) => {
        const seen = new Map<string, number>()
        return blocks.map(block => {
            if (block.kind === 'text') return null
            const key = block.ref ? 'ref:' + block.ref : 'kind:' + block.kind
            const occurrence = (seen.get(key) ?? 0) + 1
            seen.set(key, occurrence)
            return key + '#' + occurrence
        })
    }
    const freshTokens = assetTokens(fresh)
    const freshByIdentity = new Map(identity(fresh).flatMap((id, index) => id ? [[id, freshTokens[index]!] as const] : []))
    const savedIds = identity(saved)
    const mapping = new Map(assetTokens(saved).flatMap((token, index) => token ? [[token, freshByIdentity.get(savedIds[index]!)] as const] : []))
    const dropped: string[] = []
    const rebased = edit.normalize('NFC').split(EDIT_PARTS).map((part, index) => {
        if (index % 2 === 0 || part.startsWith('$')) return part
        const target = mapping.get(part)
        if (target) return target
        // Mốc không trỏ tới khối nào của bản đã lưu thì vốn đã hiện nguyên chữ: giữ nguyên.
        if (!mapping.has(part)) return part
        dropped.push(part)
        return ''
    }).join('')
    return { edit: rebased, dropped }
}

export function ExamQuestionText({ blocks, edit, loadImage, lazyImages = false }: {
    blocks?: ExamQuestionBlock[]
    edit?: string
    loadImage: LoadExamImage
    lazyImages?: boolean
}) {
    const renderBlock = (block: ExamQuestionBlock, key: string | number) => {
        if (block.kind === 'table' && block.rows) return <ExamQuestionTable key={key} rows={block.rows}
            renderCell={cell => <ExamQuestionText blocks={cell} loadImage={loadImage} lazyImages={lazyImages} />} />
        if (block.latex && block.kind === 'formula') return <MathFormula key={key} latex={block.latex} />
        if (block.kind !== 'text' && block.ref) return <QuestionImage key={`${key}:${block.ref}`} reference={block.ref}
            loadImage={loadImage} lazy={lazyImages} formula={block.kind === 'formula'} alt={block.text || (block.kind === 'formula' ? 'Công thức trong đề' : 'Hình minh họa trong đề')} />
        return <span key={key}>{block.kind === 'text' ? block.text : '[Hình hoặc công thức chưa hiển thị]'}</span>
    }
    if (edit === undefined) return <>{blocks?.map((block, index) => startsNewLine(blocks, index)
        ? <Fragment key={index}><br />{renderBlock(block, index)}</Fragment> : renderBlock(block, index))}</>
    const { parts, rest } = splitQuestionEdit(edit, blocks ?? [])
    return <>{parts.map((part, index) => {
        if (typeof part === 'string') return <span key={index} className="whitespace-pre-line">{part}</span>
        if ('latex' in part) return <MathFormula key={index} latex={part.latex} />
        return renderBlock(part.block, `edit-${index}`)
    })}{rest.map((block, index) => renderBlock(block, `rest-${index}`))}</>
}
