'use client'

import { useState } from 'react'
import { FileText } from 'lucide-react'

const sections = [
    { id: 'multiple-choice', title: 'Phần I · Trắc nghiệm', count: 15, prompt: 'Đạo hàm của hàm số y = x² − 4x + 1 là', answer: 'A. y′ = 2x − 4', choices: 'B. y′ = 2x + 4     C. y′ = x − 4     D. y′ = 2x + 1' },
    { id: 'true-false', title: 'Phần II · Đúng/sai', count: 4, prompt: 'Cho hàm số f(x) = x² − 4x + 1. Xét tính đúng, sai của các mệnh đề.', answer: 'a) Hàm số đạt cực tiểu tại x = 2. · Đúng', choices: '' },
    { id: 'short-answer', title: 'Phần III · Trả lời ngắn', count: 6, prompt: 'Tính giá trị nhỏ nhất của hàm số y = x² − 4x + 1.', answer: 'Đáp án: −3', choices: '' },
] as const

const initialPoints = ['3,75', '4', '2,25']
const pointFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const perQuestionFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 })
const fieldStyle = 'min-h-10.5 w-full min-w-0 rounded-lg border border-[#aebfd7] bg-white px-3 text-sm font-semibold text-[#122f56] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#145ab3]'

function readPoints(input: string) {
    if (!/^\d{1,4}(?:[,.]\d{0,2})?$/.test(input)) return null

    const [whole, fraction = ''] = input.replace(',', '.').split('.')
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function pointText(cents: number) {
    return pointFormat.format(cents / 100)
}

function PointsField({ id, label, value, onChange }: {
    id: string
    label: string
    value: string
    onChange: (value: string) => void
}) {
    const invalid = value !== '' && readPoints(value) === null

    return (
        <div className="grid min-w-0 gap-1.5">
            <label htmlFor={id} className="text-sm font-bold text-[#273f61]">{label}</label>
            <div className="relative">
                <input id={id} type="text" inputMode="decimal" value={value}
                    onChange={event => onChange(event.target.value)} aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? `${id}-error` : undefined}
                    className={`${fieldStyle} pr-12 tabular-nums aria-invalid:border-red-600`} />
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-[#536b8d]">điểm</span>
            </div>
            {invalid && <p id={`${id}-error`} className="text-xs font-semibold text-red-700">Nhập điểm với tối đa 2 chữ số thập phân.</p>}
        </div>
    )
}

export function DocxScoringPreview() {
    const [total, setTotal] = useState('10')
    const [points, setPoints] = useState(initialPoints)
    const [sectionIndex, setSectionIndex] = useState(0)
    const section = sections[sectionIndex]
    const sectionPoints = readPoints(points[sectionIndex])
    const totalPoints = readPoints(total)
    const parsedPoints = points.map(readPoints)
    const incomplete = parsedPoints.some(value => value === null)
    const allocated = parsedPoints.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    const difference = totalPoints === null ? null : totalPoints - allocated

    return (
        <main className="min-h-dvh bg-[#eaf0f9] px-3 py-4 font-sans text-[#132647] sm:px-5">
            <div className="mx-auto grid max-w-[100rem] gap-3">
                <header className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <h1 className="text-lg font-extrabold tracking-tight">Duyệt đề Word</h1>
                    <p className="text-xs font-semibold text-[#536b8d]">Bản xem thử · Dữ liệu mẫu</p>
                </header>
                <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <section aria-labelledby="preview-docx-source" className="grid gap-3 rounded-xl border border-[#d7e4f4] bg-white p-3">
                        <h2 id="preview-docx-source" className="flex items-center gap-2 rounded-lg bg-[#1b3e6d] px-3 py-2.5 text-base font-bold text-white">
                            <FileText size={17} aria-hidden="true" /> Đề gốc
                        </h2>
                        <article className="min-h-[27rem] rounded-lg border border-[#d5e2f3] bg-[#eef2f7] p-3 sm:p-5">
                            <div className="mx-auto grid max-w-2xl gap-6 bg-white px-5 py-7 font-serif text-sm leading-relaxed text-slate-900 shadow-sm sm:px-8">
                                <header className="text-center">
                                    <h3 className="text-base font-bold uppercase">Đề ôn tập giữa kỳ I</h3>
                                    <p>Toán 12 · Đề 1</p>
                                </header>
                                {sections.map(item => (
                                    <section key={item.id} className="grid gap-1.5">
                                        <h4 className="font-bold">{item.title}</h4>
                                        <p>{item.prompt}</p>
                                        {item.choices && <p>A. y′ = 2x − 4 · {item.choices}</p>}
                                    </section>
                                ))}
                            </div>
                        </article>
                    </section>

                    <section aria-labelledby="preview-docx-answers" className="grid min-w-0 gap-3 rounded-xl border border-[#d7e4f4] bg-[#f3f7fd] p-3">
                        <h2 id="preview-docx-answers" className="px-1 text-base font-extrabold">Đặt đáp án</h2>
                        <div className="grid grid-cols-2 items-start gap-3 rounded-xl border border-[#cfdef2] bg-[#eaf1fc] p-3 tabular-nums">
                            <PointsField id="preview-total-points" label="Tổng điểm đề" value={total} onChange={setTotal} />
                            <div className="grid min-w-0 gap-1.5">
                                <p className="text-sm font-bold text-[#273f61]">Đã phân bổ</p>
                                <div role="status" className="grid min-h-10.5 content-center gap-0.5">
                                    <p className="font-extrabold">{pointText(allocated)} / {totalPoints === null ? '—' : pointText(totalPoints)} điểm</p>
                                    {incomplete && <p className="text-xs font-semibold text-[#536b8d]">Còn phần chưa nhập điểm hợp lệ</p>}
                                    {!incomplete && difference !== null && <p className={`text-xs font-semibold ${difference < 0 ? 'text-red-700' : difference > 0 ? 'text-[#536b8d]' : 'text-[#16603d]'}`}>
                                        {difference > 0 ? `Còn ${pointText(difference)} điểm` : difference < 0 ? `Vượt ${pointText(-difference)} điểm` : 'Đã đủ điểm'}
                                    </p>}
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,0.42fr)] items-start gap-2.5">
                            <div className="grid min-w-0 gap-1.5">
                                <label htmlFor="preview-docx-section" className="text-sm font-bold text-[#273f61]">Phần</label>
                                <select id="preview-docx-section" className={fieldStyle} value={sectionIndex} onChange={event => setSectionIndex(Number(event.target.value))}>
                                    {sections.map((item, index) => <option key={item.id} value={index}>{item.title} · {item.count} câu</option>)}
                                </select>
                            </div>
                            <PointsField id="preview-section-points" label="Điểm phần này" value={points[sectionIndex]}
                                onChange={value => setPoints(previous => previous.map((point, index) => index === sectionIndex ? value : point))} />
                        </div>
                        {sectionPoints !== null && <p className="px-1 text-xs font-semibold text-[#536b8d]">
                            {sectionPoints * 100 % section.count === 0 ? '' : '≈ '}{perQuestionFormat.format(sectionPoints / (100 * section.count))} điểm/câu nếu chia đều
                        </p>}

                        <article className="grid gap-2 rounded-xl border border-[#d7e4f4] bg-white p-4">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-[#24558d]">Câu 1</h3>
                            <p className="text-sm font-semibold leading-relaxed">{section.prompt}</p>
                            <p className="mt-1 rounded-lg border border-[#bbdec7] bg-[#e8f5ed] px-3 py-2 text-sm font-semibold text-[#165937]">{section.answer}</p>
                        </article>
                    </section>
                </div>
            </div>
        </main>
    )
}
