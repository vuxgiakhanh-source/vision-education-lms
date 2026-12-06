'use client'

import { useId, useState, type KeyboardEvent } from 'react'
import { BarChart3, BookOpen, Calculator, ChevronDown, ClipboardList, Download, FileText, Folder, Search, SquareCheck } from 'lucide-react'
import { EmptyState } from '../../../../components/EmptyState'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { formatDayMonth } from '../../../../lib/date'
import { materialFormats, materials, mathCatalog, type MaterialChapter, type MaterialGroup } from '../mock/studentMaterialsMock'
import styles from './StudentMaterialsPage.module.css'

const tabs = [
  { id: 'math', label: 'Toán THPT', icon: Calculator },
  { id: 'hsa', label: 'HSA', icon: ClipboardList },
  { id: 'tsa', label: 'TSA', icon: BarChart3 },
] as const

const groups = [
  { id: 'theory', label: 'Lý thuyết', icon: BookOpen, open: true },
  { id: 'worksheet', label: 'Phiếu bài tập', icon: ClipboardList, open: true },
  { id: 'review', label: 'Đề ôn tập', icon: FileText, open: false },
  { id: 'solutions', label: 'Lời giải', icon: SquareCheck, open: false },
] satisfies { id: MaterialGroup; label: string; icon: typeof Folder; open: boolean }[]

function searchKey(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

function SearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <label className={styles.search}>
      <Search aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={`${label}…`} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}

export function StudentMaterialsPage() {
  const tabsId = useId()
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('math')
  const [selection, setSelection] = useState<{ grade: number; chapter: MaterialChapter; topicId?: string }>({ grade: 12, chapter: mathCatalog[2].chapters[0] })
  const [catalogSearch, setCatalogSearch] = useState('')
  const [fileSearch, setFileSearch] = useState('')
  const [format, setFormat] = useState('all')
  const catalogQuery = searchKey(catalogSearch)
  const fileQuery = searchKey(fileSearch)
  const selectedTopic = selection.chapter.topics.find(topic => topic.id === selection.topicId)
  const visibleFiles = materials.filter(file => file.chapterId === selection.chapter.id
    && (!selection.topicId || selection.topicId === file.topicId)
    && (format === 'all' || file.format === format)
    && searchKey(`${file.title} ${file.description} ${file.format}`).includes(fileQuery))
  const visibleCatalog = mathCatalog.map(({ grade, chapters }) => ({
    grade,
    chapters: chapters.filter(chapter => searchKey(`Lớp ${grade} ${chapter.title} ${chapter.topics.map(topic => topic.title).join(' ')}`).includes(catalogQuery)),
  })).filter(item => item.chapters.length > 0)

  function pickChapter(grade: number, chapter: MaterialChapter, topicId?: string) {
    setSelection({ grade, chapter, topicId })
    setFileSearch('')
    setFormat('all')
  }

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex(item => item.id === tab)
    const positions: Record<string, number> = { ArrowLeft: (index - 1 + tabs.length) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }
    const next = positions[event.key]
    if (next === undefined) return
    event.preventDefault()
    setTab(tabs[next].id)
    event.currentTarget.querySelectorAll('button')[next]?.focus()
  }

  return (
    <div className={styles.library}>
      <StudentPageBanner compact title="Kho tài liệu" icon={<Folder aria-hidden="true" />} />

      <div className={styles.tabs} role="tablist" aria-label="Nhóm tài liệu" onKeyDown={handleTabKey}>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} id={`${tabsId}-${id}`} role="tab" type="button" aria-controls={`${tabsId}-panel`} aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}><Icon aria-hidden="true" />{label}</button>
        ))}
      </div>

      <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
        {tab === 'math' ? (
          <div className={styles.workspace}>
            <aside className={`${styles.panel} ${styles.catalog}`} aria-labelledby="materials-catalog-title">
              <h2 id="materials-catalog-title"><Folder aria-hidden="true" />Mục lục Toán THPT</h2>
              <SearchField label="Tìm chương, chủ đề" value={catalogSearch} onChange={setCatalogSearch} />
              {visibleCatalog.length ? <div className={styles.tree}>
                {visibleCatalog.map(({ grade, chapters }) => (
                  <details key={grade} open={grade === selection.grade || Boolean(catalogQuery)} className={styles.branch} data-active={grade === selection.grade || undefined}>
                    <summary><Folder aria-hidden="true" />Lớp {grade}<ChevronDown aria-hidden="true" className={styles.chevron} /></summary>
                    <div className={styles.children}>
                      {chapters.map(chapter => (
                        <details key={chapter.id} open={chapter.id === selection.chapter.id || Boolean(catalogQuery)} className={styles.branch}>
                          <summary><Folder aria-hidden="true" />{chapter.title}<ChevronDown aria-hidden="true" className={styles.chevron} /></summary>
                          <div className={styles.children}>
                            <button type="button" aria-current={chapter.id === selection.chapter.id && !selection.topicId ? 'true' : undefined} onClick={() => pickChapter(grade, chapter)}>Tất cả trong chương</button>
                            {chapter.topics.map(topic => (
                              <button key={topic.id} type="button" aria-current={chapter.id === selection.chapter.id && topic.id === selection.topicId ? 'true' : undefined} onClick={() => pickChapter(grade, chapter, topic.id)}>{topic.title}</button>
                            ))}
                          </div>
                        </details>
                      ))}
                    </div>
                  </details>
                ))}
              </div> : <p className={styles.noChapters} role="status">Không tìm thấy chương hoặc chủ đề</p>}
            </aside>

            <section className={`${styles.panel} ${styles.files}`} aria-labelledby="materials-chapter-title">
              <div className={styles.fileHeader}>
                <div>
                  <p className={styles.breadcrumb}>Lớp {selection.grade} / {selection.chapter.title}</p>
                  <h2 id="materials-chapter-title"><Folder aria-hidden="true" />{selectedTopic?.title ?? selection.chapter.title}</h2>
                </div>
                <div className={styles.filters}>
                  <SearchField label="Tìm trong chương" value={fileSearch} onChange={setFileSearch} />
                  <label className={styles.format}>
                    <select aria-label="Lọc theo định dạng" value={format} onChange={event => setFormat(event.target.value)}>
                      <option value="all">Định dạng</option>
                      {materialFormats.map(value => <option key={value}>{value}</option>)}
                    </select>
                    <ChevronDown aria-hidden="true" />
                  </label>
                </div>
              </div>

              {visibleFiles.length ? (
                <div className={styles.groups}>
                  {groups.map(({ id, label, icon: Icon, open }) => {
                    const files = visibleFiles.filter(file => file.group === id)
                    if (!files.length) return null
                    return (
                      <details key={`${selection.chapter.id}-${id}`} data-group={id} className={styles.group} open={open || Boolean(fileQuery) || format !== 'all' || Boolean(selection.topicId)}>
                        <summary><Icon aria-hidden="true" /><span>{label}</span><small>{files.length} tệp</small><ChevronDown aria-hidden="true" className={styles.chevron} /></summary>
                        <ul>
                          {files.map(file => (
                            <li key={file.filename} className={styles.fileRow}>
                              <span className={styles.fileBadge} data-format={file.format}>{file.format}</span>
                              <div className={styles.fileName}><strong>{file.title}.{file.format.toLowerCase()}</strong><span>{file.description}</span></div>
                              <time dateTime={file.updated}>{formatDayMonth(file.updated)}</time>
                              <a href={`/materials-preview/${file.filename}`} download={`${file.title}.${file.format.toLowerCase()}`} aria-label={`Tải ${file.title}`}><Download aria-hidden="true" /></a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )
                  })}
                </div>
              ) : <EmptyState icon={Folder} title={fileQuery || format !== 'all' ? 'Không tìm thấy tệp phù hợp' : 'Chưa có tài liệu'} />}
            </section>
          </div>
        ) : (
          <section className={styles.panel} aria-label={tab.toUpperCase()}>
            <EmptyState icon={Folder} title={`Chưa có tài liệu ${tab.toUpperCase()}`} />
          </section>
        )}
      </div>
    </div>
  )
}
