import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { getQuestions, type Question } from '../services/teacherQuestionService'

export function useTeacherQuestions() {
    const [questions, setQuestions] = useState<Question[]>([])
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const live = useLiveRevision(true, 'questions')
    useEffect(() => {
        const controller = new AbortController()
        getQuestions(controller.signal)
            .then((rows) => {
                if (controller.signal.aborted) return
                setQuestions(rows)
                setFailed(false)
            })
            .catch(() => {
                if (!controller.signal.aborted) setFailed(true)
            })
        return () => controller.abort()
    }, [live, reload])

    function rememberSaved(saved: Question) {
        setQuestions(old => [saved, ...old.filter(q => q.id !== saved.id)])
    }

    return { questions, failed, rememberSaved, refresh: () => setReload(n => n + 1) }
}
