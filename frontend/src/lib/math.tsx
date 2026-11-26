'use client'

import 'katex/dist/katex.min.css'

import katex from 'katex'
import { useMemo } from 'react'

/**
 * Vẽ một công thức LaTeX nằm trong dòng chữ (đề thi, phiếu trả lời).
 * LaTeX lỗi hoặc lệnh lạ không làm vỡ trang: KaTeX tô đỏ phần lỗi, còn lại vẫn hiện.
 * `trust: false` và không cho \href, \includegraphics… nên chuỗi từ tệp tải lên không chèn được HTML.
 */
export function MathFormula({ latex, className }: { latex: string; className?: string }) {
    const html = useMemo(
        () =>
            katex.renderToString(latex, {
                displayMode: false,
                throwOnError: false,
                strict: 'ignore',
                trust: false,
                output: 'html',
            }),
        [latex],
    )
    return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
}
