// Khoảng cách trang theo bản mẫu giáo viên. Giữ tên lớp teacher-reference-main làm mốc cho CSS riêng của từng trang
// (`.page:global(.teacher-reference-main)`, `.teacher-reference-main[data-exam-review]`) và cho biến --u các trang đó dùng.
export const teacherReferenceMain = [
    'teacher-reference-main [--u:clamp(0.88px,calc(100vw/1672),1px)] min-w-0 w-full max-w-[1660px] mx-auto',
    'pt-[max(0px,calc(75*var(--u)_-_62px))] pr-[calc(20*var(--u))] pb-[calc(24*var(--u))] pl-[calc(27*var(--u))]',
    'max-[780.98px]:px-[calc(14*var(--u))] max-[480.98px]:pt-[max(0px,calc(75*var(--u)_-_54px))]',
    'wide:max-w-none wide:px-(--lms-wide-gutter)',
].join(' ')
