// Điểm hiển thị kiểu Việt Nam: tối đa 2 chữ số thập phân, không tách nghìn để đọc lại được ở ô nhập điểm.
export const scoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2, useGrouping: false })

// Điểm bài làm dạng "đạt/tối đa"; trả null khi chưa có điểm hoặc thang điểm.
export function formatExamScore(result: { score: string | number | null; max_score: string | number | null }) {
    if (result.score == null || result.max_score == null) return null
    return `${scoreFormat.format(Number(result.score))}/${scoreFormat.format(Number(result.max_score))}`
}
