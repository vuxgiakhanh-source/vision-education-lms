import { randomUuid } from '../../../../../lib/randomUuid'
import { confirmDialog } from '../../../../../components/confirmDialog'
import { useRef, useState } from 'react'
import type { PaperScoring } from '../../scoring/services/paperScoringService'
import {
    changedPublishedAnswers, reviewPaperError, saveReviewPaper, updatePublishedAnswers,
    type PaperAnswer, type ReviewPaper, type SavedReviewPaper,
} from './services/reviewPaperService'

type ReadAnswers = (paper: SavedReviewPaper) => Record<string, PaperAnswer | null>
type SavedPaper = Awaited<ReturnType<typeof saveReviewPaper>>

export function useReviewSave(bankOnly = false) {
    const publishedPaper = useRef<SavedReviewPaper | null>(null)
    const requests = useRef(new Map<number, { fingerprint: string; key: string }>())
    const saveInProgress = useRef(false)
    const errorMessage = useRef<HTMLParagraphElement>(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [savedMessage, setSavedMessage] = useState('')

    function showSaveError(message: string) {
        setSaveError(message)
        requestAnimationFrame(() => errorMessage.current?.focus())
    }

    async function runSave(save: () => Promise<void>, fallback?: string) {
        if (saveInProgress.current) return
        saveInProgress.current = true
        setSaving(true)
        setSaveError('')
        try {
            await save()
        } catch (error) {
            showSaveError(reviewPaperError(error, fallback))
        } finally {
            saveInProgress.current = false
            setSaving(false)
        }
    }

    async function savePublishedAnswers(readAnswers: ReadAnswers) {
        const paper = publishedPaper.current
        if (!paper || saveInProgress.current) return
        let changed: Record<string, PaperAnswer>
        try {
            changed = changedPublishedAnswers(paper, readAnswers(paper))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
        const count = Object.keys(changed).length
        if (!count) {
            setSavedMessage('Chưa có đáp án nào thay đổi.')
            return
        }
        if (!await confirmDialog(`Đổi đáp án ${count} câu và chấm lại mọi bài đã nộp theo đáp án mới?`)) return
        await runSave(async () => {
            const saved = await updatePublishedAnswers(paper, changed)
            publishedPaper.current = saved
            setSavedMessage(saved.regraded ? `Đã lưu đáp án và chấm lại ${saved.regraded} bài đã nộp.` : 'Đã lưu đáp án.')
        }, 'Chưa lưu được đáp án. Bấm Lưu thay đổi để thử lại.')
    }

    function saveDraft(exam: number, paper: ReviewPaper, scoring: PaperScoring, onSaved: (saved: SavedPaper) => void) {
        // Một tệp Word có thể chứa nhiều đề. Mỗi đề giữ khóa riêng để thử lại khi mất phản hồi.
        return runSave(async () => {
            const fingerprint = JSON.stringify({ paper, scoring })
            const previous = requests.current.get(exam)
            const key = previous?.fingerprint === fingerprint ? previous.key : randomUuid()
            requests.current.set(exam, { fingerprint, key })
            onSaved(await saveReviewPaper(paper, key, scoring, bankOnly))
        }, bankOnly ? 'Chưa lưu được đề. Bấm Lưu vào Kho đề để thử lại.' : undefined)
    }

    return {
        publishedPaper, saveInProgress, errorMessage, saving, saveError, setSaveError, savedMessage,
        setSavedMessage, showSaveError, savePublishedAnswers, saveDraft,
    }
}
