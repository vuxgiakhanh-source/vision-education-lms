export type MaterialGroup = 'theory' | 'worksheet' | 'review' | 'solutions'
export type MaterialFormat = 'PDF' | 'DOCX' | 'PPTX'

export const materialFormats: MaterialFormat[] = ['PDF', 'DOCX', 'PPTX']

export const mathCatalog = [
  { grade: 10, chapters: [{ id: 'ham-so-bac-hai', title: 'Hàm số bậc hai', topics: [] }] },
  { grade: 11, chapters: [{ id: 'gioi-han', title: 'Giới hạn', topics: [] }] },
  {
    grade: 12,
    chapters: [
      {
        id: 'ung-dung-dao-ham', title: 'Ứng dụng đạo hàm',
        topics: [
          { id: 'tinh-don-dieu', title: 'Tính đơn điệu' },
          { id: 'cuc-tri', title: 'Cực trị' },
          { id: 'khao-sat-ham-so', title: 'Khảo sát hàm số' },
        ],
      },
      { id: 'vecto-trong-khong-gian', title: 'Vectơ trong không gian', topics: [] },
      { id: 'nguyen-ham-va-tich-phan', title: 'Nguyên hàm và tích phân', topics: [] },
    ],
  },
] as const

export type MaterialChapter = (typeof mathCatalog)[number]['chapters'][number]

type Material = {
  filename: string
  title: string
  description: string
  group: MaterialGroup
  format: MaterialFormat
  chapterId: string
  topicId?: string
  updated: string
}

const chapterId = 'ung-dung-dao-ham'

export const materials: Material[] = [
  { filename: 'tom-tat-ung-dung-dao-ham.pdf', title: 'Tóm tắt ứng dụng đạo hàm', description: 'Tóm tắt chương', group: 'theory', format: 'PDF', chapterId, updated: '2026-11-20' },
  { filename: 'khao-sat-va-ve-do-thi.pptx', title: 'Khảo sát và vẽ đồ thị', description: 'Khảo sát hàm số', group: 'theory', format: 'PPTX', chapterId, topicId: 'khao-sat-ham-so', updated: '2026-11-17' },
  { filename: 'bai-tap-tinh-don-dieu.docx', title: 'Bài tập về tính đơn điệu', description: 'Tính đơn điệu', group: 'worksheet', format: 'DOCX', chapterId, topicId: 'tinh-don-dieu', updated: '2026-11-19' },
  { filename: 'phieu-luyen-cuc-tri.pdf', title: 'Phiếu luyện tập cực trị', description: 'Cực trị', group: 'worksheet', format: 'PDF', chapterId, topicId: 'cuc-tri', updated: '2026-11-18' },
  { filename: 'bai-tap-doc-bang-bien-thien.pdf', title: 'Bài tập đọc bảng biến thiên', description: 'Khảo sát hàm số', group: 'worksheet', format: 'PDF', chapterId, topicId: 'khao-sat-ham-so', updated: '2026-11-16' },
  { filename: 'de-on-tap-ung-dung-dao-ham.pdf', title: 'Đề ôn tập ứng dụng đạo hàm', description: 'Ôn tập cuối chương', group: 'review', format: 'PDF', chapterId, updated: '2026-11-15' },
  { filename: 'loi-giai-de-on-tap.pdf', title: 'Lời giải đề ôn tập', description: 'Đáp án và giải thích', group: 'solutions', format: 'PDF', chapterId, updated: '2026-11-15' },
]
