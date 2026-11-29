'use strict'

const storageKey = 'vision-lms-notebook-v1'
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long' })

const byId = id => document.getElementById(id)
const status = byId('status')
const list = byId('notes')
const search = byId('note-search')
const reader = byId('reader')
const title = byId('note-title')
const editor = byId('editor')
const titleField = byId('edit-title')
const bodyField = byId('edit-body')
const categoryFilter = byId('note-category')
const categoryField = byId('edit-category')
const otherCategory = 'Chưa phân loại'
const highlightColors = { blue: '=={blue}', red: '=={red}', purple: '=={purple}', yellow: '==' }
const deleteButton = byId('delete-note')

function readNotebook() {
  const blank = { notes: [], imported: [] }
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === null) return blank
    const data = JSON.parse(saved)
    const notebook = Array.isArray(data) ? { notes: data, imported: ['exam-room', 'exam-attempt'] } : data
    if (Array.isArray(notebook?.notes) && Array.isArray(notebook.imported) && notebook.notes.every(note => note &&
      ['id', 'title', 'body', 'updatedAt'].every(key => typeof note[key] === 'string') &&
      Number.isFinite(Date.parse(note.updatedAt)))) return notebook
  } catch {
    status.textContent = 'Không đọc được ghi chú đã lưu.'
    return blank
  }
  status.textContent = 'Dữ liệu ghi chú đã lưu không hợp lệ.'
  return blank
}

const savedNotebook = readNotebook()
const imported = new Set(savedNotebook.imported)
const newLessons = lessons.filter(note => !imported.has(note.id))
newLessons.forEach(note => imported.add(note.id))
const lessonCategories = new Map(lessons.map(note => [note.id, note.category]))
let notes = [...newLessons, ...savedNotebook.notes].map(note => ({
  ...note,
  category: typeof note.category === 'string' && note.category.trim() ? note.category : lessonCategories.get(note.id) ?? otherCategory,
}))
if ((newLessons.length || savedNotebook.notes.some(note => !note.category)) && !status.textContent) saveNotes(notes)
let selectedId = notes[0]?.id ?? null
let editing = null

function saveNotes(nextNotes) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ notes: nextNotes, imported: Array.from(imported) }))
    notes = nextNotes
    return true
  } catch {
    status.textContent = 'Không lưu được ghi chú. Nội dung đang sửa vẫn còn trong ô nhập.'
    return false
  }
}

function normalize(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

function renderList() {
  const query = normalize(search.value.trim())
  const category = categoryFilter.value
  const visible = notes.filter(note => (!category || note.category === category) &&
    normalize(`${note.title}\n${note.body}\n${note.category}`).includes(query))
  list.replaceChildren()
  for (const note of visible) {
    const row = document.createElement('li')
    const button = document.createElement('button')
    const name = document.createElement('strong')
    const date = document.createElement('time')
    name.textContent = note.title
    date.dateTime = note.updatedAt
    date.textContent = dateFormat.format(new Date(note.updatedAt))
    button.type = 'button'
    button.className = 'note-link'
    if (note.id === selectedId) button.setAttribute('aria-current', 'true')
    button.append(name, date)
    button.addEventListener('click', () => {
      if (!mayDiscardDraft()) return
      openNote(note.id)
      title.focus()
    })
    row.append(button)
    list.append(row)
  }
  byId('note-count').textContent = visible.length
  byId('list-empty').hidden = visible.length > 0
  byId('list-empty').textContent = notes.length ? 'Không tìm thấy ghi chú phù hợp.' : 'Ghi chú mới sẽ hiện ở đây.'
}

function renderCategories() {
  const selected = categoryFilter.value
  const options = Array.from(new Set([...lessonCategories.values(), ...notes.map(note => note.category)]))
    .sort((a, b) => a.localeCompare(b, 'vi'))
  categoryFilter.replaceChildren(new Option('Tất cả chủ đề', ''), ...options.map(label => new Option(label, label)))
  categoryFilter.value = options.includes(selected) ? selected : ''
  byId('categories').replaceChildren(...options.map(label => new Option(label, label)))
}

function renderBody(body) {
  const article = byId('note-body')
  article.replaceChildren()
  body.split(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/gm).forEach((section, index) => {
    if (index % 2 !== 0) {
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      code.textContent = section.trimEnd()
      pre.append(code)
      article.append(pre)
      return
    }

    const blocks = section.trim().split(/\n[ \t]*\n|\n(?=## )/).flatMap(block => {
      if (!block.startsWith('## ') || !block.includes('\n')) return [block]
      const lineBreak = block.indexOf('\n')
      return [block.slice(0, lineBreak), block.slice(lineBreak + 1)]
    })
    for (const block of blocks.filter(Boolean)) {
      const heading = block.startsWith('## ') && !block.includes('\n')
      const element = document.createElement(heading ? 'h3' : 'p')
      const content = heading ? block.slice(3) : block
      content.split(/(`[^`\n]+`|==[^=\n]+==|\*\*[^*\n]+\*\*)/).forEach((part, index) => {
        if (index % 2 === 0) {
          element.append(part)
          return
        }
        const isCode = part.startsWith('`')
        const delimiter = isCode ? 1 : 2
        const inline = document.createElement(isCode ? 'code' : part.startsWith('==') ? 'mark' : 'strong')
        let content = part.slice(delimiter, -delimiter)
        if (inline.tagName === 'MARK') {
          const color = content.match(/^\{(blue|red|purple)\}/)
          inline.dataset.color = color?.[1] ?? 'yellow'
          if (color) content = content.slice(color[0].length)
        }
        inline.textContent = content
        element.append(inline)
      })
      article.append(element)
    }
  })
}

function openNote(id) {
  selectedId = id
  editing = null
  editor.hidden = true
  const note = notes.find(item => item.id === id)
  reader.hidden = !note
  byId('empty-reader').hidden = Boolean(note)
  if (note) {
    title.textContent = note.title
    byId('reader-category').textContent = note.category
    const date = byId('note-date')
    date.dateTime = note.updatedAt
    date.textContent = dateFormat.format(new Date(note.updatedAt))
    renderBody(note.body)
  }
  renderCategories()
  renderList()
}

function openEditor(note = null) {
  editing = note ?? { id: null, title: '', body: '', category: categoryFilter.value }
  reader.hidden = true
  byId('empty-reader').hidden = true
  editor.hidden = false
  status.textContent = ''
  byId('editor-heading').textContent = note ? 'Chỉnh sửa ghi chú' : 'Ghi chú mới'
  deleteButton.hidden = note === null
  titleField.value = editing.title
  titleField.setCustomValidity('')
  bodyField.value = editing.body
  categoryField.value = editing.category
  titleField.focus()
}

function draftChanged() {
  return editing !== null && (titleField.value !== editing.title || bodyField.value !== editing.body || categoryField.value !== editing.category)
}

function mayDiscardDraft() {
  return !draftChanged() || window.confirm('Bỏ nội dung đang sửa chưa lưu?')
}

search.addEventListener('input', renderList)
categoryFilter.addEventListener('change', renderList)
titleField.addEventListener('input', () => titleField.setCustomValidity(''))
byId('new-note').addEventListener('click', () => {
  if (mayDiscardDraft()) openEditor()
})
byId('edit-note').addEventListener('click', () => openEditor(notes.find(note => note.id === selectedId)))
function formatSelection(opening, closing, invalidCharacter, possibleOpenings = [opening]) {
  const { selectionStart: start, selectionEnd: end, value } = bodyField
  if (start === end) {
    status.textContent = 'Chọn đoạn chữ trong ô Nội dung trước.'
    bodyField.focus()
    return
  }

  const selection = value.slice(start, end)
  if (selection.includes('\n') || selection.includes(invalidCharacter)) {
    status.textContent = 'Chọn một đoạn chữ trên cùng một dòng.'
    bodyField.focus()
    return
  }

  const alreadyFormatted = value.startsWith(closing, end)
    ? possibleOpenings.find(marker => value.slice(0, start).endsWith(marker))
    : undefined
  const rangeStart = start - (alreadyFormatted?.length ?? 0)
  const rangeEnd = end + (alreadyFormatted ? closing.length : 0)
  const remove = alreadyFormatted === opening
  const replacement = remove ? selection : `${opening}${selection}${closing}`
  bodyField.setRangeText(replacement, rangeStart, rangeEnd, 'select')
  const contentStart = rangeStart + (remove ? 0 : opening.length)
  bodyField.setSelectionRange(contentStart, contentStart + selection.length)
  status.textContent = ''
  bodyField.focus()
}

byId('highlight-buttons').querySelectorAll('button').forEach(button => {
  button.addEventListener('click', () => formatSelection(highlightColors[button.dataset.color], '==', '=', Object.values(highlightColors)))
})
byId('bold-selection').addEventListener('click', () => formatSelection('**', '**', '*'))
byId('heading-selection').addEventListener('click', () => {
  const { value, selectionStart, selectionEnd } = bodyField
  const start = value.lastIndexOf('\n', selectionStart - 1) + 1
  const nextLine = value.indexOf('\n', selectionEnd)
  const end = nextLine < 0 ? value.length : nextLine
  const line = value.slice(start, end)
  if (line.includes('\n')) {
    status.textContent = 'Chọn một dòng để làm tiêu đề mục.'
  } else {
    bodyField.setRangeText(line.startsWith('## ') ? line.slice(3) : `## ${line}`, start, end, 'select')
    status.textContent = ''
  }
  bodyField.focus()
})
byId('cancel-edit').addEventListener('click', () => {
  if (!mayDiscardDraft()) return
  openNote(selectedId)
  if (selectedId) byId('edit-note').focus()
  else byId('new-note').focus()
})

editor.addEventListener('submit', event => {
  event.preventDefault()
  const noteTitle = titleField.value.trim()
  if (!noteTitle) {
    titleField.setCustomValidity('Nhập tiêu đề cho ghi chú.')
    titleField.reportValidity()
    return
  }
  const note = {
    id: editing.id ?? crypto.randomUUID(),
    title: noteTitle,
    body: bodyField.value,
    category: categoryField.value.trim() || otherCategory,
    updatedAt: new Date().toISOString(),
  }
  if (!saveNotes([note, ...notes.filter(item => item.id !== note.id)])) return
  search.value = ''
  categoryFilter.value = ''
  openNote(note.id)
  status.textContent = 'Đã lưu ghi chú.'
  title.focus()
})

deleteButton.addEventListener('click', () => {
  if (!editing?.id || !window.confirm(`Xóa ghi chú “${editing.title}”?`)) return
  if (!saveNotes(notes.filter(note => note.id !== editing.id))) return
  openNote(notes[0]?.id ?? null)
  status.textContent = 'Đã xóa ghi chú.'
  byId('new-note').focus()
})

window.addEventListener('beforeunload', event => {
  if (draftChanged()) event.preventDefault()
})

openNote(selectedId)
