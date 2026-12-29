'use client'

import { RetryButton } from '../../../../components/RetryButton'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import dynamic from 'next/dynamic'
import { uploadExamSource, type UploadedExamSource } from '../../../../components/exams/examSourceService'
import Link from 'next/link'
import { getPracticeHistory, getQuestionSummary, practiceError } from '../services/studentPracticeService'
import type { PracticeHistoryItem, QuestionSummary } from '../types/studentPracticeTypes'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, ChartColumn, ChartNoAxesCombined, ChevronRight,
  Clock, FileText, FolderOpen, House, Pencil, Target, Upload,
} from 'lucide-react'
import { StudentPracticeLibrary } from '../components/StudentPracticeLibrary'
import { StudentPracticePrompt } from '../components/StudentPracticePrompt'
import type { PracticeQuestionFilter, PracticeSource } from '../practiceEntries'
import { practiceBreakdown } from '../practiceStatistics'
import { StudentPracticeStatistics } from '../components/StudentPracticeStatistics'
import { StudentPhoneTitle } from '../../../../components/layout/student/StudentPhoneTitle'
import { StudentPhonePractice } from '../components/StudentPhonePractice'
import { usePhone } from '../../../../lib/usePhone'
import { formatCenterDateTime, formatDayMonth } from '../../../../lib/date'
import styles from '../studentPracticeClasses'

const StudentRandomReview = dynamic(() => import('../components/StudentRandomReview'))
const StudentPracticeUpload = dynamic(() => import('../components/StudentPracticeUpload'))

const tabs = [
  ['Tổng quan', House], ['Kho đề & câu hỏi', FolderOpen, 'Kho đề'],
  ['Thống kê', ChartColumn],
] as const

function submittedTime(value: string) {
  const time = formatCenterDateTime(new Date(value))
  return `${formatDayMonth(time.slice(0, 10))} · ${time.slice(11, 16)}`
}

function HistoryRows({ items }: { items: PracticeHistoryItem[] }) {
  const [review, setReview] = useState<PracticeHistoryItem>()
  if (!items.length) return <p>Chưa có bài luyện nào đã nộp trong khoảng này.</p>
  return <div className="max-h-80 overflow-y-auto">
    {items.map(item => {
      const content = (<>

        <span className={styles.symbol}><FileText /></span>
        <strong className="break-words">{item.paper_title}{!item.available && ' (đề đã xóa)'}</strong>
        <small>{submittedTime(item.submitted_at)} · {Math.floor(item.seconds / 60)} phút {item.seconds % 60} giây</small>
        <span className={styles.badge} data-tone={item.gradable > 0 && item.correct === item.gradable ? 'green' : 'orange'}>
          {item.gradable ? `${item.correct}/${item.gradable} câu đúng` : 'Chưa có đáp án đối chiếu'}
        </span>
      </>)
      if (item.random_id) return <button type="button" key={'random-' + item.random_id}
        className={styles.result + ' w-full text-left'} onClick={() => setReview(item)}>{content}</button>
      return item.available
        ? <Link key={item.attempt_id} href={`/student-practice/attempts/${item.attempt_id}`} className={styles.result}>{content}</Link>
        : <div key={item.attempt_id} className={styles.result}>{content}</div>
    })}
    {review?.random_id && <StudentRandomReview id={review.random_id} title={review.paper_title} close={() => setReview(undefined)} />}
  </div>
}

export default function StudentPractice({ fromTeacher = false }: { fromTeacher?: boolean }) {
  const phone = usePhone()
  const [panel, setPanel] = useState<{ filename: string; source: UploadedExamSource }>()
  const [uploadError, setUploadError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const upload = useRef<AbortController | null>(null)
  const [uploading, setUploading] = useState(false)
  useEffect(() => () => upload.current?.abort(), [])

  async function selectFile(file: File) {
    if (upload.current) return
    // Tạm thời chỉ nhận đề Word (người dùng chốt 24/12/2026); máy chủ cũng từ chối PDF.
    if (!/\.docx$/i.test(file.name) || file.size > 50_000_000) {
      setUploadError('Tự luyện tạm thời chỉ nhận đề Word (.docx) tối đa 50 MB.')
      return
    }
    const controller = new AbortController()
    upload.current = controller
    setUploading(true)
    setUploadError('')
    try {
      const source = await uploadExamSource(file, controller.signal)
      if (!controller.signal.aborted) setPanel({ filename: file.name, source })
    } catch (error) {
      if (!controller.signal.aborted) setUploadError(practiceError(error).detail.message || 'Chưa tải được đề. Hãy thử lại.')
    } finally {
      upload.current = null
      if (!controller.signal.aborted) setUploading(false)
    }
  }
  const [tab, setTab] = useState(fromTeacher ? 'Kho đề & câu hỏi' : 'Tổng quan')
  const [statisticsPeriod, setStatisticsPeriod] = useState(30)
  const daysBack = Math.max(30, statisticsPeriod)
  const [loadedDays, setLoadedDays] = useState(0)
  const [libraryEntry, setLibraryEntry] = useState<{ source: PracticeSource; questions?: PracticeQuestionFilter }>({ source: fromTeacher ? 'teacher' : 'all' })

  function select(tabName: string) {
    if (tabName !== 'Thống kê') setStatisticsPeriod(30)
    setTab(tabName)
  }

  function openLibrary(source: PracticeSource, questions?: PracticeQuestionFilter) {
    setLibraryEntry({ source, questions })
    select('Kho đề & câu hỏi')
  }
  const overview = tab === 'Tổng quan'
  const stats = tab === 'Thống kê'
  const [summary, setSummary] = useState<QuestionSummary[]>([])
  const [history, setHistory] = useState<PracticeHistoryItem[]>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const showHistory = overview || stats
  const live = useLiveRevision(showHistory, 'practice', 'exams', 'personal', 'class_catalog', 'materials')
  useEffect(() => {
    if (!showHistory) return
    const controller = new AbortController()
    Promise.all([getPracticeHistory(controller.signal, daysBack), getQuestionSummary(controller.signal, daysBack)])
      .then(([items, breakdown]) => {
        if (controller.signal.aborted) return
        setLoadedDays(daysBack)
        setSummary(breakdown)
        setHistory(items)
        setFailed(false)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [showHistory, revision, live, daysBack])
  const feedback = failed ? <p role="alert">Chưa tải được lịch sử. <RetryButton onClick={() => {
    setFailed(false)
    setRevision(value => value + 1)
  }} /></p> : !history || loadedDays < daysBack ? <p role="status">Đang tải lịch sử…</p> : null
  const { chapters, suggestions } = practiceBreakdown(summary, 30)
  const visible = history?.filter(item => item.days_ago < statisticsPeriod) ?? []

  if (panel) {
    return <StudentPracticeUpload {...panel} onBack={() => setPanel(undefined)} onSaved={() => {
      setPanel(undefined)
      openLibrary('student')
    }} />
  }

  return (
    <div className={styles.practice}>
      <StudentPhoneTitle title="Tự luyện" />
      <header className={styles.banner}>
        <span><Pencil size={18} aria-hidden="true" /></span>
        <h1>Tự luyện</h1>
        <StudentPracticePrompt />
      </header>
      <nav aria-label="Tự luyện" className={styles.tabs}>
        {tabs.map(([name, Icon, shortName]) => (
          <button key={name} aria-label={name} aria-current={tab === name ? 'page' : undefined} onClick={() => name === 'Kho đề & câu hỏi' && tab !== name ? openLibrary('all') : select(name)}>
            <Icon />{shortName ? <><span className={styles.full}>{name}</span><span className={styles.short}>{shortName}</span></> : name}
          </button>
        ))}
        {stats && !phone && <label className={styles.statsRange}>
          <select aria-label="Khoảng thời gian thống kê" value={statisticsPeriod} onChange={event => setStatisticsPeriod(Number(event.target.value))}>
            <option value={7}>7 ngày gần nhất</option>
            <option value={30}>30 ngày gần nhất</option>
          </select>
        </label>}
      </nav>
      {stats && phone && <div role="group" aria-label="Khoảng thời gian thống kê" className="mb-1 grid grid-cols-2 gap-1 rounded-[14px] bg-[#e4ebf5] p-1">
        {[7, 30].map(days => <button key={days} type="button" aria-pressed={statisticsPeriod === days} onClick={() => setStatisticsPeriod(days)}
          className="min-h-10 rounded-[11px] text-[14px] font-[650] text-[#3f5878] aria-pressed:bg-white aria-pressed:text-[#185aa9]">{days} ngày</button>)}
      </div>}
      <input hidden type="file" ref={picker} accept=".docx" onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void selectFile(file)
      }} />
      {uploadError && <p role="alert" className="p-3 text-red-700">{uploadError}</p>}
      {overview && phone && <StudentPhonePractice chapters={chapters} history={visible} feedback={feedback} uploading={uploading}
        onUpload={() => picker.current?.click()} onOpenLibrary={openLibrary} onStatistics={() => select('Thống kê')} />}
      {overview && !phone && <div className={styles.grid}>
        <div className={styles.actions}>
          <button onClick={() => openLibrary('teacher')}><FileText aria-hidden="true" /><span>Làm đề<br />của cô</span><ChevronRight aria-hidden="true" /></button>
          <button disabled={uploading} onClick={() => picker.current?.click()}><Upload aria-hidden="true" />
            <span>{uploading ? 'Đang tải đề…' : <>Tải đề lên<br />của em</>}</span><ChevronRight aria-hidden="true" /></button>
        </div>
        <section className={styles.progress}>
          <h2><ChartNoAxesCombined />Chương cần cải thiện
            <button onClick={() => select('Thống kê')}>Xem chi tiết <ArrowRight /></button>
          </h2>
          {!chapters.length && <p>Chưa có kết quả theo chương trong 30 ngày qua.</p>}
          {chapters.slice(0, 3).map(({ chapter: name, correct, checked: total }, index) => {
            const color = ['#ff6868', '#ffac49', '#ffc414'][index]
            const percent = Math.round(correct / total * 100)
            return <div key={name} className={styles.chapter}>
              <strong>{name || 'Chưa gắn chương'}</strong><span>{correct}/{total} câu</span>
              <div style={{ backgroundColor: color + '24' }}><div style={{ width: percent + '%', backgroundColor: color }} /></div>
              <b>{percent}%</b>
            </div>
          })}
        </section>
        <section className={styles.list}>
          <h2><Target />Gợi ý luyện tập
            <button onClick={() => openLibrary('all', { reviewWrong: true })}>Ôn câu sai <ArrowRight /></button>
          </h2>
          {!suggestions.length && <p>Gợi ý sẽ hiện khi có câu sai đã gắn dạng bài.</p>}
          {suggestions.map(({ grade, chapter, lesson, type, correct, wrong }) => (
            <button key={JSON.stringify([grade, chapter, lesson, type])} className={`${styles.result} w-full text-left`}
              onClick={() => openLibrary('all', { grade, chapter, lesson, type })}>
              <span className={styles.symbol}><Target /></span>
              <strong>{type}</strong><small>{[grade && 'Khối ' + grade, chapter, lesson].filter(Boolean).join(' · ')}</small>
              <span className={styles.badge} data-tone="orange">{correct}/{correct + wrong} câu đúng</span>
            </button>
          ))}
        </section>
        <section className={styles.list}>
          <h2><Clock />Lịch sử luyện tập
            <button onClick={() => select('Thống kê')}>Xem 30 ngày <ArrowRight /></button>
          </h2>
          {feedback ?? <HistoryRows items={visible.slice(0, 3)} />}
        </section>
      </div>}
      {tab === 'Kho đề & câu hỏi' && <StudentPracticeLibrary uploading={uploading} onUpload={() => picker.current?.click()} initialSource={libraryEntry.source} questionFilter={libraryEntry.questions} />}
      {stats && (feedback ?? <StudentPracticeStatistics summary={summary} items={visible} period={statisticsPeriod} onPractice={(chapter, type, lesson, grade) => openLibrary('all', { chapter, type, lesson, grade })}>
        <HistoryRows items={visible} />
      </StudentPracticeStatistics>)}

    </div>
  )
}
