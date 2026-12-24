// Một kiểu mũi tên cho mọi danh sách chọn, đặt ở thẻ body để cả hộp thoại cũng nhận. Ô chọn không cần tự vẽ thêm mũi tên.
const selectArrowClasses = [
    '[:where(&)_select:not([multiple],[size])]:appearance-none!',
    '[:where(&)_select:not([multiple],[size])]:bg-[url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjM2Q1NjdkIiBzdHJva2Utd2lkdGg9IjIuNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJtNiA5IDYgNiA2LTYiLz48L3N2Zz4=)]!',
    '[:where(&)_select:not([multiple],[size])]:bg-no-repeat!',
    '[:where(&)_select:not([multiple],[size])]:bg-size-[.95rem]!',
    '[:where(&)_select:not([multiple],[size])]:bg-position-[right_.55rem_center]!',
    '[:where(&)_select:not([multiple],[size])]:pr-[1.85rem]!',
].join(' ')

export default selectArrowClasses

// Mũi tên của phần mở rộng (thẻ summary), thay tam giác mặc định của trình duyệt.
export const summaryArrow = [
    'flex w-fit cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden',
    "before:size-[.4rem] before:flex-none before:-rotate-45 before:border-r-2 before:border-b-2 before:border-current before:content-['']",
    'before:transition-transform [[open]>&]:before:rotate-45',
].join(' ')
