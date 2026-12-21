import type { QuestionSummary } from './types/studentPracticeTypes'

// Dates are calendar days at the centre. Use UTC to subtract whole dates.
export function studyTerms(today: string, boundaries = ['09-01', '12-31', '01-01', '05-31']) {
  const now = Date.parse(today)
  const start = Number(today.slice(0, 4)) - Number(today.slice(5) < boundaries[0])
  const dates = boundaries.map(md => Date.parse(`${start + Number(md < boundaries[0])}-${md}`))
  const short = (stamp: number) => new Date(stamp).toISOString().slice(5, 10).split('-').reverse().join('/')
  return [0, 2].map(i => {
    const from = dates[i], end = dates[i + 1]
    return {
      label: `HK ${i ? 'II' : 'I'} · ${short(from)}–${short(end)}/${new Date(end).getUTCFullYear()}`,
      days: (now - from) / 86400000 + 1,
      exclude: Math.max(0, (now - end) / 86400000),
    }
  })
}

const accuracy = (correct: number, checked: number) => checked ? Math.round(100 * correct / checked) : 0

export type Totals = { correct: number; wrong: number }

export function practiceBreakdown(summary: QuestionSummary[], period: number) {
  const groups = new Map<string, Totals & { chapter: string; type: string; lesson: string; grade: number }>()
  for (const item of summary) {
    const { chapter, checks } = item
    const grade = item.grade ?? 0
    const lesson = item.lesson ?? ''
    const topic = item.exercise_type || (item.owner === 'student' && !lesson ? item.topic : '')
    if (!chapter && !topic) continue
    const key = JSON.stringify([grade, chapter, lesson, topic])
    const group = groups.get(key) ?? { grade, chapter, lesson, type: topic, correct: 0, wrong: 0 }
    for (const [days, right] of checks) {
      if (days >= period) continue
      if (right) group.correct++
      else group.wrong++
    }
    if (group.correct + group.wrong) groups.set(key, group)
  }
  const breakdown = Array.from(groups.values())
  const chapters = [...new Set(breakdown.map(item => JSON.stringify([item.grade, item.chapter])))].map(key => {
    const types = breakdown.filter(item => JSON.stringify([item.grade, item.chapter]) === key)
    const { grade, chapter } = types[0]
    const correct = types.reduce((sum, item) => sum + item.correct, 0)
    const wrong = types.reduce((sum, item) => sum + item.wrong, 0)
    return { chapter: (grade ? `Khối ${grade} · ` : '') + (chapter || 'Chưa gắn chương'), types, correct, checked: correct + wrong }
  })
  const suggestions = breakdown.filter(item => item.type && item.wrong > 0).sort((first, second) =>
    accuracy(first.correct, first.correct + first.wrong) - accuracy(second.correct, second.correct + second.wrong) || second.wrong - first.wrong,
  )
  chapters.sort((a, b) => a.correct / a.checked - b.correct / b.checked)
  return { chapters, suggestions: suggestions.slice(0, 3) }
}
