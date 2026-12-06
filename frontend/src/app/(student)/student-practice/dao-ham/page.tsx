import Link from 'next/link'

export default function DerivativePracticePage() {
  return (
    <article className="min-w-0 rounded-2xl border border-[var(--dashboard-card-line)] bg-(image:--dashboard-card-fill) p-5 text-[#142c50] shadow-(--dashboard-card-shadow) sm:p-6">
      <Link href="/student-practice" className="inline-flex min-h-11 items-center text-sm font-semibold text-(--dashboard-action-ink) hover:underline">
        Về Tự luyện
      </Link>
      <h1 className="mt-2 text-2xl font-bold">Luyện đề Đạo hàm</h1>
      <p className="mt-1 text-sm text-slate-600">Đề luyện mẫu · 3 câu</p>
      <ol className="mt-5 list-decimal space-y-4 border-t border-[var(--dashboard-card-line)] pt-5 pl-6 text-base leading-relaxed">
        <li>Tính đạo hàm của hàm số y = x³ − 3x + 2.</li>
        <li>Viết phương trình tiếp tuyến của đồ thị y = x² tại điểm có hoành độ x = 1.</li>
        <li>Tìm các khoảng đồng biến và nghịch biến của hàm số y = x³ − 3x.</li>
      </ol>
    </article>
  )
}
