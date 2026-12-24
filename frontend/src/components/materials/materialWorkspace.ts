// Existing class panels share the same controls as the two material libraries.
const panelTheme = [
    '[--class-ink:#112949] [--class-muted:#526885] [--class-blue:#1b5eaa] [--class-line:#dde7f3] [--class-surface:#fbfcfe]',
    '[--class-pad:clamp(.85rem,1.65vw,1.35rem)] [--teacher-card-border:#e6edf7]',
    '[--teacher-card-fill:linear-gradient(150deg,#fbfcfe,#f8fafd)] [--teacher-card-shadow:0_12px_24px_#21457909,0_2px_5px_#21457904]',
    '[&_[hidden]]:hidden!',
    '[&_.class-card]:min-w-0 [&_.class-card]:p-[var(--class-pad)] [&_.class-card]:border [&_.class-card]:border-[var(--class-line)]',
    '[&_.class-card]:rounded-[1.1rem] [&_.class-card]:bg-[linear-gradient(150deg,#fff,var(--class-surface))] [&_.class-card]:shadow-[0_5px_15px_#25436908]',
    '[&_.class-empty]:px-[.1rem] [&_.class-empty]:py-[.65rem] [&_.class-empty]:text-[var(--class-muted)] [&_.class-empty]:text-[.86rem] [&_.class-empty]:leading-[1.45]',
    '[&_.class-row-icon]:grid [&_.class-row-icon]:place-items-center [&_.class-row-icon]:flex-none [&_.class-row-icon]:bg-[#e4edfb] [&_.class-row-icon]:text-[#205e9e]',
    '[&_.class-row-icon]:size-[2.4rem] [&_.class-row-icon]:rounded-[.6rem] [&_.class-row-icon]:text-[.95rem]',
    '[&_.class-meta]:mt-[.3rem] [&_.class-meta]:text-[var(--class-muted)] [&_.class-meta]:text-[.83rem] [&_.class-meta]:leading-[1.4]',
].join(' ')

const panelControls = [
    '[&_.class-button]:inline-flex [&_.class-button]:items-center [&_.class-button]:justify-center [&_.class-button]:gap-[.45rem] [&_.class-button]:min-h-[2.65rem]',
    '[&_.class-button]:px-[.8rem] [&_.class-button]:py-[.48rem] [&_.class-button]:border [&_.class-button]:border-[#d7e4f4] [&_.class-button]:rounded-[.64rem]',
    '[&_.class-button]:bg-[#f8fbff] [&_.class-button]:text-[#205684] [&_.class-button]:text-[.82rem] [&_.class-button]:font-[750]',
    '[&_.class-button]:leading-[1.3] [&_.class-button]:no-underline [&_.class-button]:cursor-pointer',
    '[&_.class-button:not(.class-primary):hover]:bg-[#e9f1fc] [&_.class-button:not(.class-primary):hover]:border-[#b9cfe8]',
    '[&_.class-button.class-primary]:bg-[#235e9f] [&_.class-button.class-primary]:border-[#235e9f] [&_.class-button.class-primary]:text-white',
    '[&_.class-button.class-primary:hover]:bg-[#174c85]',
    '[&_.class-text-button]:inline-flex [&_.class-text-button]:items-center [&_.class-text-button]:gap-[.35rem] [&_.class-text-button]:min-h-9',
    '[&_.class-text-button]:px-[.1rem] [&_.class-text-button]:py-[.35rem] [&_.class-text-button]:text-[var(--class-blue)]',
    '[&_.class-text-button]:bg-transparent [&_.class-text-button]:border-0 [&_.class-text-button]:text-[.81rem] [&_.class-text-button]:font-[750] [&_.class-text-button]:text-start',
    '[&_.class-search]:flex [&_.class-search]:items-center [&_.class-search]:gap-[.45rem] [&_.class-search]:w-[min(100%,16rem)]',
    '[&_.class-search]:px-[.7rem] [&_.class-search]:py-[.55rem] [&_.class-search]:border [&_.class-search]:border-[var(--class-line)]',
    '[&_.class-search]:rounded-[.65rem] [&_.class-search]:bg-[#f8fbff] [&_.class-search]:text-[#42678f]',
    '[&_.class-search_input]:min-w-0 [&_.class-search_input]:w-full [&_.class-search_input]:border-0 [&_.class-search_input]:bg-transparent',
    '[&_.class-search_input]:text-[var(--class-ink)] [&_.class-search_input]:[font:inherit]',
    '[&_.class-search:focus-within]:outline-2 [&_.class-search:focus-within]:outline-[#3377c0] [&_.class-search:focus-within]:outline-offset-1',
    '[&_.class-search_input:focus-visible]:outline-0',
].join(' ')

const panelDialogs = [
    '[&_.lesson-dialog]:w-[min(52.5rem,100%_-_24px)] [&_.lesson-dialog]:max-h-[calc(100dvh_-_26px)] [&_.lesson-dialog]:m-auto [&_.lesson-dialog]:overflow-auto',
    '[&_.lesson-dialog]:text-[#101832] [&_.lesson-dialog]:[font:400_.95rem/1.45_var(--teacher-reference-font,var(--font-plus-jakarta-sans)),"Segoe_UI",sans-serif]',
    '[&_.lesson-dialog]:border [&_.lesson-dialog]:border-[#e9eef8] [&_.lesson-dialog]:rounded-[1.4rem] [&_.lesson-dialog]:bg-[#f8fafd] [&_.lesson-dialog]:shadow-[0_24px_60px_#13244950]',
    '[&_.lesson-dialog:modal]:overscroll-contain [&_.lesson-dialog::backdrop]:bg-[#202f52a0] [&_.lesson-dialog::backdrop]:overflow-hidden [&_.lesson-dialog::backdrop]:overscroll-contain',
    '[&_.lesson-dialog_h2]:text-[1.48rem] [&_.lesson-dialog_h2]:font-extrabold [&_.lesson-dialog_h2]:tracking-[-.035em] [&_.lesson-dialog_h2]:leading-[1.2]',
    '[&_.lesson-dialog_.dialog-head]:grid [&_.dialog-head]:grid-cols-[auto_minmax(0,1fr)_auto] [&_.dialog-head]:items-start [&_.dialog-head]:gap-4 [&_.dialog-head]:p-[1rem_1.1rem_.8rem]',
    '[&_.dialog-avatar]:grid [&_.dialog-avatar]:place-items-center [&_.dialog-avatar]:w-[3.75rem] [&_.dialog-avatar]:aspect-square [&_.dialog-avatar]:rounded-[.85rem]',
    '[&_.dialog-avatar]:bg-[#e5edff] [&_.dialog-avatar]:text-[#1459c1] [&_.dialog-avatar_svg]:size-[1.65rem]',
    '[&_.dialog-body]:grid [&_.dialog-body]:gap-[.85rem] [&_.dialog-body]:p-[.75rem_1.1rem_1rem]',
    '[&_.dialog-footer]:flex [&_.dialog-footer]:justify-end [&_.dialog-footer]:items-center [&_.dialog-footer]:gap-[.55rem] [&_.dialog-footer]:px-[1.1rem]',
    '[&_.dialog-footer]:py-[.85rem] [&_.dialog-footer]:border-t [&_.dialog-footer]:border-[#e5ecf9]',
    '[&_.dialog-close]:grid [&_.dialog-close]:place-items-center [&_.dialog-close]:size-10 [&_.dialog-close]:rounded-[.62rem] [&_.dialog-close]:text-[#224b86]',
    '[&_.dialog-close:hover]:bg-[#e6effb]',
].join(' ')

const sharedPanels = [panelTheme, panelControls, panelDialogs].join(' ')

export const classPanels = [
    sharedPanels,
    '[&_:where(#class-panel-students,#class-panel-attendance,#class-panel-files)_svg]:flex-none',
    '[&_:where(#class-panel-students,#class-panel-attendance,#class-panel-files)_svg]:size-[1.25em]',
    '[&_:where(#class-panel-students,#class-panel-attendance,#class-panel-files)_svg]:stroke-[1.8]',
].join(' ')

export const workspaceContainer = [
    sharedPanels, '@container/class-workspace min-w-0',
    // TeacherMaterials still applies unlayered button and h2 rules across its page.
    '[&_.class-button:not([aria-controls=class-file-folders])]:inline-flex! [&_.class-button]:gap-[.45rem]!',
    '[&_.class-button:not(.class-primary):hover]:text-[#205684]! [&_.class-button.class-primary:hover]:text-white!',
    '[&_.class-text-button]:inline-flex! [&_.class-text-button]:gap-[.35rem]! [&_.class-text-button:hover]:text-[var(--class-blue)]!',
    '[&_.dialog-close]:grid! [&_.dialog-close:hover]:text-[#224b86]!',
    '[&_.lesson-dialog_h2]:text-[1.48rem]! [&_.lesson-dialog_h2]:font-extrabold! [&_.lesson-dialog_h2]:tracking-[-.035em]!',
].join(' ')

export const fileBrowser = [
    'material-file-browser [&_svg]:flex-none [&_svg]:size-[1.25em] [&_svg]:stroke-[1.8]',
    '[&_.lesson-dialog]:w-[min(32rem,100%_-_24px)]!',
    '[&_.class-search_input]:text-[#091a38]! [&_.class-search_input]:[font:400_.9rem/1.5_var(--teacher-reference-font)]! [&_.class-search_input]:tracking-[-.035em]',
    '[&_.class-search_input::placeholder]:text-[#526a8b] [&_.class-search_input::placeholder]:opacity-100',
    '[&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:m-0 [&_input[type=checkbox]]:accent-[#0856bd] [&_input[type=checkbox]]:cursor-pointer',
    '[&_:is(button,summary,input,select,textarea):not(:where(.files-week-search_input)):focus-visible]:outline-2!',
    '[&_:is(button,summary,input,select,textarea):not(:where(.files-week-search_input)):focus-visible]:outline-[#2566ae]!',
    '[&_:is(button,summary,input,select,textarea):not(:where(.files-week-search_input)):focus-visible]:outline-offset-1!',
].join(' ')

export const fileFields = [
    'grid gap-3 [&_label]:grid [&_label]:gap-[.35rem] [&_label]:font-[750]',
    '[&_:is(input,select,textarea)]:w-full [&_:is(input,select,textarea)]:min-w-0 [&_:is(input,select,textarea)]:p-[.55rem]',
    '[&_:is(input,select,textarea)]:border [&_:is(input,select,textarea)]:border-[#ccd9ee] [&_:is(input,select,textarea)]:rounded-[.55rem]',
    '[&_:is(input,select,textarea)]:bg-[#fbfdff] [&_:is(input,select,textarea)]:text-[#091a38] [&_:is(input,select,textarea)]:[font:inherit]',
    '[&_input[type=file]]:p-2 [&_textarea]:resize-y [&_p]:m-0 [&_p]:text-[#536b8d] [&_p]:text-[.84rem]',
].join(' ')

export const fileGrid = [
    'grid grid-cols-[minmax(12.5rem,16.5rem)_minmax(0,1fr)] items-stretch gap-[.85rem]',
    '[@container_class-workspace_(max-width:56rem)]:grid-cols-1',
].join(' ')

export const fileCard = [
    'min-h-[31rem] min-w-0 rounded-[1.1rem] border border-[var(--teacher-card-border)] p-[var(--class-pad)]',
    '[background:var(--teacher-card-fill)] [box-shadow:var(--teacher-card-shadow)]',
    '[@container_class-workspace_(max-width:56rem)]:min-h-0',
].join(' ')

export const fileHeading = [
    'flex items-center gap-[.55rem] [&>div]:min-w-0',
    '[&_h2]:block! [&_h2]:m-0 [&_h2]:text-[#091a38] [&_h2]:text-[clamp(1rem,.92rem_+_.36vw,1.28rem)]!',
    '[&_h2]:font-extrabold! [&_h2]:tracking-[-.044em]! [&_h2]:leading-[1.3] [&_h2]:wrap-anywhere',
    '[&_p]:mt-1 [&_p]:text-[#536b8d] [&_p]:text-[.84rem]',
].join(' ')

export const fileToolbar = 'mb-[1.05rem] flex flex-wrap items-center justify-between gap-[.9rem]'
export const fileTools = 'flex max-w-full flex-wrap items-center gap-[.55rem] [&_.class-search]:m-0 [&_.class-search]:min-w-36 [&_.class-search]:flex-[1_1_12.2rem]'
export const fileSelection = 'flex min-h-9 items-center justify-between gap-2 text-[.82rem] text-[#314a70]'

export const libraryScroll = [
    '[@container_class-workspace_(width>56rem)]:flex-auto! [@container_class-workspace_(width>56rem)]:min-h-0',
    '[@container_class-workspace_(width>56rem)]:overflow-auto [@container_class-workspace_(width>56rem)]:overscroll-y-contain',
    '[@container_class-workspace_(width>56rem)]:[scrollbar-width:thin] [@container_class-workspace_(width>56rem)]:[scrollbar-color:#bbcce5_transparent]',
    '[@container_class-workspace_(width>56rem)]:content-start',
].join(' ')

export function libraryCard(referenceOnly = false) {
    const base = fileCard + ' [@container_class-workspace_(width>56rem)]:[&>*]:flex-none'
    if (!referenceOnly) return base
    return [
        base,
        '[@container_class-workspace_(width>56rem)]:flex [@container_class-workspace_(width>56rem)]:flex-col',
        '[@container_class-workspace_(width>56rem)]:min-h-0 [@container_class-workspace_(width>56rem)]:h-[max(22rem,100dvh_-_14rem)]',
    ].join(' ')
}
