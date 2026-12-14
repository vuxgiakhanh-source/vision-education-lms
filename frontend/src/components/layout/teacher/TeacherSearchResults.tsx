import Link from 'next/link'
import { useTeacherSearch } from '../../../features/teacher/search/useTeacherSearch'

export function TeacherSearchResults({ query, close }: { query: string; close: () => void }) {
    const { results, loading, failed } = useTeacherSearch(query)
    return (
        <ul
            aria-label="Kết quả tìm kiếm"
            className="absolute left-0 top-[calc(100%+0.5rem)] z-20 max-h-[60dvh] w-full min-w-[min(17rem,78vw)] overflow-auto rounded-2xl border border-[#e6edf7] bg-white p-2 text-sm shadow-lg"
        >
            {loading && (
                <li role="status" className="px-3 py-2">
                    Đang tìm lớp…
                </li>
            )}
            {failed && (
                <li role="status" className="px-3 py-2">
                    Chưa tải được lớp từ hệ thống.
                </li>
            )}
            {results.map((result) => (
                <li key={'key' in result ? String(result.key) : result.href}>
                    <Link
                        href={result.href}
                        prefetch={false}
                        onNavigate={(event) => {
                            close()
                            const target = new URL(result.href, window.location.href)
                            if (target.hash && target.pathname === window.location.pathname) {
                                event.preventDefault()
                                window.location.hash = target.hash
                            }
                        }}
                        className="block rounded-xl px-3 py-2 break-words hover:bg-[#eaf2fd] focus:bg-[#eaf2fd]"
                    >
                        <strong>{result.label}</strong>
                        <small className="block text-[#536b8d]">{result.detail}</small>
                    </Link>
                </li>
            ))}
            {!results.length && !loading && !failed && (
                <li className="px-3 py-2 text-[#536b8d]">Không tìm thấy mục phù hợp.</li>
            )}
        </ul>
    )
}
