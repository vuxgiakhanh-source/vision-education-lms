/** Quy giờ máy chủ về đồng hồ máy em: chỉ dùng khoảng còn lại, không tin giờ tuyệt đối của thiết bị. */
export function examTiming(deadline: string, serverNow: string, startedAt: string) {
    const end = Date.parse(deadline)
    const remaining = end - Date.parse(serverNow)
    const total = end - Date.parse(startedAt)
    return {
        deadlineAt: end,
        endsAt: Date.now() + Math.max(0, Number.isFinite(remaining) ? remaining : 0),
        totalMs: Number.isFinite(total) && total > 0 ? total : 1,
    }
}

export type ExamTiming = ReturnType<typeof examTiming>
