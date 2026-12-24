// Nút và khung đầu/chân hộp thoại dùng chung cho mọi vai trò.
// Dấu ! giữ nguyên hình dáng khi nút nằm trong khối có lớp dạng [&_button].
const base = 'inline-flex! min-h-[42px]! cursor-pointer! items-center! justify-center! gap-2! rounded-[10px]! border! border-solid! ' +
    'px-4! py-2! text-[13px]! leading-[1.3]! font-[750]! disabled:cursor-default! disabled:opacity-55!'
export const primaryButton = base + ' border-[#235e9f]! bg-[#235e9f]! bg-none! text-white! enabled:hover:border-[#174c85]! enabled:hover:bg-[#174c85]!'
export const secondaryButton = base + ' border-[#d7e4f4]! bg-[#f8fbff]! bg-none! text-[#205684]! enabled:hover:border-[#b9cfe8]! enabled:hover:bg-[#e9f1fc]!'
export const dangerButton = base + ' border-[#b42318]! bg-[#b42318]! bg-none! text-white! enabled:hover:bg-[#912018]!'

export const dialogFooter = 'flex! flex-wrap! items-center! justify-end! gap-2.5!'
export const dialogHead = 'flex! flex-nowrap! items-center! justify-start! gap-3! border-0! text-left!'
export const dialogIcon = 'grid! size-11! flex-none! place-items-center! rounded-[12px]! bg-[#e4eefb]! p-0! text-[#235e9f]! [&_svg]:size-[22px]!'
export const dialogTitle = 'm-0! text-[19px]! leading-[1.3]! font-extrabold! tracking-[-.02em]! text-[#0c2044]! wrap-anywhere focus:outline-none!'
export const dialogClose = 'ms-0! grid! size-9! min-h-0! min-w-0! flex-none! cursor-pointer! place-items-center! self-start! rounded-[10px]! border-0! ' +
    'bg-transparent! bg-none! p-0! text-[#224b86]! shadow-none! enabled:hover:bg-[#e6effb]! disabled:opacity-45! [&_svg]:size-5!'
