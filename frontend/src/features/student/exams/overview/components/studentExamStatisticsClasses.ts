const styles = {
    statistics: [
        'grid gap-[clamp(.65rem,1cqi,1rem)] min-w-0',
        '[@media(min-width:64rem)_and_(max-height:48rem)]:gap-[.65rem]',
    ].join(' '),
    details: [
        'grid gap-[clamp(.65rem,1.05cqi,1rem)]',
        'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-stretch',
        '[@container_student-exams_(width>=75rem)]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]',
        '[@container_student-exams_(width<61rem)]:grid-cols-1',
        '[@media(min-width:64rem)_and_(max-height:48rem)]:[&>section]:py-[.8rem]',
    ].join(' '),
    empty: [
        'text-[color:var(--exam-muted)] text-[.86rem]',
        '[padding:1rem_0]',
        '[&_.ve-student-exam-statistics-action]:ms-[.6rem]',
    ].join(' '),
    note: [
        'text-[color:var(--exam-muted)] text-[.86rem]',
        '[margin:.35rem_0_0]',
    ].join(' '),
    action: [
        've-student-exam-statistics-action min-h-10 [padding:.4rem_.75rem] [border:1px_solid_var(--dashboard-card-line)] rounded-[.75rem]',
        '[background:var(--dashboard-soft-blue)] text-[color:var(--dashboard-action-ink)] text-[.84rem] font-bold',
        'cursor-pointer',
        '[&:hover]:bg-[#dceafb]',
        '[&:focus-visible]:[outline:2px_solid_var(--dashboard-action-ink)] [&:focus-visible]:outline-offset-[2px]',
    ].join(' '),
    detailHeader: 'flex justify-between items-center flex-wrap [gap:.35rem_.75rem] mb-3',
    scale: 'text-[color:var(--exam-muted)] text-[.76rem] whitespace-nowrap',
    topicsAction: [
        'min-h-9 px-[.45rem] mt-[-.35rem] rounded-[.5rem] text-[color:var(--dashboard-action-ink)] text-[.82rem] font-bold',
        'cursor-pointer',
        '[&:hover]:[background:var(--dashboard-soft-blue)]',
        '[&:focus-visible]:[outline:2px_solid_var(--dashboard-action-ink)] [&:focus-visible]:outline-offset-[2px]',
    ].join(' '),
    chart: [
        'm-0 text-[color:var(--exam-muted)]',
        '[&_svg]:block [&_svg]:w-full [&_svg]:h-[var(--score-chart-height,auto)]',
        '[&_text]:fill-[currentColor] [&_text]:[font:500_13px_var(--font-plus-jakarta-sans),sans-serif]',
        '[@media(min-height:56rem)]:[@container_student-exams_(width>=75rem)]:[--score-chart-height:325px]',
    ].join(' '),
    gridline: 'stroke-[var(--dashboard-card-line)] stroke-[1]',
    chartLine: 'stroke-[var(--dashboard-icon-ink)] stroke-[2.5] [stroke-linecap:round] [stroke-linejoin:round] fill-[none]',
    point: 'fill-white stroke-[var(--dashboard-icon-ink)] stroke-[2.5]',
    pointValue: 'fill-[#17345b]! font-bold! [paint-order:stroke] stroke-[#fbfcfe] stroke-[4] [stroke-linejoin:round]',
    topics: [
        'grid m-0 p-0 [list-style:none]',
        '[&_li]:grid [&_li]:grid-cols-[minmax(0,1.5fr)_auto_minmax(2.25rem,1fr)_minmax(2.5rem,auto)] [&_li]:items-center',
        '[&_li]:gap-[clamp(.35rem,1vw,.8rem)] [&_li]:min-h-[2.75rem] [&_li]:[padding:.38rem_0]',
        '[&_li]:[border-bottom:1px_solid_var(--dashboard-card-line)] [&_li]:text-[color:var(--exam-ink)]',
        '[&_li]:text-[.86rem]',
        '[&_li:last-child]:[border-bottom:0]',
        '[&_li_strong:last-child]:text-end [&_li_strong:last-child]:tabular-nums',
        '[@media(min-height:56rem)]:[@container_student-exams_(width>=75rem)]:[&_li]:min-h-[3.2rem]',
        '[@media(min-height:56rem)]:[@container_student-exams_(width>=75rem)]:[&_li]:py-[.6rem]',
        '[@media(min-width:64rem)_and_(max-height:48rem)]:[&_li]:min-h-[1.85rem]',
        '[@media(min-width:64rem)_and_(max-height:48rem)]:[&_li]:py-[.26rem]',
    ].join(' '),
    topicCount: 'text-[color:var(--exam-muted)] whitespace-nowrap',
    topicTrack: [
        'col-[3] block h-[.48rem] overflow-hidden rounded-[.5rem] [background:var(--dashboard-blue-fill)]',
        '[&>span]:block [&>span]:h-full [&>span]:rounded-[inherit] [&>span]:bg-[#4a8cd9]',
        '[&[data-attention]>span]:bg-[#c07b2e]',
    ].join(' '),
}

export default styles
