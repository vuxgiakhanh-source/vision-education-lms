const styles = {
    resultMetrics: [
        'grid grid-cols-3 gap-[.85rem]',
        '[@media(width<42rem)]:grid-cols-1 [@media(width<42rem)]:gap-[.45rem]',
    ].join(' '),
    resultMetric: [
        'flex items-center gap-[clamp(.55rem,1.5vw,1.15rem)] p-[clamp(.7rem,1.5vw,1.2rem)]',
        '[border:1px_solid_var(--detail-line)] rounded-[var(--dashboard-card-radius)] [background:var(--dashboard-card-fill)]',
        '[box-shadow:var(--dashboard-card-shadow)]',
        '[&[data-tone=high]_.ve-teacher-exam-results-metricIcon]:text-[#148755]',
        '[&[data-tone=high]_.ve-teacher-exam-results-metricIcon]:bg-[#dff3e8]',
        '[&[data-tone=low]_.ve-teacher-exam-results-metricIcon]:text-[#a76600]',
        '[&[data-tone=low]_.ve-teacher-exam-results-metricIcon]:bg-[#faf0dc]',
        '[&_dt]:text-[clamp(.83rem,1.28vw,1.08rem)] [&_dt]:font-[780]',
        '[&_dd]:[margin:.2rem_0_0] [&_dd]:text-[clamp(1.28rem,1.03rem_+_.75vw,1.72rem)] [&_dd]:font-extrabold',
        '[&_dd]:tabular-nums',
        '[@media(width<42rem)]:[&_dd]:mt-[.06rem]',
    ].join(' '),
    metricIcon: [
        've-teacher-exam-results-metricIcon grid flex-none place-items-center w-[clamp(2.3rem,4vw,3.6rem)] aspect-square rounded-[.8rem] text-[#116abd]',
        'bg-[#ddecfc]',
    ].join(' '),
    resultsToolbar: [
        'flex flex-wrap items-center justify-between gap-[.65rem] mb-[.85rem]',
        '[&_h2]:m-0!',
    ].join(' '),
    resultsFilters: [
        'm-0!',
        'flex-[0_1_36rem]',
        '[&_select]:basis-[9rem]!',
    ].join(' '),
    exportButton: [
        'inline-flex items-center justify-center gap-[.4rem] min-h-9 [padding:.3rem_.7rem] [border:1px_solid_#b9d2fa]',
        'rounded-[.65rem] bg-[#f8fbff] text-[color:var(--detail-blue,#075bdf)] cursor-pointer font-[730]',
        '[&:disabled]:opacity-[.55] [&:disabled]:cursor-default',
        '[&:not(:disabled):hover]:bg-[#e6efff]',
    ].join(' '),
    reviewButton: [
        'inline-flex items-center justify-center gap-[.4rem] min-h-9 [padding:.3rem_.7rem] [border:1px_solid_#b9d2fa]',
        'rounded-[.65rem] bg-[#f8fbff] text-[color:var(--detail-blue,#075bdf)] cursor-pointer font-[730]',
        '[&:hover]:bg-[#e6efff]',
        'border-[transparent] rounded-[999px] bg-[#e1edff] text-[.82rem]',
    ].join(' '),
    resultScore: [
        'text-[color:var(--detail-blue)] tabular-nums',
        '[&[data-tone=high]]:text-[#146340]',
        '[&[data-tone=low]]:text-[#a92438]',
        '[&>span]:ms-[.45rem] [&>span]:[padding:.15rem_.4rem] [&>span]:rounded-[999px] [&>span]:text-[.7rem]',
        '[&[data-tone=high]>span]:bg-[#def3e8]',
        '[&[data-tone=low]>span]:bg-[#fbe5e9]',
    ].join(' '),
    resultDialog: [
        '[--ink:#0c1b3b] [--muted:#516586] [--blue:#075bdf] [--pill:#edf3ff] [--line:#dce7f8]',
        'w-[min(52rem,calc(100%_-_1.25rem))] max-h-[calc(100dvh_-_1.25rem)] m-auto p-0 [border:1px_solid_#dce7f8]',
        'rounded-[1rem] bg-[#f8fbff] text-[#0c1b3b]',
        '[&::backdrop]:bg-[#142b4b80]',
        '[&>header]:sticky [&>header]:top-0 [&>header]:z-1 [&>header]:flex [&>header]:items-center [&>header]:justify-between',
        '[&>header]:gap-[.6rem] [&>header]:[padding:.75rem_1rem] [&>header]:[border-block-end:1px_solid_#dce7f8]',
        '[&>header]:bg-[#f8fbff]',
        '[&_h2]:text-[1.1rem] [&_h2]:font-[830] [&_h2]:wrap-anywhere',
    ].join(' '),
    reviewBody: 'grid gap-[.8rem] p-4',
    reviewPdf: 'min-h-60 max-h-[45dvh] overflow-auto [border:1px_solid_#dce7f8]',
    reviewSection: [
        'grid gap-[.6rem]',
        '[&_:is(h3,h4)]:font-extrabold',
    ].join(' '),
    reviewQuestion: [
        '[container:exam-question_/_inline-size] grid gap-[.55rem] min-w-0 p-3 [border:1px_solid_#dce7f8] rounded-[.7rem]',
        'bg-[#fff]',
    ].join(' '),
}

export default styles
