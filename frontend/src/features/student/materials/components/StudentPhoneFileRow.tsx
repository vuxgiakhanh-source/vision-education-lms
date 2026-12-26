import { Download, FileText, LoaderCircle, PencilLine, Presentation } from 'lucide-react'
import { StudentNewLabel } from '../../../../components/layout/student/StudentPhoneNotices'
import { fileMatches } from '../../../../components/layout/student/studentNoticeTargets'
import { StudentPhoneRow } from '../../../../components/layout/student/StudentPhoneParts'
import { fileSize } from '../../../../components/materials/materialFormatting'
import type { StudentMaterial } from '../services/studentMaterialService'

function fileIcon({ name, kind }: StudentMaterial) {
    if (/\.pptx?$/i.test(name)) return { icon: Presentation, tone: 'amber' } as const
    if (kind === 'exercise') return { icon: PencilLine, tone: 'blue' } as const
    return { icon: FileText, tone: /\.pdf$/i.test(name) ? 'red' : 'blue' } as const
}

/** Một tệp trong thẻ: bấm vào dòng để xem mô tả, bấm mũi tên để tải. */
export function StudentPhoneFileRow({ file, label, downloading, busy, onOpen, onDownload }: {
    file: StudentMaterial
    label?: string
    downloading: boolean
    busy: boolean
    onOpen: () => void
    onDownload: () => void
}) {
    const note = downloading ? 'Đang tải…' : [label, file.size_bytes === undefined ? undefined : fileSize(file.size_bytes)].filter(Boolean).join(' · ')
    const Icon = downloading ? LoaderCircle : Download
    return <StudentPhoneRow {...fileIcon(file)} title={file.name} note={note}
        label={<StudentNewLabel matches={item => fileMatches(item, file)} />} onClick={onOpen}
        action={<button type="button" className="grid size-12 flex-none place-items-center rounded-full text-[#48617f] active:bg-[#edf3fb] disabled:opacity-45"
            aria-label={'Tải ' + file.name} disabled={busy} onClick={onDownload}>
            <Icon size={19} strokeWidth={1.9} className={downloading ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
        </button>} />
}
