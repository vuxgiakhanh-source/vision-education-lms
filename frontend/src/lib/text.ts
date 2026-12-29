// Chuẩn hóa chuỗi để tìm kiếm không phân biệt hoa thường và dấu tiếng Việt ("Đạo hàm" khớp "dao ham").
export function searchText(value: string): string {
    return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

/** Nội dung mặc định backend gán khi tạo lớp; nghĩa là cô chưa nhập nội dung buổi. */
export const UNSET_TOPIC = 'Chưa cập nhật nội dung'

/** Tên lớp cho chỗ hẹp: bỏ chữ "Toán" đứng trước số khối vì trung tâm chỉ dạy Toán. */
export function shortClassName(name: string) {
    return name.replace(/^Toán\s+(?=\d)/i, '')
}
