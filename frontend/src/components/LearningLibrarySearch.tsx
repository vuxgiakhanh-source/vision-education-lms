import { Search } from 'lucide-react'

// Ô tìm kiếm của thư viện: viền xanh khi đang gõ.
const searchClass = [
  'flex items-center gap-[.55rem] min-w-0 min-h-[2.5rem] py-[.48rem] px-[.85rem] border border-[#ccdaf4] rounded-[.62rem] bg-white text-[#415981]',
  'focus-within:border-[#2467df] focus-within:outline-1 focus-within:outline-[#2467df] [&_svg]:flex-none',
].join(' ')

export function LearningLibrarySearch({ label, placeholder, value, onChange, className }: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <label className={[searchClass, className].filter(Boolean).join(' ')}>
      <Search size={18} aria-hidden="true" />
      <input type="search" className="w-full min-w-0 outline-none" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}
