// Nền xanh đậm cùng ảnh quyển sổ, trải liền từ đầu trang (cao 80 px) xuống hàng tab: hàng tab đặt lùi ảnh đúng 80 px.
const phoneBanner = [
  'max-sm:bg-[linear-gradient(90deg,#12294b_18%,#16335bd9_48%,#1b3d6d80_78%),url(./features/student/dashboard/assets/class-banner.webp)]!',
  'max-sm:bg-size-[100%_100%,max(126vw,410px)_auto]! max-sm:bg-no-repeat!',
].join(' ')

export const phoneHeaderBanner = phoneBanner + ' max-sm:h-[80px] max-sm:bg-position-[0_0,right_-6px]!'

/** Hàng tab trên điện thoại: nối liền phần đầu trang. Từ 640 px trở lên giữ kiểu riêng của từng màn. */
const studentPhoneTabClasses = [
  phoneBanner, 'max-sm:bg-position-[0_0,right_-86px]!',
  'max-sm:-mx-4! max-sm:-mt-4! max-sm:min-h-0! max-sm:justify-start! max-sm:gap-[clamp(14px,5.2vw,22px)]! max-sm:rounded-none! max-sm:border-0! max-sm:px-[18px]!',
  'max-sm:overflow-x-auto! max-sm:[scrollbar-width:none]!',
  'max-sm:[&_:is(a,button)]:min-h-[46px]! max-sm:[&_:is(a,button)]:flex-none! max-sm:[&_:is(a,button)]:justify-center! max-sm:[&_:is(a,button)]:flex-row! max-sm:[&_:is(a,button)]:px-0!',
  'max-sm:[&_:is(a,button)]:py-0! max-sm:[&_:is(a,button)]:rounded-none! max-sm:[&_:is(a,button)]:bg-none! max-sm:[&_:is(a,button)]:bg-transparent!',
  'max-sm:[&_:is(a,button)]:border-0! max-sm:[&_:is(a,button)]:border-b-3! max-sm:[&_:is(a,button)]:border-solid! max-sm:[&_:is(a,button)]:border-transparent!',
  'max-sm:[&_:is(a,button)]:text-[14.5px]! max-sm:[&_:is(a,button)]:font-semibold! max-sm:[&_:is(a,button)]:tracking-[-.01em]! max-sm:[&_:is(a,button)]:text-[#c6d7ee]!',
  'max-sm:[&_:is(a,button)]:after:hidden! max-sm:[&_:is(a,button)_svg]:hidden!',
  'max-sm:[&_:is([aria-selected=true],[aria-current])]:border-white! max-sm:[&_:is([aria-selected=true],[aria-current])]:text-white!',
  'max-sm:[&_:is(a,button):focus-visible]:outline-white! max-sm:[&_:is(a,button):focus-visible]:-outline-offset-4!',
].join(' ')

export default studentPhoneTabClasses
