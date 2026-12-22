import type { QuestionSummary } from './types/studentPracticeTypes'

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
