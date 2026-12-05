type ClassFileSeed = readonly [week: number | null, topic: string, kind: string, name: string, description: string, sizeMb: number, day: string, time: string]

const grade12Files: readonly ClassFileSeed[] = [
    [17, "Ứng dụng đạo hàm", "lesson", "Ứng dụng đạo hàm trong khảo sát hàm số.pdf", "Bài giảng Buổi 17", 4.2, "21", "15:24"],
    [17, "Ứng dụng đạo hàm", "exercise", "Bài tập Buổi 17 – Đạo hàm và ứng dụng.pptx", "Bài tập luyện tập", 5.1, "21", "14:03"],
    [17, "Đạo hàm", "review", "Đề ôn tập Buổi 17.docx", "Đề trắc nghiệm và tự luận", 1.8, "20", "21:10"],
    [17, "Ứng dụng đạo hàm", "summary", "Tóm tắt công thức và phương pháp.pdf", "Tổng hợp kiến thức trọng tâm", 1.2, "20", "09:15"],
    [16, "Đạo hàm", "lesson", "Quy tắc tính đạo hàm.pdf", "Bài giảng Buổi 16", 2.7, "14", "16:05"],
    [16, "Đạo hàm", "exercise", "Luyện tập đạo hàm.docx", "Bài tập Buổi 16", 0.85, "14", "15:45"],
    [16, "Đạo hàm", "summary", "Bảng công thức đạo hàm.pdf", "Ghi nhớ nhanh", 0.63, "13", "20:00"],
    [18, "Ứng dụng đạo hàm", "lesson", "Cực trị của hàm số.pdf", "Bài giảng Buổi 18", 3.1, "23", "14:00"],
    [18, "Ứng dụng đạo hàm", "exercise", "Bài tập cực trị.docx", "Bài tập tại lớp", 1.3, "22", "19:30"],
    [null, "Khác", "other", "Tài liệu đọc thêm về hàm số.pdf", "Tài liệu tham khảo", 2.5, "19", "20:15"],
    [null, "Khác", "other", "Hướng dẫn tự học Giải tích.pdf", "Tài liệu tham khảo", 1.1, "18", "08:30"],
]
import type { GradeFilePreview } from '../types/gradeFilePreview'


export function createGradeFilePreview(): Partial<Record<number, GradeFilePreview[]>> {
    return {
        12: grade12Files.map(([week, topic, kind, name, description, size, day, time], index) => ({
            id: `sample-${index}`, name, description, kind, size: size * 1e6,
            updatedAt: new Date(`2026-11-${day}T${time}:00+07:00`),
            folders: [week === null ? 'reference' : `week:${week}`, `topic:${topic}`],
        })),
    }
}
