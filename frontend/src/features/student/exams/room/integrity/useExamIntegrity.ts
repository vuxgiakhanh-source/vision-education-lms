import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { EMPTY_INTEGRITY_VIEW, IntegrityController, type IntegrityView } from './integrityController'
import { requestFullscreen } from './fullscreen'
import type { IntegrityCounters } from './integrityTracker'

export type ExamIntegrity = IntegrityView & {
    // Bộ đếm gộp vào `progress` của mỗi lần lưu bài (PUT /student/exams/attempts/{id}/answers).
    getProgress: () => IntegrityCounters
    // Gửi ngay nhật ký sự kiện còn chờ (ví dụ trước khi nộp bài).
    flush: () => Promise<void>
    // Gọi trong onClick. Trả false nếu máy không hỗ trợ (iPhone) hoặc bị từ chối; toàn màn hình không bắt buộc.
    requestFullscreen: () => Promise<boolean>
}

const serverSnapshot = () => EMPTY_INTEGRITY_VIEW

// Theo dõi rời màn hình, thoát toàn màn hình, mất mạng... cho phòng thi của học sinh. Chỉ ghi nhận để cô xem lại,
// không khóa bài hay trừ điểm. Tắt (enabled=false) khi lượt thi đã nộp.
export function useExamIntegrity({ attemptId, getAttemptToken, getWriteEpoch, serverCounters, enabled = true }: {
    attemptId: number
    getAttemptToken: () => string | null | undefined
    getWriteEpoch: () => number | null
    // AttemptState.integrity khi vào phòng: máy mới hoặc tab mới đếm tiếp từ số của máy chủ.
    serverCounters?: Partial<IntegrityCounters> | null
    enabled?: boolean
}): ExamIntegrity {
    const controller = useMemo(() => new IntegrityController({ attemptId, getWriteEpoch }), [attemptId, getWriteEpoch])

    // Đặt trước effect start để lần gửi đầu tiên đã có token.
    useEffect(() => {
        controller.setAttemptTokenGetter(getAttemptToken)
    }, [controller, getAttemptToken])

    useEffect(() => {
        controller.setServerCounters(serverCounters)
    }, [controller, serverCounters])

    useEffect(() => {
        if (!enabled) return
        controller.start()
        return () => controller.stop()
    }, [controller, enabled])

    const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, serverSnapshot)
    const getProgress = useCallback(() => controller.getProgress(), [controller])
    const flush = useCallback(() => controller.flush(), [controller])
    const enterFullscreen = useCallback(() => requestFullscreen(), [])

    return { ...view, getProgress, flush, requestFullscreen: enterFullscreen }
}
