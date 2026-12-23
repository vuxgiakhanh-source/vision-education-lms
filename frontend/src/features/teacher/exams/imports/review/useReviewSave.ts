import { randomUuid } from '../../../../../lib/randomUuid'
import { useRef, useState } from 'react'
import type { PaperScoring } from '../../scoring/services/paperScoringService'
import {
    changedPublishedAnswers, getExamAnswers, type ExamAnswers, reviewPaperError, saveReviewPaper, updatePublishedAnswers,
    type PaperAnswer, type ReviewPaper, type SavedReviewPaper,
} from './services/reviewPaperService'

type ReadAnswers = (paper: SavedReviewPaper) => Record<string, PaperAnswer | null>
type SavedPaper = Awaited<ReturnType<typeof saveReviewPaper>>

export function useReviewSave(bankOnly = false, examId?: number, initialPaper: ExamAnswers | null = null) {
    const [proposal, setProposal] = useState<{ paper: ExamAnswers; changed: Record<string, PaperAnswer> } | null>(null)
    const publishedPaper = useRef<SavedReviewPaper | null>(initialPaper)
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
        if (!examId) return showSaveError('Hãy mở lại kỳ thi để sửa đáp án.')
        setSavedMessage('')
        await runSave(async () => {
            const latest = await getExamAnswers(examId)
            if (latest.version !== paper.version || latest.paper_id !== paper.paper_id) {
                showSaveError('Đáp án kỳ thi đã thay đổi. Hãy tải lại trước khi sửa.')
                return
            }
            setProposal({ paper: latest, changed })
        }, 'Không kiểm tra được kỳ thi. Hãy thử lại.')
    }

    function confirmAnswers() {
        if (!proposal || saveInProgress.current) return
        setProposal(null)
        return runSave(async () => {
            const saved = await updatePublishedAnswers(proposal.paper, proposal.changed)
            publishedPaper.current = saved
            setSavedMessage(saved.regraded
                ? `Đã chấm lại ${saved.regraded} bài. ${saved.changed_students} học sinh thay đổi điểm.`
                : 'Đã lưu đáp án riêng cho kỳ thi này.')
        }, 'Chưa lưu được đáp án. Hãy tải lại để kiểm tra.')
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
        confirmation: proposal && { ...proposal, onConfirm: confirmAnswers, onBack: () => setProposal(null) },
        publishedPaper, saveInProgress, errorMessage, saving, saveError, setSaveError, savedMessage,
        setSavedMessage, showSaveError, savePublishedAnswers, saveDraft,
    }
}
