import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { isAxiosError } from 'axios'
import { Pencil } from 'lucide-react'
import { randomUuid } from '../../../../lib/randomUuid'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { folderIndex, readFolders, saveFolders, type Scope, type Tree } from '../services/teacherFolderService'
import { TeacherFolderEditor } from './TeacherFolderEditor'
import s from './teacherFolderEditorClasses'

export function useTeacherFolders(scope: Scope, grade: number, enabled = true) {
    const [tree, setTree] = useState<Tree>()
    const [draft, setDraft] = useState<Tree>()
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [retry, setRetry] = useState(0)
    const live = useLiveRevision(enabled, 'materials', 'questions')
    useEffect(() => {
        if (!enabled) return
        const controller = new AbortController()
        readFolders(scope, controller.signal).then(
            (result) => {
                if (!controller.signal.aborted) {
                    setTree((old) => (old && old.version > result.version ? old : result))
                }
            },
            () => {
                if (!controller.signal.aborted) setError('Không tải được thư mục.')
            },
        )
        return () => controller.abort()
    }, [scope, enabled, retry, live])

    const { paths } = useMemo(() => folderIndex(tree?.nodes ?? []), [tree])
    const all = [...paths.values()].map((path) => ({
        id: path[path.length - 1].id,
        name: path[path.length - 1].name,
        grade: path[0].parent,
        depth: path.length,
        kind: path[path.length - 1].kind,
        parent: path[path.length - 1].parent,
        ancestorIds: path.slice(0, -1).map(node => node.id),
        label: (grade ? '' : 'Khối ' + path[0].parent + ' / ') + path.map((n) => n.name).join(' / '),
    }))
    /** Các mục của khối đang xem. `all` giữ cả ba khối. */
    const options = all.filter(option => !grade || option.grade === String(grade))
    function ancestors(id: string, itemGrade: string) {
        const path = paths.get(tree?.assignments[id] ?? '')
        return path?.[0].parent === itemGrade ? path.map((n) => n.id) : []
    }

    async function save(next: Tree) {
        if (busy) return false
        setBusy(true)
        setError('')
        try {
            const result = await saveFolders(scope, next)
            setTree((old) => (old && old.version > result.version ? old : result))
            setDraft(undefined)
            return true
        } catch (err) {
            const detail = isAxiosError(err) && err.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không lưu được thư mục. Vui lòng thử lại.')
            return false
        } finally {
            setBusy(false)
        }
    }
    /** Thêm một mục vào cây và trả về mã của nó. Tên đã có ở cùng chỗ thì dùng lại mục đó. */
    async function add(parent: string, name: string, kind: 'folder' | 'type') {
        if (!tree) return
        const same = tree.nodes.find(node => node.parent === parent && node.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))
        if (same) return same.id
        const id = 'f-' + randomUuid()
        if (await save({ ...tree, nodes: [...tree.nodes, { id, name, kind, parent }] })) return id
        // Cây vừa đổi ở nơi khác: nạp bản mới để lần bấm sau lưu được.
        setRetry(value => value + 1)
    }
    /** Xếp câu vừa lưu vào cây. Đọc lại cây trước vì việc lưu câu có thể đã đổi phiên bản cây. */
    async function assign(id: string, target: string) {
        if (tree?.assignments[id] === target) return true
        let latest: Tree
        try {
            latest = await readFolders(scope)
        } catch {
            return false
        }
        if (latest.assignments[id] === target) return true
        const saved = await save({ ...latest, assignments: { ...latest.assignments, [id]: target } })
        if (!saved) setRetry(value => value + 1)
        return saved
    }
    function picker(ids: string[], itemGrade: string, done?: () => void) {
        const choices = options.filter((o) => o.grade === itemGrade)
        if (!tree || !choices.length) return null
        return (
            <select
                className={s.picker}
                aria-label="Xếp vào thư mục"
                disabled={busy}
                value={ids.length === 1 ? (ancestors(ids[0], itemGrade).at(-1) ?? '') : ''}
                onChange={async (e) => {
                    const assignments = { ...tree.assignments }
                    for (const id of ids) {
                        if (e.target.value && e.target.value !== 'clear') assignments[id] = e.target.value
                        else delete assignments[id]
                    }
                    if (await save({ ...tree, assignments })) done?.()
                }}
            >
                <option disabled value="">
                    Xếp vào thư mục…
                </option>
                <option value="clear">Bỏ khỏi thư mục</option>
                {choices.map((o) => (
                    <option key={o.id} value={o.id}>
                        {o.label}
                    </option>
                ))}
            </select>
        )
    }
    const control = (
        <>
            <button
                type="button"
                className={s.pen}
                aria-label="Chỉnh sửa cây thư mục"
                title="Chỉnh sửa cây thư mục"
                disabled={busy || !tree}
                onClick={() => {
                    setError('')
                    setDraft(tree)
                }}
            >
                <Pencil size={17} />
            </button>
            {error && !draft && (
                <button
                    type="button"
                    className={s.error}
                    onClick={() => {
                        setError('')
                        setRetry((v) => v + 1)
                    }}
                >
                    {error} Tải lại
                </button>
            )}
            {draft &&
                createPortal(
                    <TeacherFolderEditor
                        initial={draft}
                        scope={scope}
                        grade={grade || 12}
                        busy={busy}
                        error={error}
                        save={save}
                        close={() => {
                            setError('')
                            setDraft(undefined)
                            setRetry((v) => v + 1)
                        }}
                    />,
                    document.body,
                )}
        </>
    )
    return { control, options, all, ancestors, picker, add, assign, busy, error, ready: Boolean(tree), version: tree?.version }
}
