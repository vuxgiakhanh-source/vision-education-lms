const styles = {
    gradeIcon: [
        'grid place-items-center flex-none aspect-square',
        'w-[2.35rem] rounded-[.72rem] [background:var(--grade-tint)] text-[color:var(--grade-ink)]',
    ].join(' '),
    grade: [
        '[&_h2]:flex [&_h2]:items-center [&_h2]:flex-wrap',
        'grid gap-[.7rem] [--grade-tint:#e5efff] [--grade-ink:#1558c3]',
        "[&[data-grade='10']]:[--grade-tint:#efeaff] [&[data-grade='10']]:[--grade-ink:#7144b8]",
        "[&[data-grade='11']]:[--grade-tint:#e3f7f0] [&[data-grade='11']]:[--grade-ink:#118457]",
        '[&_h2]:gap-[.6rem] [&_h2]:text-[#101d35] [&_h2]:text-[clamp(1rem,.785rem_+_.48vw,1.34rem)] [&_h2]:font-extrabold',
        '[&_h2]:leading-[1.25] [&_h2]:tracking-[-.02em]',
        '[&_h2_small]:text-[#4b638e] [&_h2_small]:text-[.8em] [&_h2_small]:font-semibold',
        '[@media(max-width:480px)]:[&_h2]:text-[1rem]',
    ].join(' '),
    gradeHeader: [
        'flex items-center gap-[.4rem]',
        'justify-between',
    ].join(' '),
    scrollControls: [
        'flex items-center gap-[.4rem]',
        '[&_button]:grid [&_button]:place-items-center [&_button]:w-8 [&_button]:h-8 [&_button]:[border:1px_solid_#c6d9f0]',
        '[&_button]:rounded-[.65rem] [&_button]:bg-[#f8fbff] [&_button]:text-[#185da7] [&_button]:cursor-pointer',
        '[&_button:not([aria-disabled=true]):hover]:bg-[#e5f0ff]',
        '[&_button[aria-disabled=true]]:text-[#506b88] [&_button[aria-disabled=true]]:opacity-[.55]',
        '[&_button[aria-disabled=true]]:cursor-default',
    ].join(' '),
    grid: [
        '[--columns:1] [--visible-columns:min(var(--columns),var(--class-count))] [--column-gap:clamp(.65rem,1cqi,.85rem)] grid',
        'gap-[var(--column-gap)] min-w-0 [grid-auto-flow:column]',
        '[grid-auto-columns:calc((100%_-_(var(--visible-columns)_-_1)_*_var(--column-gap))_/_var(--visible-columns))]',
        'overflow-x-auto [overscroll-behavior-x:contain] [scrollbar-width:none] pb-2',
        '[&_li]:min-w-0',
        '[@supports_not_(scrollbar-width:none)]:[&::-webkit-scrollbar]:hidden',
        '[&:focus-visible]:[outline:2px_solid_#185da7] [&:focus-visible]:outline-offset-[2px]',
        '[&_.ve-teacher-class-overview-tile:focus-visible]:outline-offset-[-3px]',
        '[@container_class-workspace_(min-width:34rem)]:[--columns:2]',
        '[@container_class-workspace_(min-width:47rem)]:[--columns:3]',
        '[@container_class-workspace_(min-width:52rem)]:[--columns:4]',
    ].join(' '),
    tile: [
        've-teacher-class-overview-tile grid grid-cols-1 content-between gap-[.65rem] min-h-30 h-full p-[clamp(.82rem,1.25vw,1.2rem)]',
        '[border:1px_solid_var(--card-border)] rounded-[1.35rem]',
        '[background:linear-gradient(120deg,var(--grade-tint),white_115%)] [box-shadow:var(--card-shadow)]',
        '[&:hover]:border-[color:var(--grade-ink)] [&:hover]:shadow-[0_7px_15px_#18397822]',
        '[&_h3]:text-[.89rem] [&_h3]:font-extrabold [&_h3]:leading-[1.3] [&_h3]:tracking-[-.01em] [&_h3]:whitespace-nowrap',
        '[&_h3]:overflow-hidden [&_h3]:text-ellipsis',
        '[&_p]:mt-[.29rem] [&_p]:text-[#2a4265] [&_p]:text-[.84rem] [&_p]:whitespace-nowrap [&_p]:overflow-hidden',
        '[&_p]:text-ellipsis',
    ].join(' '),
    liveTile: [
        'bg-[#edf6f0] border-[#c4dccc]',
        '[&_.ve-teacher-class-overview-tileHead]:[border-inline-start-color:#20734a]',
    ].join(' '),
    upcoming: 'flex-none -my-1 rounded-[2rem] bg-[#fdf0d5] px-[.55rem] py-[.25rem] text-[.75rem] font-[750] whitespace-nowrap text-[#855000]',
    tileHead: [
        've-teacher-class-overview-tileHead flex flex-wrap justify-between items-center [gap:.2rem_.65rem] [border-inline-start:4px_solid_var(--grade-ink)] rounded-[3px]',
        'ps-[.7rem] min-w-0 wrap-anywhere',
        '[&>:first-child]:flex-1 [&>:first-child]:min-w-0',
    ].join(' '),
    live: [
        'inline-flex items-center justify-self-start gap-[.35rem] [padding:.25rem_.45rem] rounded-[2rem] bg-[#d5f0df]',
        'flex-none -my-1 text-[#17552b] text-[.75rem] font-[750] whitespace-nowrap',
        "[&::before]:[content:''] [&::before]:w-[.43rem] [&::before]:aspect-square [&::before]:rounded-[50%]",
        '[&::before]:[background:currentColor]',
    ].join(' '),
    tileFooter: [
        // Nút mũi tên luôn nằm cuối hàng, không rớt xuống dòng riêng khi thẻ hẹp.
        'flex items-center gap-[.5rem]',
        'justify-between ms-[.9rem]',
    ].join(' '),
    stats: [
        'flex items-center flex-wrap [gap:.38rem_.65rem]',
        'text-[#2a4265] text-[.82rem]',
        '[&>span]:inline-flex [&>span]:items-center [&>span]:gap-[.32rem] [&>span]:whitespace-nowrap',
        '[&>span+span]:[border-inline-start:1px_solid_var(--card-border)] [&>span+span]:ps-[.55rem]',
    ].join(' '),
    arrow: [
        'grid flex-none place-items-center w-[1.85rem] h-[1.85rem] ms-auto [border:1px_solid_var(--card-border)] rounded-[.65rem]',
        'text-[color:var(--grade-ink)]',
    ].join(' '),
    create: [
        'min-h-10! [padding:.45rem_.85rem]! bg-[#f5f9ff]! border-[#d6e6fb]! text-[#123c76]! shadow-[0_3px_8px_#091e4833]!',
        '[&:hover]:bg-[#dcecff]! [&:hover]:border-[#c2d9f7]!',
    ].join(' '),
    emptyTile: [
        'w-full text-left [border-style:dashed] [background:transparent] cursor-pointer',
        '[&_strong]:block [&_strong]:text-[.89rem] [&_strong]:font-extrabold [&_strong]:text-[#2a4265]',
    ].join(' '),
    emptyNote: 'block mt-[.29rem] text-[#2a4265] text-[.84rem]',
    headerActions: 'flex flex-wrap gap-[.55rem]',
}

export default styles
