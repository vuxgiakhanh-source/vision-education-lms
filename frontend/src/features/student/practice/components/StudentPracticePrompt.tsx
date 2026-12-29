import { useEffect, useState } from 'react'
import { ClipboardCopy } from 'lucide-react'
import { getWordPrompt } from '../services/studentPracticeService'
import styles from '../studentPracticeClasses'

export function StudentPracticePrompt() {
  const [busy, setBusy] = useState(false)
  const [promptStatus, setPromptStatus] = useState('')
  const [manualPrompt, setManualPrompt] = useState('')

  async function copyPrompt() {
    setBusy(true)
    setPromptStatus('')
    let text: string
    try {
      text = await getWordPrompt()
    } catch {
      setPromptStatus('Chưa tải được danh mục của cô. Em thử lại nhé.')
      return
    } finally {
      setBusy(false)
    }
    setManualPrompt('')
    try {
      await navigator.clipboard.writeText(text)
      setPromptStatus('Đã chép. Em dán vào AI kèm đề để chuyển sang Word đúng mẫu.')
    } catch {
      setManualPrompt(text)
      setPromptStatus('Trình duyệt chưa cho sao chép tự động. Em có thể sao chép đoạn bên dưới.')
    }
  }

  useEffect(() => {
    if (!promptStatus || manualPrompt) return
    const timer = window.setTimeout(() => setPromptStatus(''), 4500)
    return () => window.clearTimeout(timer)
  }, [promptStatus, manualPrompt])

  return <div className={styles.bannerPrompt}>
    <button type="button" className={styles.libraryOutline}
      title="Dán vào AI để chuyển đề sang Word đúng mẫu rồi tải lên"
      disabled={busy} onClick={() => void copyPrompt()}>
      <ClipboardCopy size={16} aria-hidden="true" /> {busy ? 'Đang chép…' : 'Chép lệnh cho AI'}
    </button>
    {promptStatus && <div className={styles.questionPromptStatus} role="status">
      {promptStatus}
      {manualPrompt && <>
        <textarea aria-label="Lệnh cho AI chuyển đề sang Word" className={styles.questionPromptText}
          readOnly value={manualPrompt} onFocus={event => event.currentTarget.select()} />
        <button type="button" onClick={() => { setManualPrompt(''); setPromptStatus('') }}>Đóng</button>
      </>}
    </div>}
  </div>
}
