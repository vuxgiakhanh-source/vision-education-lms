import { StudentNewLabel, studentHighlight } from '../../../../components/layout/student/StudentPhoneNotices'
import { practiceMatches } from '../../../../components/layout/student/studentNoticeTargets'
import { BookOpen, ChartNoAxesCombined, ChartSpline, Clock, FileText, Play, UserRound } from 'lucide-react'
import { type Entry, paperStatusLabels } from '../practiceEntries'
import type { SavedCollection } from '../types/studentPracticeTypes'
import styles from '../studentPracticeClasses'

export type PaperStart = { editSaved: (collection: SavedCollection) => void; removeSaved: (id: string) => void; startingId: number | null; start: (entry: Entry) => void; remove: (id: number) => void; editLabels: (entry: Entry) => void }

// Nút mở đề; null thì nơi gọi hiện nút xem chi tiết.
export function paperAction(entry: Entry, className: string, { startingId, start, remove, removeSaved, editSaved, editLabels }: PaperStart) {
  if (entry.collection) {
    const collection = entry.collection
    const { id, status } = collection
    return <>
      <button className={className} disabled={startingId !== null} onClick={() => start(entry)}>
        <Play size={14} /> {status === 'in-progress' ? 'Tiếp tục' : status === 'attempted' ? 'Làm lại' : 'Luyện đề ghép'}
      </button>
      <button className="p-2 text-sm" onClick={() => editSaved(collection)}>Sửa đề</button>
      <button className="p-2 text-sm text-red-700" onClick={() => removeSaved(id)}>Xóa đề</button>
    </>
  }
  if (entry.paperId !== undefined) {
    const paperId = entry.paperId
    const action = entry.paperStatus === 'in-progress' ? 'Tiếp tục' : entry.paperStatus === 'attempted' ? 'Làm lại' : 'Làm bài'
    return <><button className={className} disabled={startingId !== null} onClick={() => start(entry)}>
      <Play size={14} aria-hidden="true" /> {startingId === paperId ? 'Đang mở…' : action}
    </button>
      {entry.owner === 'student' && <button className="p-2 text-sm" disabled={startingId !== null}
        onClick={() => editLabels(entry)}>Sửa phân loại</button>}
      {entry.owner === 'student' && <button className="p-2 text-sm text-red-700" disabled={startingId !== null}
        onClick={() => remove(paperId)}>Xóa đề</button>}
    </>
  }
  return null
}

const paperArtwork: Record<string, { color: string; Icon: typeof ChartSpline }> = {
  'Đạo hàm': { color: 'blue', Icon: ChartSpline },
  'Ứng dụng đạo hàm': { color: 'violet', Icon: ChartNoAxesCombined },
  'Hàm số': { color: 'mint', Icon: ChartSpline },
  'Hàm số lượng giác': { color: 'amber', Icon: ChartSpline },
  'Nguyên hàm': { color: 'rose', Icon: ChartNoAxesCombined },
}

export function PaperCards({ entries, openEntry, paperStart }: { entries: Entry[]; openEntry: (entry: Entry) => void; paperStart: PaperStart }) {
  return (
    <ul className={styles.paperGrid} aria-label="Danh sách đề dạng thẻ">
      {entries.map(entry => {
        const artworkChapter = entry.chapters.includes('Nguyên hàm') ? 'Nguyên hàm' : entry.chapters[0]
        const { color, Icon } = paperArtwork[artworkChapter] ?? paperArtwork['Đạo hàm']
        const status = entry.paperStatus ?? 'unattempted'
        const OwnerIcon = entry.owner === 'teacher' ? BookOpen : UserRound
        return (
          <li key={entry.id} className={`${styles.libraryCard} ${styles.paperCard}${studentHighlight}`} data-color={color}>
            <div className={styles.paperArtwork} aria-hidden="true">
              <span className={styles.paperWorksheet}><Icon size={43} strokeWidth={1.45} /></span>
            </div>
            <div className={styles.paperBody}>
              <div className={styles.paperTags}>
                {entry.grade && <span>Khối {entry.grade}</span>}
                <span data-chapter>{entry.category}</span>
              </div>
              <h3>{entry.title} {entry.owner === 'teacher' && <StudentNewLabel matches={item => practiceMatches(item, entry.title)} />}</h3>
              <div className={styles.paperMeta}>
                <span><OwnerIcon size={14} aria-hidden="true" /> {entry.owner === 'teacher' ? 'Của cô' : 'Của em'}</span>
                <span><FileText size={14} aria-hidden="true" /> {entry.count} câu</span>
                {!!entry.durationMinutes && <span><Clock size={14} aria-hidden="true" /> {entry.durationMinutes} phút</span>}
                <span className={styles.paperStatus} data-status={status}>{paperStatusLabels[status]}</span>
              </div>
              {paperAction(entry, `${styles.libraryOutline} ${styles.paperAction}`, paperStart)
                ?? <button className={`${styles.libraryOutline} ${styles.paperAction}`} onClick={() => openEntry(entry)}>Xem chi tiết</button>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
