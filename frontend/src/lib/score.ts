// Điểm hiển thị kiểu Việt Nam: tối đa 2 chữ số thập phân, không tách nghìn để đọc lại được ở ô nhập điểm.
export const scoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2, useGrouping: false })

/** Màu chữ của điểm thang 10: dưới 5 đỏ, từ 8 xanh, còn lại màu thường. Phần trăm thì chia 10 trước khi gọi. */
export function scoreTone(score: number) {
    return score < 5 ? 'text-[#b3261e]' : score >= 8 ? 'text-[#0c7350]' : 'text-[#132a4c]'
}

// Điểm bài làm dạng "đạt/tối đa"; trả null khi chưa có điểm hoặc thang điểm.
export function formatExamScore(result: { score: string | number | null; max_score: string | number | null }) {
    if (result.score == null || result.max_score == null) return null
    return `${scoreFormat.format(Number(result.score))}/${scoreFormat.format(Number(result.max_score))}`
}
