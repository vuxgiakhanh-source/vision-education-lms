import { randomUuid } from '../../../../lib/randomUuid'
import { useInputDialog } from '../../../../components/useInputDialog'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
    ArrowDown,
    ArrowUp,
    Check,
    ChevronDown,
    ChevronRight,
    Folder as Icon,
    GripVertical,
    MousePointer2,
    Pencil,
    Plus,
    Shapes,
    Trash2,
    X,
} from 'lucide-react'
import { folderIndex, type Folder, type Scope, type Tree } from '../services/teacherFolderService'
import s from './TeacherFolderEditor.module.css'

const help = [
    [Plus, 'Thêm thư mục', 'Chọn thư mục cha, rồi bấm Thêm thư mục.'],
    [Pencil, 'Sửa tên', 'Bấm bút chì, nhập tên rồi nhấn Enter.'],
    [Trash2, 'Xóa thư mục', 'Nội dung vẫn được giữ trong kho.'],
    [GripVertical, 'Kéo thả', 'Kéo vào thư mục để chuyển vào trong, hoặc kéo tới mép dòng để đổi thứ tự.'],
] as const

type Props = {
    initial: Tree
    grade: number
    scope: Scope
    busy: boolean
    error: string
    close: () => void
    save: (tree: Tree) => Promise<boolean>
}

export function TeacherFolderEditor({ initial, grade, scope, busy, error, close, save }: Props) {
    const { confirmAction, inputDialog } = useInputDialog()
    const dialog = useRef<HTMLDialogElement>(null)
    const [nodes, setNodes] = useState(initial.nodes)
    const [selected, select] = useState(String(grade))
    const [open, setOpen] = useState(new Set(['root', String(grade)]))
    const [editing, edit] = useState<Folder>()
    const [target, setTarget] = useState('')
    const [message, setMessage] = useState('')
    const { children, paths } = folderIndex(nodes)
    const active = nodes.find((n) => n.id === selected)
    const siblings = children.get(active?.parent ?? '') ?? []
    const index = siblings.findIndex((n) => n.id === selected)
    const parent = active?.kind === 'type' ? active.parent : selected
    const questions = scope === 'questions'
    const parentDepth = paths.get(parent)?.length ?? 0
    const addKind = questions && parentDepth === 2 ? 'type' : 'folder'
    const addLabel = !questions ? 'Thêm thư mục' : ['Thêm chương', 'Thêm bài', 'Thêm dạng bài'][parentDepth]
    const editingDepth = editing ? (paths.get(editing.parent)?.length ?? 0) + 1 : 0

    useEffect(() => {
        const el = dialog.current!
        el.showModal()
        return () => el.close()
    }, [])

    function expand(id: string, value = true) {
        const next = new Set(open)
        if (value) {
            next.add('root')
            next.add(id)
        } else next.delete(id)
        setOpen(next)
    }

    function add(kind: Folder['kind']) {
        const next = new Set(open)
        next.add('root')
        next.add(paths.get(parent)?.[0].parent ?? parent)
        for (const item of paths.get(parent) ?? []) next.add(item.id)
        setOpen(next)
        setMessage('')
        edit({ id: 'f-' + randomUuid(), name: '', kind, parent })
    }

    function finish() {
        if (!editing) return nodes
        const item = { ...editing, name: editing.name.trim() }
        if (!item.name) {
            setMessage('Nhập tên trước khi xác nhận.')
            return
        }
        const next = nodes.some((n) => n.id === item.id)
            ? nodes.map((n) => (n.id === item.id ? item : n))
            : [...nodes, item]
        if (!apply(next, item)) return
        edit(undefined)
        return next
    }

    function apply(next: Folder[], item: Folder) {
        if (
            next.some(
                (n) =>
                    n.id !== item.id &&
                    n.parent === item.parent &&
                    n.name.toLocaleLowerCase('vi') === item.name.toLocaleLowerCase('vi'),
            )
        ) {
            setMessage('Tên này đã có trong cùng thư mục.')
            return false
        }
        const all = folderIndex(next).paths
        if (all.size !== next.length || [...all.values()].some((path) => path.length > 12)) {
            setMessage('Không thể chuyển vào thư mục con hoặc tạo quá 12 cấp.')
            return false
        }
        if (questions) {
            for (const [id, path] of all) {
                const before = paths.get(id)
                if (before?.length === path.length && before.every((node, i) => node.id === path[i].id)) continue
                const depth = path.length
                const kind = path[depth - 1].kind
                if ((kind === 'type' && depth !== 3) || (kind === 'folder' && depth > 2)) {
                    setMessage('Mỗi khối có chương, mỗi chương có bài, và dạng bài nằm ngay dưới bài.')
                    return false
                }
            }
        }
        setMessage('')
        setNodes(next)
        select(item.id)
        expand(item.parent)
        return true
    }

    function move(id: string, to: string, where: string) {
        const source = nodes.find((n) => n.id === id)
        if (!source || id === to) return
        const dest = nodes.find((n) => n.id === to)
        if (paths.get(id)?.[0].parent !== (paths.get(to)?.[0].parent ?? to)) {
            setMessage('Chỉ chuyển được trong cùng khối.')
            return
        }
        const item = { ...source, parent: dest && where !== 'inside' ? dest.parent : to }
        const next = nodes.filter((n) => n.id !== id)
        const pos = next.findIndex((n) => n.id === to)
        next.splice(where === 'inside' ? next.length : pos + Number(where === 'after'), 0, item)
        apply(next, item)
    }

    async function remove(n: Folder) {
        const ids = new Set([...paths].filter(([, path]) => path.some((v) => v.id === n.id)).map(([id]) => id))
        if (
            !await confirmAction(
                'Xóa “' +
                    n.name +
                    '”' +
                    (ids.size > 1 ? ' và ' + (ids.size - 1) + ' thư mục con' : '') +
                    '? Nội dung vẫn còn trong kho.',
                'Xóa thư mục', true,
            )
        )
            return
        setNodes(nodes.filter((row) => !ids.has(row.id)))
        select(n.parent)
        setMessage('')
    }

    function input() {
        if (!editing) return null
        return (
            <div className={s.input} key={editing.id}>
                {editing.kind === 'type' ? <Shapes /> : <Icon />}
                <input
                    autoFocus
                    ref={(el) => {
                        el?.scrollIntoView({ block: 'nearest' })
                    }}
                    maxLength={80}
                    aria-label="Tên mới"
                    placeholder={editing.kind === 'type' ? 'Tên dạng bài' : questions && editingDepth <= 2 ? (editingDepth === 1 ? 'Tên chương' : 'Tên bài') : 'Tên thư mục'}
                    value={editing.name}
                    onChange={(e) => {
                        edit({ ...editing, name: e.target.value })
                        setMessage('')
                    }}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish()
                        if (e.key === 'Escape') {
                            e.preventDefault()
                            edit(undefined)
                            setMessage('')
                        }
                    }}
                />
                <button aria-label="Xác nhận tên" onClick={finish}>
                    <Check />
                </button>
                <button
                    aria-label="Hủy nhập tên"
                    onClick={() => {
                        edit(undefined)
                        setMessage('')
                    }}
                >
                    <X />
                </button>
            </div>
        )
    }

    function branch(id: string, name: string, depth: number, node?: Folder): ReactNode {
        const root = id === 'root'
        const list = children.get(id) ?? []
        const adding = editing?.parent === id && !paths.has(editing.id)
        const expanded = open.has(id)
        const toggle = root || list.length > 0 || adding
        const Kind = node?.kind === 'type' ? Shapes : Icon
        const at = (y: number, box: DOMRect) => {
            const ratio = (y - box.top) / box.height
            if (!node) return 'inside'
            if (ratio < 0.26 || (node.kind === 'type' && ratio < 0.5)) return 'before'
            return ratio > 0.74 || node.kind === 'type' ? 'after' : 'inside'
        }
        return (
            <div key={id}>
                <div
                    className={s.row}
                    style={{ paddingLeft: 'calc(var(--step, 23px) * ' + Math.min(depth, 6) + ')' }}
                    data-drop={target.split(':')[0] === id ? target.split(':')[1] : undefined}
                    data-active={selected === id && !editing}
                    onDragOver={(e) => {
                        if (root || editing) return
                        e.preventDefault()
                        setTarget(id + ':' + at(e.clientY, e.currentTarget.getBoundingClientRect()))
                    }}
                    onDrop={(e) => {
                        e.preventDefault()
                        setTarget('')
                        if (!root && !editing)
                            move(
                                e.dataTransfer.getData('text/plain'),
                                id,
                                at(e.clientY, e.currentTarget.getBoundingClientRect()),
                            )
                    }}
                >
                    {node && !editing ? (
                        <span
                            draggable
                            className={s.grip}
                            onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', id)
                                e.dataTransfer.effectAllowed = 'move'
                                select(id)
                            }}
                            onDragEnd={() => setTarget('')}
                        >
                            <GripVertical />
                        </span>
                    ) : (
                        <span />
                    )}
                    {toggle ? (
                        <button
                            aria-label={(expanded ? 'Thu gọn ' : 'Mở ') + name}
                            disabled={!!editing}
                            onClick={() => expand(id, !expanded)}
                        >
                            {expanded ? <ChevronDown /> : <ChevronRight />}
                        </button>
                    ) : (
                        <span />
                    )}
                    {editing?.id === id ? (
                        input()
                    ) : (
                        <>
                            <button
                                className={s.name}
                                disabled={!!editing}
                                title={name}
                                onClick={() => {
                                    if (root) expand(id, !expanded)
                                    else {
                                        select(id)
                                        expand(id)
                                    }
                                    setMessage('')
                                }}
                            >
                                <Kind />
                                <span>{name}</span>
                                {node?.kind === 'type' && <small>Dạng bài</small>}
                                {questions && node?.kind === 'folder' && depth <= 3 && <small>{depth === 2 ? 'Chương' : 'Bài'}</small>}
                            </button>
                            {node && !editing && (
                                <>
                                    <button
                                        aria-label={'Đổi tên ' + name}
                                        onClick={() => {
                                            edit(node)
                                            setMessage('')
                                        }}
                                    >
                                        <Pencil />
                                    </button>
                                    <button aria-label={'Xóa ' + name} className={s.red} onClick={() => remove(node)}>
                                        <Trash2 />
                                    </button>
                                </>
                            )}
                        </>
                    )}
                </div>
                {expanded && (
                    <>
                        {root && ['10', '11', '12'].map((g) => branch(g, 'Khối ' + g, 1))}
                        {list.map((n) => branch(n.id, n.name, depth + 1, n))}
                        {adding && (
                            <div style={{ paddingLeft: 'calc(var(--step, 23px) * ' + Math.min(depth + 1, 6) + ')' }}>
                                {input()}
                            </div>
                        )}
                    </>
                )}
            </div>
        )
    }

    return (
        <dialog
            ref={dialog}
            className={s.modal}
            aria-labelledby="folder-title"
            onCancel={(e) => {
                e.preventDefault()
                if (!busy) close()
            }}
        >
            {inputDialog}
            <header>
                <span>
                    <Icon />
                </span>
                <div>
                    <h2 id="folder-title">Chỉnh sửa cây thư mục</h2>
                    <p>
                        {questions
                            ? 'Sắp xếp kiến thức và dạng bài theo khối.'
                            : 'Sắp xếp, thêm, sửa hoặc xóa thư mục tài liệu.'}
                    </p>
                </div>
                <button disabled={busy} aria-label="Đóng" onClick={close}>
                    <X />
                </button>
            </header>
            <div className={s.body}>
                <fieldset className={s.card} disabled={busy}>
                    <div className={s.bar}>
                        <button disabled={!!editing || !addLabel} onClick={() => add(addKind)}>
                            <Plus />
                            {addLabel ?? 'Chọn chương hoặc bài'}
                        </button>
                        <button
                            aria-label="Lên"
                            disabled={!!editing || index <= 0}
                            onClick={() => move(selected, siblings[index - 1].id, 'before')}
                        >
                            <ArrowUp />
                            <span>Lên</span>
                        </button>
                        <button
                            aria-label="Xuống"
                            disabled={!!editing || index < 0 || index >= siblings.length - 1}
                            onClick={() => move(selected, siblings[index + 1].id, 'after')}
                        >
                            <ArrowDown />
                            <span>Xuống</span>
                        </button>
                    </div>
                    <div className={s.scroll}>{branch('root', 'Tất cả khối', 0)}</div>
                    {!nodes.length && !editing && (
                        <p className={s.hint}>
                            Chọn khối rồi bấm <b>{questions ? 'Thêm chương' : 'Thêm thư mục'}</b> để bắt đầu.
                        </p>
                    )}
                </fieldset>
                <aside>
                    <div className={s.art} aria-hidden>
                        <div />
                        <MousePointer2 />
                        <Plus />
                    </div>
                    <h3>Hướng dẫn nhanh</h3>
                    {help.map(([Symbol, title, detail]) => (
                        <div key={title} className={s.tip}>
                            <span>
                                <Symbol />
                            </span>
                            <div>
                                <b>{questions && title === 'Thêm thư mục' ? 'Thêm chương, bài, dạng' : title}</b>
                                <p>{questions && title === 'Thêm thư mục'
                                    ? 'Chọn cấp trong cây để thêm mục bên dưới. Bài có thể để trống phần dạng.'
                                    : detail}</p>
                            </div>
                        </div>
                    ))}
                    {questions && <p>Dạng bài là cấp cuối, dùng để xếp câu hỏi.</p>}
                </aside>
            </div>
            <footer>
                {(message || error) && (
                    <p className={s.error} role="alert">
                        {message || error}
                    </p>
                )}
                <button disabled={busy} onClick={close}>
                    Hủy
                </button>
                <button
                    disabled={busy}
                    onClick={() => {
                        const next = finish()
                        if (!next) return
                        const ids = new Set(next.map((n) => n.id))
                        const assignments = Object.fromEntries(
                            Object.entries(initial.assignments).filter(([, id]) => ids.has(id)),
                        )
                        void save({ ...initial, nodes: next, assignments })
                    }}
                >
                    <Check />
                    {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
                </button>
            </footer>
        </dialog>
    )
}
