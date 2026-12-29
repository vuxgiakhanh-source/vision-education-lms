import { libraryScroll } from './materialWorkspace'
import { ArrowDown, ArrowUp, Download, Ellipsis, Eye } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { MaterialFileBadge } from './MaterialFileBadge'
import { fileSize, kinds, updatedDate, updatedTime } from './materialFormatting'

const narrowHidden = '[@container_class-workspace_(max-width:39rem)]:hidden'
const numberCell = 'whitespace-nowrap text-[.79rem] text-[#40597f] [@container_class-workspace_(max-width:39rem)]:text-[.73rem]'
const actionButton = 'grid! min-h-8 w-8 cursor-pointer place-items-center rounded-[.45rem] border-0 bg-transparent p-0 text-[#3b5984] hover:bg-[#eaf2fd] hover:text-[#0856bd]!'
const kindColors: Record<string, string> = {
    lesson: 'bg-[#dceafb] text-[#1a5095]',
    exercise: 'bg-[#eee7fc] text-[#5d398e]',
    review: 'bg-[#def3e8] text-[#146647]',
    summary: 'bg-[#fcf0dc] text-[#8b4b00]',
}

type MaterialRow = { id: string; name: string; kind: string; size?: number; updatedAt: Date; description: string }

export function MaterialFilesTable<File extends MaterialRow>({
    library, headingId, files, checked, newestFirst, onChecked, onSort, onPreview, onDownload, onEdit, describe, downloading,
}: {
    library?: boolean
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

    // Màn rộng: danh sách lăn trong khung và giữ hàng tiêu đề, khung cao gần hết màn hình.
    const scroll = (library ? libraryScroll : '') + ' [@container_class-workspace_(min-width:39.01rem)]:max-h-[max(20rem,calc(100dvh_-_12.5rem))] [@container_class-workspace_(min-width:39.01rem)]:[&_thead]:sticky [@container_class-workspace_(min-width:39.01rem)]:[&_thead]:top-0 [@container_class-workspace_(min-width:39.01rem)]:[&_thead]:z-1'
    return <div className={'relative max-w-full overflow-auto rounded-[.7rem] ' + scroll} role="region" aria-labelledby={headingId} tabIndex={0}>
        <table aria-labelledby={headingId} className="w-full border-spacing-0 text-start text-[.84rem] [@container_class-workspace_(max-width:39rem)]:block
            [&_input]:m-0 [&_input]:size-4 [&_input]:cursor-pointer [&_input]:accent-[#0856bd]">
            <thead className="[@container_class-workspace_(max-width:39rem)]:block [&_th]:bg-[#eaf2fd] [&_th]:px-[.45rem] [&_th]:py-[.62rem] [&_th]:text-start [&_th]:font-extrabold [&_th]:text-[#142d52]">
                <tr className="[@container_class-workspace_(max-width:39rem)]:flex items-center justify-between gap-[.3rem] [@container_class-workspace_(max-width:39rem)]:bg-[#eaf2fd]">
                    <th scope="col"><input type="checkbox" ref={selectAll} aria-label="Chọn tất cả tài liệu đang hiển thị" checked={allChecked} disabled={!files.length} onChange={event => onChecked(event.target.checked ? files.map(file => file.id) : [])} /></th>
                    <th scope="col" className={narrowHidden}>Tên tài liệu</th>
                    <th scope="col" className={narrowHidden}>Loại</th>
                    <th scope="col" className={narrowHidden}>Dung lượng</th>
                    <th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'} className="aria-[sort=ascending]:[&_svg]:transform-[rotate(180deg)]">
                        <button className="inline-flex! min-h-6 cursor-pointer items-center gap-[.35rem]! border-0 bg-transparent p-0 [font:inherit] text-inherit!" type="button" onClick={onSort}>Cập nhật {newestFirst ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}</button>
                    </th>
                    <th scope="col" className={narrowHidden} aria-label="Thao tác" />
                </tr>
            </thead>
            <tbody className="[@container_class-workspace_(max-width:39rem)]:block
                [&_tr>*]:border-b [&_tr>*]:border-[var(--teacher-card-border)] [&_tr>*]:px-[.45rem] [&_tr>*]:py-[.62rem] [&_tr>*]:text-start
                [@container_class-workspace_(max-width:39rem)]:[&_tr>*]:min-w-0 [@container_class-workspace_(max-width:39rem)]:[&_tr>*]:border-0 [@container_class-workspace_(max-width:39rem)]:[&_tr>*]:p-0">
                {files.map(file => <tr key={file.id} className="data-selected:bg-[#eaf2fdb5] [@container_class-workspace_(max-width:39rem)]:grid
                    grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-[.45rem] gap-y-[.35rem] border-[var(--teacher-card-border)]
                    [@container_class-workspace_(max-width:39rem)]:border-b [@container_class-workspace_(max-width:39rem)]:px-[.2rem] [@container_class-workspace_(max-width:39rem)]:py-[.55rem]" data-selected={checked.includes(file.id) ? '' : undefined}>
                    <td><input type="checkbox" aria-label={`Chọn ${file.name}`} checked={checked.includes(file.id)} onChange={event => onChecked(event.target.checked ? [...checked, file.id] : checked.filter(id => id !== file.id))} /></td>
                    <th scope="row" className="col-[2/-1]">
                        <div className="flex items-center gap-[.55rem]">
                            <MaterialFileBadge name={file.name} />
                            <div className="min-w-0">
                                <button type="button" data-file-action="preview" onClick={() => onPreview(file)}
                                    className="cursor-pointer border-0 bg-transparent p-0 text-start font-extrabold wrap-anywhere text-[#091a38] hover:text-[#0856bd]! hover:underline">
                                    {file.name}
                                </button>
                                <p className="mt-[.22rem] text-[.77rem] font-normal wrap-anywhere text-[#536b8d]">{describe?.(file) ?? file.description}</p>
                            </div>
                        </div>
                    </th>
                    <td className="col-start-2"><span className={`inline-block rounded-[3rem] px-[.48rem] py-[.22rem] text-[.75rem] font-[750] whitespace-nowrap ${kindColors[file.kind] ?? 'bg-[#e9eef7] text-[#314a70]'}`} data-kind={file.kind}>{kinds[file.kind]}</span></td>
                    <td className={numberCell + ' col-start-3'}>{file.size === undefined ? '—' : fileSize(file.size)}</td>
                    <td className={numberCell + ' col-start-2 row-start-3 [@container_class-workspace_(max-width:39rem)]:whitespace-normal'}>{updatedDate.format(file.updatedAt)} · {updatedTime.format(file.updatedAt)}</td>
                    <td className="col-start-3 row-start-3"><div className="flex items-center gap-[.1rem]">
                        <button type="button" className={actionButton} aria-label={`Xem ${file.name}`} onClick={() => onPreview(file)}><Eye aria-hidden="true" /></button>
                        <button type="button" className={actionButton} aria-label={`Tải ${file.name}`} disabled={downloading !== undefined} aria-busy={downloading === file.id} onClick={() => onDownload(file)}><Download aria-hidden="true" /></button>
                        {onEdit && <button type="button" className={actionButton} aria-label={`Sửa tài liệu ${file.name}`} onClick={() => onEdit(file)}><Ellipsis aria-hidden="true" /></button>}
                    </div></td>
                </tr>)}
            </tbody>
        </table>
    </div>
}
