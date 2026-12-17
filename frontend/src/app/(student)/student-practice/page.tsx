import Link from 'next/link'
import { ArrowRight, ClipboardCheck, FileText, Target } from 'lucide-react'
import { EmptyState } from '../../../components/EmptyState'
import { StudentPageBanner } from '../../../components/layout/student/StudentPageBanner'

export default function StudentPracticeRoute() {
  return (
    <>
      <StudentPageBanner compact title="Tự luyện" icon={<ClipboardCheck aria-hidden="true" />} />

      <div className="mt-4 grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="practice-list-title" className="min-w-0 rounded-2xl border border-[var(--dashboard-card-line)] bg-(image:--dashboard-card-fill) p-4 shadow-(--dashboard-card-shadow) sm:p-5">
          <h2 id="practice-list-title" className="flex items-center gap-2 text-lg font-extrabold">
            <FileText aria-hidden="true" className="size-5 shrink-0 text-(--dashboard-icon-ink)" /> Đề luyện
          </h2>
          <Link href="/student-practice/dao-ham" className="mt-3 flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--dashboard-card-line)] bg-(image:--dashboard-highlight-fill) px-3 py-3 hover:border-(--dashboard-blue-fill) sm:px-4">
            <div className="min-w-0">
              <p className="font-bold">Luyện đề Đạo hàm</p>
              <p className="mt-0.5 text-sm text-[#536b8d]">Đề mẫu · 3 câu</p>
            </div>
            <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-(--dashboard-action-ink)" />
          </Link>
        </section>

        <section aria-labelledby="practice-topics-title" className="min-w-0 rounded-2xl border border-[var(--dashboard-card-line)] bg-(image:--dashboard-card-fill) p-4 shadow-(--dashboard-card-shadow) sm:p-5">
          <h2 id="practice-topics-title" className="flex items-center gap-2 text-lg font-extrabold">
            <Target aria-hidden="true" className="size-5 shrink-0 text-(--dashboard-icon-ink)" /> Dạng cần ôn
          </h2>
          <EmptyState icon={Target} title="Chưa có dữ liệu luyện tập" />
        </section>
      </div>
    </>
  )
}
