'use client'

import room from './teacherExamOverviewClasses'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowRight, CalendarPlus, Layers, MonitorCheck } from 'lucide-react'
import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import Link from 'next/link'
import { TeacherClassificationPrompt } from '../../../materials/components/TeacherClassificationPrompt'
import { startExamDraft } from '../../drafts/startExamDraft'
import { listExamDrafts, type ExamDraft, type ExamDraftFields } from '../../drafts/services/draftService'
import { TeacherExamDraftPanel, type DraftCard } from '../../drafts/components/TeacherExamDraftPanel'
import {
    discardStoredExamDraft,
    isLocalDraftDeleted,
    readPendingDrafts,
    syncDraftDeletions,
    type PendingExamDraft,
} from '../../drafts/pendingDrafts'
import { TeacherExamTable } from '../components/TeacherExamTable'
import { teacherReferenceMain } from '../../../../../components/layout/teacher/teacherShellClasses'

// Giữ bản lưu để đồng bộ theo key, chỉ ẩn thẻ khi không còn nội dung.
function hasDraftContent(draft: ExamDraftFields & Pick<ExamDraft, 'schedule_inputs'>) {
    return Boolean(
        draft.title?.trim() || draft.description?.trim() || draft.paper_id || draft.source_file_id ||
        draft.opens_at || draft.closes_at || draft.duration_minutes != null ||
        Object.values(draft.schedule_inputs ?? {}).some(value => value?.trim()) ||
        draft.audience?.class_ids?.length || draft.audience?.student_ids?.length ||
        draft.shuffle_questions != null || draft.show_correct_answers || draft.page_view ||
        draft.early_entry === false || draft.save_to_bank === false
    )
}

export function TeacherExamOverview({ preview, query, createdId }: {
    preview: boolean
    query: string
    createdId: number | null
}) {
    const router = useRouter()
    const profile = useAuthProfile()
    const teacherId = profile?.id
    const [exams, setExams] = useState<ExamDraft[] | 'loading' | 'failed'>('loading')
    const [pending, setPending] = useState<PendingExamDraft[]>([])

    useEffect(() => {
        if (!teacherId) return
        const controller = new AbortController()
        const readPending = () =>
            setPending(
                readPendingDrafts(teacherId).filter((item) => !isLocalDraftDeleted(teacherId, item.key)),
            )
        const syncDeleted = () => {
            void syncDraftDeletions(teacherId)
        }
        void Promise.resolve().then(() => {
            if (!controller.signal.aborted) readPending()
        })
        listExamDrafts(controller.signal)
            .then(setExams)
            .catch(() => {
                if (!controller.signal.aborted) setExams('failed')
            })
        window.addEventListener('storage', readPending)
        window.addEventListener('online', syncDeleted)
        syncDeleted()
        return () => {
            controller.abort()
            window.removeEventListener('storage', readPending)
            window.removeEventListener('online', syncDeleted)
        }
    }, [teacherId])

    const saved = Array.isArray(exams)
        ? exams.filter(
              (exam) =>
                  !exam.autosave_key ||
                  teacherId === undefined ||
                  !isLocalDraftDeleted(teacherId, exam.autosave_key),
          )
        : []
    const linked = (item: PendingExamDraft, exam: ExamDraft) =>
        item.examId === exam.exam_id || item.key === exam.autosave_key
    const localOnly = new Map(
        pending
            .filter((item) => hasDraftContent(item.fields) && !saved.some((exam) => linked(item, exam)))
            .map((item) => [item.key, item]),
    )
    const cards = [
        ...Array.from(localOnly.values(), (item) => ({
            href: `/teacher-exams/new?${item.examId !== null ? `id=${item.examId}` : `draft=${encodeURIComponent(item.key)}`}`,
            title: item.fields.title,
            pending: true,
            key: item.key,
            examId: item.examId,
            mayBeRemote: item.base === undefined,
        })),
        ...saved.filter((exam) => hasDraftContent(exam) ||
            pending.some(item => linked(item, exam) && hasDraftContent(item.fields))
        ).map((exam) => {
            const local = pending.find((item) => linked(item, exam))
            const param =
                local?.examId === null ? `draft=${encodeURIComponent(local.key)}` : `id=${exam.exam_id}`
            return {
                href: `/teacher-exams/new?${param}`,
                title: (local?.fields ?? exam).title,
                pending: Boolean(local),
                key: local?.key ?? exam.autosave_key,
                examId: exam.exam_id,
                mayBeRemote: false,
            }
        }),
    ]

    async function discardDraft(card: DraftCard) {
        if (teacherId === undefined) throw new Error('Chưa đăng nhập.')
        await discardStoredExamDraft(teacherId, card, { mayBeRemote: card.mayBeRemote })
        setExams(current => Array.isArray(current)
            ? current.filter(exam => exam.exam_id !== card.examId && (!card.key || exam.autosave_key !== card.key))
            : current)
        setPending(current => current.filter(draft => draft.key !== card.key
            && (card.examId === null || draft.examId !== card.examId)))
    }

    function startDraft() {
        if (teacherId === undefined) return
        router.push(startExamDraft(teacherId))
    }

    return (
        <main id="exam-overview" className={`${room.overview} ${teacherReferenceMain}`}>
            <header className={room.banner}>
                <span className={room.bannerIcon}>
                    <MonitorCheck size={20} aria-hidden="true" />
                </span>
                <div>
                    <h1>Phòng thi ảo</h1>
                </div>
                <div style={{ marginInlineStart: 'auto' }}>
                    <TeacherClassificationPrompt />
                </div>
            </header>
            <div className={room.actions}>
                <Link className={room.action} href="/teacher-materials?tab=papers"
                    aria-labelledby="room-bank-action-title"
                >
                    <span className={room.actionIcon}>
                        <Layers aria-hidden="true" />
                    </span>
                    <span className={room.actionCopy}>
                        <strong id="room-bank-action-title">Kho đề &amp; câu hỏi</strong>
                    </span>
                    <span className={room.actionArrow}>
                        <ArrowRight size={18} aria-hidden="true" />
                    </span>
                </Link>
                <button
                    type="button"
                    className={room.action}
                    data-tone="green"
                    onClick={startDraft}
                    aria-labelledby="room-create-action-title"
                >
                    <span className={room.actionIcon}>
                        <CalendarPlus aria-hidden="true" />
                    </span>
                    <span className={room.actionCopy}>
                        <strong id="room-create-action-title">Tạo kỳ thi</strong>
                    </span>
                    <span className={room.actionArrow}>
                        <ArrowRight size={18} aria-hidden="true" />
                    </span>
                </button>
            </div>
            <div className={room.overviewBody}>
                <TeacherExamTable key={query} preview={preview} initialQuery={query} createdId={createdId} />
                <TeacherExamDraftPanel cards={cards} status={Array.isArray(exams) ? 'ready' : exams} onDiscard={discardDraft} />
            </div>
        </main>
    )
}
