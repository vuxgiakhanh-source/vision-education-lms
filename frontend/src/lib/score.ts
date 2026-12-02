// Điểm hiển thị kiểu Việt Nam: tối đa 2 chữ số thập phân, không tách nghìn để đọc lại được ở ô nhập điểm.
export const scoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2, useGrouping: false })
