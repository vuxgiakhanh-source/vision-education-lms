import { ArrowDown, ArrowUp, Download, Ellipsis, Eye } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { MaterialFileBadge } from './MaterialFileBadge'
import { fileSize, kinds, updatedDate, updatedTime } from './materialFormatting'

type MaterialRow = { id: string; name: string; kind: string; size?: number; updatedAt: Date; description: string }

export function MaterialFilesTable<File extends MaterialRow>({
    headingId, files, checked, newestFirst, onChecked, onSort, onPreview, onDownload, onEdit, describe, downloading,
}: {
    headingId: string
    files: File[]
    checked: string[]
    newestFirst: boolean
    onChecked: (ids: string[]) => void
    onSort: () => void
    onPreview: (file: File) => void
    onDownload: (file: File) => void
    onEdit?: (file: File) => void
    describe?: (file: File) => string
    downloading?: string
}) {
    const selectAll = useRef<HTMLInputElement>(null)
    const allChecked = files.length > 0 && files.every(file => checked.includes(file.id))

    useEffect(() => {
        if (selectAll.current) selectAll.current.indeterminate = files.some(file => checked.includes(file.id)) && !allChecked
    }, [allChecked, checked, files])

    return <div className="files-table-wrap" role="region" aria-labelledby={headingId} tabIndex={0}>
        <table aria-labelledby={headingId}>
            <thead><tr>
                <th scope="col"><input type="checkbox" ref={selectAll} aria-label="Chọn tất cả tài liệu đang hiển thị" checked={allChecked} disabled={!files.length} onChange={event => onChecked(event.target.checked ? files.map(file => file.id) : [])} /></th>
                <th scope="col">Tên tài liệu</th><th scope="col">Loại</th><th scope="col">Dung lượng</th>
                <th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'} className="files-sort-header"><button type="button" onClick={onSort}>Cập nhật {newestFirst ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}</button></th>
                <th scope="col" aria-label="Thao tác" />
            </tr></thead>
            <tbody>{files.map(file => <tr key={file.id} data-selected={checked.includes(file.id) ? '' : undefined}>
                <td><input type="checkbox" aria-label={`Chọn ${file.name}`} checked={checked.includes(file.id)} onChange={event => onChecked(event.target.checked ? [...checked, file.id] : checked.filter(id => id !== file.id))} /></td>
                <th scope="row"><div className="files-document"><MaterialFileBadge name={file.name} /><div><button type="button" data-file-action="preview" onClick={() => onPreview(file)}>{file.name}</button><p>{describe?.(file) ?? file.description}</p></div></div></th>
                <td className="files-kind-cell"><span className="files-kind" data-kind={file.kind}>{kinds[file.kind]}</span></td>
                <td className="files-number files-size-cell">{file.size === undefined ? '—' : fileSize(file.size)}</td>
                <td className="files-number files-date-cell">{updatedDate.format(file.updatedAt)} · {updatedTime.format(file.updatedAt)}</td>
                <td className="files-actions-cell"><div className="files-actions">
                    <button type="button" className="files-icon-button" aria-label={`Xem ${file.name}`} onClick={() => onPreview(file)}><Eye aria-hidden="true" /></button>
                    <button type="button" className="files-icon-button" aria-label={`Tải ${file.name}`} disabled={downloading !== undefined} aria-busy={downloading === file.id} onClick={() => onDownload(file)}><Download aria-hidden="true" /></button>
                    {onEdit && <button type="button" className="files-icon-button" aria-label={`Sửa tài liệu ${file.name}`} onClick={() => onEdit(file)}><Ellipsis aria-hidden="true" /></button>}
                </div></td>
            </tr>)}</tbody>
        </table>
    </div>
}
