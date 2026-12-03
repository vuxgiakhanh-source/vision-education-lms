'use client'

import { CheckCircle2, X } from 'lucide-react'
import { useId } from 'react'
import { ExamQuestionText, type LoadExamImage } from './ExamQuestionText'
import type { ExamAnswer, ExamQuestion } from './examPaperTypes'
import styles from './ExamPaper.module.css'

type AnswerResult = 'correct' | 'incorrect'

function choiceResult(choice: string | boolean, answer: unknown, correct: unknown): AnswerResult | undefined {
    if (typeof correct !== typeof choice) return undefined
    if (choice === correct) return 'correct'
    return choice === answer ? 'incorrect' : undefined
}

function AnswerResultIcon({ result, compact = false }: { result: AnswerResult; compact?: boolean }) {
    return <span className={styles.answerResultIcon}>
        {result === 'correct' ? <CheckCircle2 aria-hidden="true" /> : <X aria-hidden="true" />}
        <span className={compact ? 'sr-only' : styles.answerResultLabel}>{result === 'correct' ? 'Đáp án đúng' : 'Đã chọn · Sai'}</span>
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
        <fieldset className={styles.answers} disabled={disabled}>
            <legend className="sr-only">Đáp án câu {question.number}</legend>
            {question.type === 'multiple_choice' && (question.options ?? ['A', 'B', 'C', 'D']).map(option => {
                const result = choiceResult(option, answer, correct)
                return (
                    <label key={option} className={styles.choice} data-checked={answer === option || undefined} data-result={result}>
                        <input type="radio" name={name} checked={answer === option} onChange={() => onAnswer(option)} />
                        <span className={styles.letter}>{question.option_labels?.[option] ?? option}</span>
                        <span className={styles.choiceText}><ExamQuestionText blocks={content?.options[option]} edit={content?.edits[option]} loadImage={loadImage} lazyImages={lazyImages} /></span>
                        {result && <AnswerResultIcon result={result} />}
                    </label>
                )
            })}
            {question.type === 'true_false' && (question.statements ?? ['a', 'b', 'c', 'd']).map(label => (
                <div key={label} className={styles.statement}>
                    <div className={styles.statementText} id={`${name}-statement-${label}`}>
                        <span className={styles.statementLetter}><span className="sr-only">Ý </span>{label}</span>
                        <span className={styles.choiceText}><ExamQuestionText blocks={content?.options[label]} edit={content?.edits[label]} loadImage={loadImage} lazyImages={lazyImages} /></span>
                    </div>
                    <fieldset className={styles.statementChoices} aria-labelledby={`${name}-statement-${label}`}>
                        {[true, false].map(value => {
                            const result = choiceResult(value, statementAnswers?.[label], correctStatements?.[label])
                            return (
                                <label key={String(value)} className={styles.statementChoice} data-result={result}
                                    data-checked={statementAnswers?.[label] === value || undefined}>
                                    <input type="radio" name={`${name}-${label}`} checked={statementAnswers?.[label] === value}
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
                <label className={styles.shortAnswer} data-result={shortResult}>Câu trả lời
                    <input type="text" maxLength={200} value={typeof answer === 'string' ? answer : ''}
                        onChange={event => onAnswer(event.target.value)} />
                    {shortResult && <span>{shortResult === 'correct' ? 'Trả lời đúng' : 'Trả lời sai'}</span>}
                </label>
            )}
        </fieldset>
    )
}
