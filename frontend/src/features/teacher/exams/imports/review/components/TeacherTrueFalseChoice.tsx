/** Hai nút Đúng/Sai cho một ý: bấm một lần là chọn, bấm lại nút đang chọn để bỏ trống. */
export function TeacherTrueFalseChoice({ label, value, onChange }: {
    label: string
    value: string
    onChange: (value: string) => void
}) {
    return <span role="group" aria-label={`Đáp án ý ${label}`} className="flex gap-1.5">
        {(['Đúng', 'Sai'] as const).map(option => <button key={option} type="button" aria-pressed={value === option}
            onClick={() => onChange(value === option ? '' : option)}
            className="min-h-[2.4rem] min-w-[3.6rem] cursor-pointer rounded-[.6rem] border border-[#bfd0e6] bg-white px-2.5 font-semibold text-[#3d5474] hover:border-[#7d9cc6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a57d0]">
            {option}
        </button>)}
    </span>
}
