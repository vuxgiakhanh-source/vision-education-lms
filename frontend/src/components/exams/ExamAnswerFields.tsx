'use client'

import { CheckCircle2, X } from 'lucide-react'
import { useId } from 'react'
import { ExamQuestionText, type LoadExamImage } from './ExamQuestionText'
import type { ExamAnswer, ExamQuestion } from './examPaperTypes'

type AnswerResult = 'correct' | 'incorrect'

// Màu kết quả đặt thành biến trên ô chọn để biểu tượng và chữ bên trong dùng chung.
const resultColors: Record<AnswerResult, string> = {
    correct: '[--result-ink:#166534] [--result-fill:#ecfdf3] [--result-line:#86d5a2]',
    incorrect: '[--result-ink:#a11d34] [--result-fill:#fff0f2] [--result-line:#ec9baa]',
}
const resultFill = 'border-(--result-line) bg-(--result-fill) text-(--result-ink)'

const choiceClass = [
    'flex items-center gap-[clamp(.5rem,1.2vw,1.1rem)] min-h-[clamp(3.35rem,4.45vw,4.5rem)] py-[.55rem] px-[clamp(.75rem,1.4vw,1.45rem)]',
    'border rounded-[.85rem] cursor-pointer text-[clamp(.92rem,1.35vw,1.3rem)] font-[620] has-[input:disabled]:cursor-default',
    '[.exam-paper-compact_&]:gap-y-[.35rem] [.exam-paper-compact_&]:gap-x-[.6rem] [.exam-paper-compact_&]:py-[.38rem] [.exam-paper-compact_&]:px-[.52rem]',
    '[.exam-paper-compact_&]:rounded-[.6rem] [.exam-paper-compact_&]:min-h-[2.5rem] [.exam-paper-compact_&]:text-[.95rem]',
].join(' ')
const choiceInputClass = 'size-[clamp(1.15rem,1.65vw,1.7rem)] flex-none accent-(--blue) [.exam-paper-compact_&]:size-[.95rem]'
const letterClass = 'grid place-items-center flex-none w-[2.4rem] h-[2rem] rounded-[.56rem] font-[850] [.exam-paper-compact_&]:w-[1.55rem] [.exam-paper-compact_&]:h-[1.45rem]'
const choiceTextClass = 'min-w-0 wrap-anywhere'
const statementClass = [
    'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-[.65rem] gap-x-[1rem] py-[.65rem] px-[.75rem]',
    'border border-[#dce7fd] rounded-[.85rem] bg-white @max-[30rem]/exam-question:grid-cols-[minmax(0,1fr)]',
    '[.exam-paper-compact_&]:gap-y-[.35rem] [.exam-paper-compact_&]:gap-x-[.6rem] [.exam-paper-compact_&]:py-[.38rem] [.exam-paper-compact_&]:px-[.52rem]',
    '[.exam-paper-compact_&]:rounded-[.6rem]',
].join(' ')
const statementTextClass = [
    'flex items-baseline gap-[.65rem] font-[650] text-[clamp(.95rem,1.25vw,1.15rem)]',
    '[.exam-paper-compact_&]:gap-[.43rem] [.exam-paper-compact_&]:text-[.95rem] [.exam-paper-compact_&]:leading-[1.4]',
].join(' ')
const statementLetterClass = [
    'inline-grid place-items-center flex-none size-[1.8rem] rounded-[.5rem] bg-(--pill) text-[#074bcc] font-[850]',
    '[.exam-paper-compact_&]:size-[1.3rem] [.exam-paper-compact_&]:rounded-[.35rem] [.exam-paper-compact_&]:text-[.8rem]',
].join(' ')
const statementChoicesClass = [
    'grid grid-cols-[repeat(2,minmax(5.6rem,1fr))] gap-[.32rem] min-w-0 m-0 p-0 border-0 @max-[30rem]/exam-question:ps-[2.45rem]',
    '[.exam-paper-compact_&]:grid-cols-[repeat(2,4.9rem)]',
    '@max-[30rem]/exam-question:[.exam-paper-compact_&[class]]:grid-cols-[repeat(2,minmax(0,1fr))]',
    '@max-[30rem]/exam-question:[.exam-paper-compact_&[class]]:ps-[1.73rem]',
].join(' ')
const statementChoiceClass = [
    'flex items-center justify-center gap-[.38rem] min-h-[2.75rem] px-[.5rem] border rounded-[.55rem] cursor-pointer text-[.9rem] font-[750]',
    'has-[input:disabled]:cursor-default',
    '[.exam-paper-compact_&]:min-h-[2rem] [.exam-paper-compact_&]:gap-[.23rem] [.exam-paper-compact_&]:px-[.32rem] [.exam-paper-compact_&]:text-[.78rem]',
].join(' ')
const statementInputClass = 'size-[1rem] flex-none accent-(--blue) [.exam-paper-compact_&]:size-[.85rem]'
const resultIconSvgClass = 'size-[1rem] [.exam-paper-compact_&]:size-[.84rem]'
const resultLabelHidden = [
    '@max-[30rem]/exam-question:absolute @max-[30rem]/exam-question:w-px @max-[30rem]/exam-question:h-px',
    '@max-[30rem]/exam-question:overflow-hidden @max-[30rem]/exam-question:[clip-path:inset(50%)] @max-[30rem]/exam-question:whitespace-nowrap',
].join(' ')

function choiceColors(result: AnswerResult | undefined, checked: boolean) {
    if (result) return `${resultColors[result]} ${resultFill}`
    return checked ? 'border-[#1267ff] bg-[#e9f2ff]' : 'border-[#dce7fd] bg-white'
}

function letterColors(result: AnswerResult | undefined, checked: boolean) {
    if (result) return 'bg-(--result-fill) text-(--result-ink)'
    return checked ? 'bg-[#cbddff] text-[#064ac7]' : 'bg-(--pill)'
}

function statementChoiceColors(result: AnswerResult | undefined, checked: boolean) {
    if (result) return `${resultColors[result]} ${resultFill}`
    return checked ? 'border-[#1267ff] bg-[#e9f2ff] text-[#064ac7]' : 'border-[#dce7fd] bg-[#f6f9ff]'
}

function choiceResult(choice: string | boolean, answer: unknown, correct: unknown): AnswerResult | undefined {
    if (typeof correct !== typeof choice) return undefined
    if (choice === correct) return 'correct'
    return choice === answer ? 'incorrect' : undefined
}

function AnswerResultIcon({ result, compact = false }: { result: AnswerResult; compact?: boolean }) {
    // Không thu gọn: biểu tượng nằm trong ô trắc nghiệm, có viền và nhãn chữ (nhãn ẩn khi khung câu hẹp).
    const inChoice = compact ? '' : ' ms-auto border border-(--result-line) rounded-[999px] py-[.3rem] px-[.5rem] text-[.75rem] font-[750] @max-[30rem]/exam-question:border-0 @max-[30rem]/exam-question:p-0'
    return <span className={`inline-flex items-center gap-[.35rem] flex-none text-(--result-ink)${inChoice}`}>
        {result === 'correct' ? <CheckCircle2 className={resultIconSvgClass} aria-hidden="true" /> : <X className={resultIconSvgClass} aria-hidden="true" />}
        <span className={compact ? 'sr-only' : resultLabelHidden}>{result === 'correct' ? 'Đáp án đúng' : 'Đã chọn · Sai'}</span>
    </span>
}

export function ExamAnswerFields({ question, answer, correct, shortAnswerMatches, disabled, onAnswer, loadImage, lazyImages }: {
    question: ExamQuestion
    answer?: ExamAnswer
    correct?: ExamAnswer | string[]
    shortAnswerMatches?: boolean
    disabled: boolean
    onAnswer: (answer: ExamAnswer) => void
    loadImage: LoadExamImage
    lazyImages?: boolean
}) {
    const name = useId()
    const content = question.content
    const statementAnswers = answer != null && typeof answer === 'object' ? answer : undefined
    const correctStatements = correct && typeof correct === 'object' && !Array.isArray(correct) ? correct : undefined
    const shortResult = shortAnswerMatches === undefined ? undefined : shortAnswerMatches ? 'correct' : 'incorrect'
    return (
        <fieldset className="grid min-w-0 gap-[.65rem] p-0 m-0 border-0 [.exam-paper-compact_&]:gap-[.38rem]" disabled={disabled}>
            <legend className="sr-only">Đáp án câu {question.number}</legend>
            {question.type === 'multiple_choice' && (question.options ?? ['A', 'B', 'C', 'D']).map(option => {
                const result = choiceResult(option, answer, correct)
                const checked = answer === option
                return (
                    <label key={option} className={`${choiceClass} ${choiceColors(result, checked)}`} data-checked={checked || undefined} data-result={result}>
                        <input type="radio" name={name} checked={checked} onChange={() => onAnswer(option)} className={choiceInputClass} />
                        <span className={`${letterClass} ${letterColors(result, checked)}`}>{question.option_labels?.[option] ?? option}</span>
                        <span className={choiceTextClass}><ExamQuestionText blocks={content?.options[option]} edit={content?.edits[option]} loadImage={loadImage} lazyImages={lazyImages} /></span>
                        {result && <AnswerResultIcon result={result} />}
                    </label>
                )
            })}
            {question.type === 'true_false' && (question.statements ?? ['a', 'b', 'c', 'd']).map(label => (
                <div key={label} className={statementClass}>
                    <div className={statementTextClass} id={`${name}-statement-${label}`}>
                        <span className={statementLetterClass}><span className="sr-only">Ý </span>{label}</span>
                        <span className={choiceTextClass}><ExamQuestionText blocks={content?.options[label]} edit={content?.edits[label]} loadImage={loadImage} lazyImages={lazyImages} /></span>
                    </div>
                    <fieldset className={statementChoicesClass} aria-labelledby={`${name}-statement-${label}`}>
                        {[true, false].map(value => {
                            const result = choiceResult(value, statementAnswers?.[label], correctStatements?.[label])
                            const checked = statementAnswers?.[label] === value
                            return (
                                <label key={String(value)} className={`${statementChoiceClass} ${statementChoiceColors(result, checked)}`} data-result={result}
                                    data-checked={checked || undefined}>
                                    <input type="radio" name={`${name}-${label}`} checked={checked} className={statementInputClass}
                                        onChange={() => onAnswer({ ...statementAnswers, [label]: value })} />
                                    {value ? 'Đúng' : 'Sai'}
                                    {result && <AnswerResultIcon result={result} compact />}
                                </label>
                            )
                        })}
                    </fieldset>
                </div>
            ))}
            {question.type === 'short_answer' && (
                <label className={`grid gap-[.4rem] font-bold${shortResult ? ' ' + resultColors[shortResult] : ''}`} data-result={shortResult}>Câu trả lời
                    <input type="text" maxLength={200} value={typeof answer === 'string' ? answer : ''}
                        className={`min-h-[2.75rem] border rounded-[.65rem] px-[.75rem] ${shortResult ? resultFill : 'border-[#acbfe0]'}`}
                        onChange={event => onAnswer(event.target.value)} />
                    {shortResult && <span className="text-(--result-ink)">{shortResult === 'correct' ? 'Trả lời đúng' : 'Trả lời sai'}</span>}
                </label>
            )}
        </fieldset>
    )
}
