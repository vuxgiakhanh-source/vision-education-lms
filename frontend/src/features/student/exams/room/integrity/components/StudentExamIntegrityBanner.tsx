import { useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import { FULLSCREEN_REQUIRED } from '../integrityConfig'

// Cảnh báo nhẹ trong phòng thi. Không khóa bài: em đóng được thông báo, lần rời tiếp theo nó hiện lại.
export function StudentExamIntegrityBanner({
    awayCount, awayMs, isFullscreen, fullscreenExitCount, fullscreenSupported, onRequestFullscreen,
}: {
    awayCount: number
    awayMs: number
    isFullscreen: boolean
    fullscreenExitCount: number
    fullscreenSupported: boolean
    onRequestFullscreen?: () => void
}) {
    // Lưu mốc số lần đã xem để chỉ hiện lại khi số lần tăng.
    const [seenAway, setSeenAway] = useState(0)
    const [seenFullscreenExit, setSeenFullscreenExit] = useState(0)

    const showAway = awayCount > seenAway
    const showFullscreen = fullscreenSupported && !isFullscreen && fullscreenExitCount > seenFullscreenExit
    if (!showAway && !showFullscreen) return null

    const seconds = Math.round(awayMs / 1000)
    return (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0" strokeWidth={2.2} />
            <div className="flex-1 space-y-1">
                {showAway && (
                    <p>
                        Em vừa rời màn hình thi {awayCount} lần{seconds > 0 ? ` (tổng ${seconds} giây)` : ''}.
                        Thầy cô sẽ thấy số lần này, em hãy ở lại trang bài thi đến khi nộp bài.
                    </p>
                )}
                {showFullscreen && (
                    <p>
                        Em đã thoát chế độ toàn màn hình.{' '}
                        {FULLSCREEN_REQUIRED ? 'Em cần bật lại để làm tiếp.' : 'Bài thi vẫn tiếp tục bình thường.'}
                        {onRequestFullscreen && (
                            <button type="button" onClick={onRequestFullscreen} className="ml-2 font-semibold underline">
                                Bật lại toàn màn hình
                            </button>
                        )}
                    </p>
                )}
            </div>
            <button
                type="button"
                aria-label="Đóng cảnh báo"
                onClick={() => {
                    setSeenAway(awayCount)
                    setSeenFullscreenExit(fullscreenExitCount)
                }}
                className="shrink-0 rounded p-0.5 hover:bg-amber-100"
            >
                <X aria-hidden="true" className="size-4" />
            </button>
        </div>
    )
}
