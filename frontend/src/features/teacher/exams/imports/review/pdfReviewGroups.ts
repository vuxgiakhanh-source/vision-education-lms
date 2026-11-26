import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfReviewSection } from '../sourceFileService'

type PdfExamHeading = { id: string; label: string; page: number; top: number }
type PdfExamGroup = { label: string; sections: PdfReviewSection[] }

export async function readPdfExamHeadings(pdf: PDFDocumentProxy, signal: AbortSignal): Promise<PdfExamHeading[]> {
    const headings: PdfExamHeading[] = []
    for (let number = 1; number <= pdf.numPages; number++) {
        signal.throwIfAborted()
        const page = await pdf.getPage(number)
        const viewport = page.getViewport({ scale: 1 })
        const { items } = await page.getTextContent()
        let line = ''
        let top: number | undefined

        function addHeading() {
            const label = line.normalize('NFC').trim()
            const match = /^ĐỀ\s+(?:SỐ\s+)?(\d+)(?=\s|[:.)–-]|$)/iu.exec(label)
            if (match && top !== undefined && headings.at(-1)?.id !== match[1]) {
                headings.push({ id: match[1], label, page: number, top })
            }
            line = ''
            top = undefined
        }

        for (const item of items) {
            if (!('str' in item)) continue
            if (top === undefined && item.str.trim()) {
                const [, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
                top = Math.max(0, baseline - item.height - 3)
            }
            line += item.str
            if (item.hasEOL) addHeading()
        }
        addHeading()
    }
    return headings
}

export function groupPdfReviewSections(sections: PdfReviewSection[], headings: PdfExamHeading[]): PdfExamGroup[] {
    const groups: PdfExamGroup[] = [
        { label: headings.length ? 'Các câu đầu tài liệu' : 'Đề trong PDF', sections: [] },
        ...headings.map(({ label }) => ({ label, sections: [] })),
    ]
    for (const section of sections) {
        const parts = new Map<number, PdfReviewSection>()
        for (const question of section.questions) {
            const heading = headings.findLastIndex(({ page, top }) => page < question.page || (page === question.page && top <= question.top))
            const groupIndex = heading + 1
            let part = parts.get(groupIndex)
            if (!part) {
                part = { ...section, questions: [] }
                parts.set(groupIndex, part)
                groups[groupIndex].sections.push(part)
            }
            part.questions.push(question)
        }
    }
    return groups.filter((group) => group.sections.length > 0)
}
