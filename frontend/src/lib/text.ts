// Chuẩn hóa chuỗi để tìm kiếm không phân biệt hoa thường và dấu tiếng Việt ("Đạo hàm" khớp "dao ham").
export function searchText(value: string): string {
    return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}
