// Lớp Tailwind dùng chung cho phòng thi, phòng luyện, xem bài làm và kết quả luyện tập.
// Khung phòng đặt container `exam-room`; các biến thể `@max-[..]/exam-room:` đổi bố cục theo bề rộng phòng.

const join = (...parts: string[]) => parts.join(' ')

// Biến màu của phòng, quy tắc focus và nút bị khóa cho mọi nút bên trong.
const roomBase = join(
    '[--ink:#091a38] [--muted:#536b8d] [--blue:#075dff] [--line:var(--dashboard-card-line)] [--pill:var(--dashboard-soft-blue)] [--surface:var(--dashboard-card-fill)]',
    'flex flex-col min-w-0 @container/exam-room text-(--ink)',
    '[&_:is(button,input):focus-visible]:outline-2 [&_:is(button,input):focus-visible]:outline-[#0746cd] [&_:is(button,input):focus-visible]:outline-offset-3',
    '[&_button:disabled]:opacity-[.48] [&_button:disabled]:cursor-default',
    // Thoát toàn màn hình: chỉ còn thông báo bật lại.
    '[&[data-fullscreen-paused]>:not([aria-labelledby=student-exam-fullscreen])]:hidden',
)
export const room = join(roomBase, 'min-h-dvh bg-[linear-gradient(165deg,#fbfdff,#eff5ff_62%,#f7fbff)]')
export const releasedReviewRoom = join(roomBase, 'w-full min-h-0 bg-transparent')

export const fullscreenNotice = join(
    'w-[min(28rem,calc(100%_-_2rem))] m-auto p-[clamp(1rem,4vw,2rem)] border border-(--line) rounded-[1rem] [background:var(--surface)] text-center',
    '[&>svg]:mt-0 [&>svg]:mx-auto [&>svg]:mb-[.65rem] [&>svg]:text-(--blue) [&_h1]:text-[1.3rem] [&_h1]:font-extrabold',
    '[&_p]:mt-[.65rem] [&_p]:mb-[1rem] [&_p]:text-(--muted)',
)

const rowGap = 'flex items-center gap-[clamp(.65rem,1.2vw,1.25rem)]'

export const topbar = join(
    rowGap, 'relative justify-between min-h-[clamp(4.75rem,5.4vw,5.5rem)] pt-[max(.65rem,env(safe-area-inset-top,0px))] px-[clamp(.9rem,2vw,2.25rem)] pb-[.65rem]',
    'bg-[#f9fbff] has-[progress]:mb-[.34rem] wide:px-(--lms-wide-gutter) @max-[62rem]/exam-room:flex-wrap',
)
export const brand = join(
    'flex items-center gap-[.55rem] flex-none pe-[clamp(.65rem,1.4vw,1.55rem)] border-e border-e-[#d8e5fa] font-[850] leading-[1.05]',
    '@max-[42rem]/exam-room:gap-[.35rem] @max-[42rem]/exam-room:pe-[.55rem] @max-[42rem]/exam-room:text-[.8rem]',
)
export const brandLogo = 'w-[3.15rem] h-auto [filter:hue-rotate(-27deg)_saturate(.92)_brightness(.96)] @max-[42rem]/exam-room:w-[2.2rem]'
export const identity = join(rowGap, 'flex-[1_1_auto] min-w-0 flex-wrap')
export const identityTitle = 'm-0 text-[clamp(1.13rem,1.7vw,1.65rem)] font-[850] tracking-[-.045em] text-balance'
export const badges = 'flex items-center flex-wrap gap-[.35rem]'
export const badge = 'inline-flex items-center gap-[.35rem] whitespace-nowrap rounded-[999px] py-[.48rem] px-[.75rem] bg-(--pill) text-[.9rem] font-bold'
export const badgeIcon = 'size-[1rem]'

/** Nhóm nút trên thanh đầu; `withJump`: có nút Trả lời (đề PDF) cần dồn lại khi phòng rất hẹp. */
export function topActions(withJump: boolean) {
    return withJump
        ? join(rowGap, '@max-[62rem]/exam-room:basis-full @max-[62rem]/exam-room:ms-auto @max-[62rem]/exam-room:justify-end @max-[42rem]/exam-room:gap-[.5rem] @max-[42rem]/exam-room:flex-wrap @max-[22rem]/exam-room:gap-[.25rem]')
        : join(rowGap, '@max-[62rem]/exam-room:basis-full @max-[62rem]/exam-room:ms-auto @max-[62rem]/exam-room:justify-end @max-[42rem]/exam-room:gap-[.5rem] @max-[42rem]/exam-room:flex-wrap')
}

export function saveStatus(confirmed: boolean, withJump: boolean) {
    return join(
        'inline-flex items-center gap-[.35rem] whitespace-nowrap text-[.85rem] empty:hidden',
        confirmed ? 'text-[#08765a]' : 'text-(--muted)',
        '@max-[42rem]/exam-room:flex-1 @max-[42rem]/exam-room:whitespace-normal',
        withJump ? '@max-[42rem]/exam-room:basis-full' : '',
    )
}
export const saveStatusIcon = 'size-[1rem]'

export function timer(urgent: boolean) {
    return join(
        'inline-flex items-center gap-[.35rem] whitespace-nowrap text-[clamp(1.4rem,2.2vw,2.1rem)] font-[850] tabular-nums tracking-[-.035em]',
        urgent ? 'text-[#b3233b]' : '',
    )
}
export const timerIcon = 'size-[1.5rem] text-(--blue)'

export function topProgress(urgent: boolean) {
    return join(
        urgent ? '[--timer-fill:#b3233b]' : '[--timer-fill:var(--blue)]',
        'appearance-none absolute inset-[100%_0_auto] w-full h-[.34rem] border-0 bg-[#cddcff]',
        '[&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-(--timer-fill) [&::-webkit-progress-value]:rounded-[0_999px_999px_0]',
        '[&::-moz-progress-bar]:bg-(--timer-fill) [&::-moz-progress-bar]:rounded-[0_999px_999px_0]',
    )
}

export const workspace = join(
    'grid flex-1 grid-cols-[minmax(0,2.35fr)_minmax(18.5rem,1fr)] gap-[clamp(.75rem,1.35vw,1.4rem)] p-[clamp(.75rem,1.35vw,1.4rem)]',
    'wide:px-(--lms-wide-gutter) wide:grid-cols-[minmax(0,1fr)_clamp(24rem,27vw,34rem)] @max-[42rem]/exam-room:grid-cols-[minmax(0,1fr)]',
)

const panel = 'min-w-0 border border-[#e8effd] rounded-[clamp(.85rem,1.4vw,1.5rem)] [background:var(--surface)] [box-shadow:var(--dashboard-card-shadow)]'
export const questionPanel = join(panel, 'min-h-[min(32rem,55dvh)] @max-[42rem]/exam-room:min-h-0')
export const questionHeader = 'flex items-center justify-between gap-[1rem] py-[.75rem] px-[clamp(1rem,3vw,2.6rem)] border-b border-b-(--line)'
const panelHeading = 'm-0 text-[clamp(1.06rem,1.75vw,1.48rem)] font-extrabold tracking-[-.035em]'
export const questionHeading = join(panelHeading, '[&_strong]:text-[#0756dd] [&_strong]:me-[.15em]')
export const questionBody = 'p-[clamp(1rem,2.4vw,2.5rem)] @container/exam-question'
export const stem = 'm-0 mb-[1.35rem] text-[clamp(1.08rem,1.8vw,1.6rem)] leading-[1.52] font-[650] wrap-anywhere text-pretty'
export const releasedStem = 'm-0 mb-[.65rem] text-[1rem] leading-[1.45] font-[650] wrap-anywhere text-pretty'
// Giữ vị trí phiếu trả lời khi PDF vừa hiện hoặc chuyển trang trên màn hình cảm ứng.
export const pdf = 'h-[min(41rem,65dvh)] overflow-auto border-b border-b-(--line)'

export const questionList = join(panel, 'p-[clamp(.9rem,1.8vw,1.8rem)]')
export const questionListHeading = join(panelHeading, 'flex items-center gap-[.65rem]')
export const questionListIcon = 'text-(--blue) flex-none'
export const legend = 'flex flex-wrap gap-y-[.45rem] gap-x-[.75rem] my-[1.1rem] mx-0 text-[.83rem] font-[650]'
const legendItem = 'inline-flex items-center gap-[.3rem]'
const legendSwatch = "before:content-[''] before:w-[.72rem] before:h-[.72rem] before:flex-none before:rounded-[.22rem]"
export const legendDone = join(legendItem, legendSwatch, 'before:bg-[#aecffc]')
export const legendTodo = join(legendItem, legendSwatch, 'before:bg-(--pill)')
export const legendMarked = legendItem
export const legendIcon = 'size-[.9rem] text-[#9b6700]'

export const grid = 'grid grid-cols-[repeat(5,minmax(0,1fr))] gap-[clamp(.35rem,.7vw,.75rem)]'
// Lưới câu trong cột Danh sách câu hỏi của bài đã công bố: thành dải cuộn ngang khi phòng hẹp.
export const releasedGrid = join(
    'grid grid-cols-[repeat(5,minmax(0,1fr))] gap-[.28rem]',
    '@max-[46rem]/exam-room:flex @max-[46rem]/exam-room:overflow-x-auto @max-[46rem]/exam-room:overscroll-x-contain @max-[46rem]/exam-room:p-[.22rem] @max-[46rem]/exam-room:[scrollbar-width:thin]',
)
const gridButtonBase = 'relative border cursor-pointer font-extrabold'
const gridButtonSize = 'min-h-[clamp(2.75rem,3.15vw,3.3rem)] rounded-[.7rem]'
const releasedGridButtonSize = 'min-h-[2rem] rounded-[.46rem] text-[.8rem] @max-[46rem]/exam-room:flex-[0_0_2.25rem] @max-[46rem]/exam-room:min-h-[2.25rem]'

/** Ô số câu: đang xem tô xanh, đã làm tô nhạt, ô có dấu đánh dấu (chưa xem) viền xanh. */
export function gridButton({ current, answered = false, marked = false, released = false }: {
    current: boolean; answered?: boolean; marked?: boolean; released?: boolean
}) {
    return join(
        gridButtonBase, released ? releasedGridButtonSize : gridButtonSize,
        current ? 'bg-(--blue) text-white' : answered ? 'bg-(--dashboard-blue-fill) text-(--ink)' : 'bg-[#ebf1fc] text-(--ink)',
        marked && !current ? 'border-[#86aefd]' : 'border-transparent',
    )
}
export const gridMarkIcon = 'absolute inset-[0_.38rem_auto_auto] w-[.95rem] h-[1.12rem] fill-[#ffd254] text-[#b78508]'

export const progress = 'mt-[1.45rem] pt-[1rem] border-t border-t-(--line)'
export const progressRow = 'flex justify-between gap-[.5rem] text-[.93rem]'
export const progressBar = join(
    'appearance-none block w-full h-[.85rem] mt-[.65rem] overflow-hidden border-0 rounded-[999px] bg-[#e3ecfd]',
    '[&::-webkit-progress-bar]:bg-[#e3ecfd] [&::-webkit-progress-value]:rounded-[999px] [&::-webkit-progress-value]:bg-(--blue)',
    '[&::-moz-progress-bar]:rounded-[999px] [&::-moz-progress-bar]:bg-(--blue)',
)

export const footer = join(
    rowGap, 'justify-between flex-wrap pt-[.55rem] px-[clamp(.8rem,2vw,2.1rem)] pb-[max(.55rem,env(safe-area-inset-bottom,0px))]',
    'bg-[#f9fbff] border-t border-t-(--line) wide:px-(--lms-wide-gutter) @max-[42rem]/exam-room:gap-[.35rem]',
)
export const footerActions = join(rowGap, '@max-[42rem]/exam-room:gap-[.35rem] @max-[42rem]/exam-room:flex-wrap')

const button = 'inline-flex items-center justify-center gap-[.5rem] min-h-[2.75rem] min-w-[2.75rem] border cursor-pointer font-[750]'
export const primary = join(button, 'px-[.85rem] rounded-[.85rem] border-transparent [background:var(--dashboard-action-fill)] text-white')
export const secondary = join(button, 'px-[.85rem] rounded-[.85rem] border-[#cadcff] bg-white text-[#074bcc]')
// Nút ở chân phòng: bo tròn, đệm ngang rộng hơn.
export const footerPrimary = join(button, 'rounded-[999px] px-[clamp(.8rem,2vw,2rem)] border-transparent [background:var(--dashboard-action-fill)] text-white')
export const footerSecondary = join(button, 'rounded-[999px] px-[clamp(.8rem,2vw,2rem)] border-[#cadcff] bg-white text-[#074bcc]')
export const textButton = join(button, 'px-[.85rem] rounded-[.85rem] border-transparent text-(--ink)')
export const iconButton = join(button, 'p-0 rounded-[.85rem] border-transparent text-(--ink)')
export const viewOption = join(secondary, 'aria-pressed:bg-[#e2ecff] aria-pressed:border-[#6f9ef5]')
export const viewOptions = 'flex flex-wrap gap-[.5rem] py-[.55rem] px-[1rem]'
export const viewNotice = 'basis-full m-0 text-[#8a4b00] text-[.85rem]'
export const markIcon = (marked: boolean) => marked ? 'fill-[#ffd254] text-[#825600]' : ''

const notice = 'mt-[.75rem] mx-[1rem] mb-0 py-[.7rem] px-[.95rem] rounded-[.65rem] border border-[#facbba] bg-[#fff6ed] text-[#8f3722] font-[650]'
export const error = notice
export const deviceNotice = join(notice, 'flex items-center justify-between gap-[.6rem] flex-wrap')

export const receipt = join(
    panel, 'my-[clamp(1rem,5vw,4rem)] mx-auto p-[2rem] text-center',
    '[&>svg]:mx-auto [&>svg]:text-[#078168] [&_h2]:font-[850] [&_button]:mt-[.8rem]',
)
export const lobbyRules = 'max-w-[34rem] my-[1rem] mx-auto ps-[1.2rem] list-disc text-start text-(--muted) leading-[1.55]'

// Nút trả lời nhanh khi đề PDF chiếm hết màn hình hẹp (chỉ hiện khi phòng hẹp hơn 42rem).
const answerJumpButton = join(
    'items-center justify-center gap-[.25rem] min-h-[44px] px-[.75rem] border border-[#c3d9fa] rounded-[.75rem] bg-[#e7f0ff]',
    'text-[#104d9b] text-[.875rem] font-bold whitespace-nowrap',
)
export const answerJump = join('hidden @max-[42rem]/exam-room:inline-flex', answerJumpButton, 'me-auto @max-[22rem]/exam-room:px-[.45rem]')
export const answerJumpPrimary = join(primary, '@max-[22rem]/exam-room:px-[.6rem]')
export const answerNav = 'hidden @max-[42rem]/exam-room:flex items-center justify-between gap-[.5rem] mb-[.75rem]'
export const answerNavHeading = 'font-bold wrap-anywhere scroll-mt-[min(10dvh,5rem)]'
export const answerNavButton = join('inline-flex', answerJumpButton, 'flex-none')

export const confirm = join(
    'm-auto w-[min(30rem,calc(100%_-_1.6rem))] p-[1.35rem] border border-(--line) rounded-[1rem] bg-white text-(--ink) backdrop:bg-[#10234c69]',
    '[&_h2]:text-[1.25rem] [&_h2]:font-[850] [&_p]:mt-[.65rem] [&_p]:mx-0 [&_p]:mb-[1rem] [&_p]:text-(--muted)',
    '[&>div]:flex [&>div]:flex-wrap [&>div]:justify-end [&>div]:gap-[.45rem]',
)

// Xem bài làm và kết quả luyện tập.
export const reviewBanner = 'mb-[.5rem] py-[.55rem] px-[.8rem] rounded-[1rem] [background:var(--page-banner-fill)] text-white'
export const reviewBannerPath = 'flex flex-wrap items-center gap-y-[.3rem] gap-x-[.6rem] min-w-0 text-[1.08rem] leading-[1.3] font-[750] tracking-[-.02em]'
export const reviewToolbar = 'flex flex-wrap items-center gap-y-[.4rem] gap-x-[.75rem] min-w-0 mb-[.75rem] px-[.1rem]'
export const reviewBannerIcon = 'grid flex-none place-items-center w-[2rem] aspect-square rounded-[.7rem] bg-[#ffffff1f]'
export const reviewBannerCurrent = 'flex items-center gap-[.6rem] [&_h1[tabindex="-1"]:focus]:outline-none'
export const reviewBannerSeparator = 'flex-none w-[.23rem] aspect-square rounded-[50%] bg-[#b6cce9]'
export const reviewPaperTitle = 'text-(--ink) text-[.95rem] font-[750] wrap-anywhere'
export const reviewBack = join(
    'inline-flex items-center gap-[.6rem] min-h-[2rem] rounded-[.4rem] cursor-pointer text-inherit',
    'hover:underline hover:underline-offset-[.18em] [&:focus-visible[class]]:outline-white',
)
export const reviewScore = join(
    'flex items-baseline gap-[.4rem] py-[.22rem] px-[.5rem] rounded-[.55rem] bg-[#e4edfc] text-[#254782] text-[.77rem] font-bold',
    '[&_strong]:text-[1.03rem] [&_strong]:tabular-nums',
)
export const releasedLayout = join(
    'grid grid-cols-[minmax(0,1fr)] min-w-0 gap-[.75rem]',
    "@min-[46rem]/exam-room:grid-cols-[minmax(0,1fr)_11.5rem] @min-[46rem]/exam-room:[grid-template-areas:'questions_navigation'] @min-[46rem]/exam-room:[&>div]:[grid-area:questions]",
)
export const releasedQuestion = join(
    '@container/exam-question p-[.8rem] border border-(--line) rounded-[.85rem] [background:var(--dashboard-card-fill)] [box-shadow:var(--dashboard-card-shadow)]',
    '@max-[46rem]/exam-room:scroll-mt-[4rem]',
)
export const releasedQuestionNumber = 'inline-flex mb-[.45rem] py-[.15rem] px-[.45rem] rounded-[.4rem] bg-(--pill) text-[#254782] text-[.78rem] font-extrabold'
export const releasedNav = join(
    'self-start p-[.65rem] border border-(--line) rounded-[.8rem] [background:var(--dashboard-card-fill)] [box-shadow:var(--dashboard-card-shadow)]',
    '@min-[46rem]/exam-room:[grid-area:navigation] @min-[46rem]/exam-room:sticky @min-[46rem]/exam-room:top-[4.75rem] @min-[46rem]/exam-room:max-h-[calc(100dvh_-_5.75rem)] @min-[46rem]/exam-room:overflow-y-auto',
    '@max-[46rem]/exam-room:sticky @max-[46rem]/exam-room:top-[.35rem] @max-[46rem]/exam-room:z-2 @max-[46rem]/exam-room:py-[.3rem] @max-[46rem]/exam-room:px-[.45rem] @max-[46rem]/exam-room:[box-shadow:0_2px_8px_#142f5620]',
)
export const releasedNavHeading = join(
    'mb-[.45rem] text-[.84rem] font-extrabold',
    '@max-[46rem]/exam-room:absolute @max-[46rem]/exam-room:w-px @max-[46rem]/exam-room:h-px @max-[46rem]/exam-room:m-[-1px] @max-[46rem]/exam-room:overflow-hidden',
    '@max-[46rem]/exam-room:[clip-path:inset(50%)] @max-[46rem]/exam-room:whitespace-nowrap',
)
