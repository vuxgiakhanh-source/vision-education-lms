const styles = {
    dialog: [
        'w-[min(52.5rem,calc(100%_-_24px))] max-h-[calc(100dvh_-_26px)] m-auto overflow-auto [border:1px_solid_#e9eef8]',
        'rounded-[1.4rem] bg-[#f8fafd] text-[#101832] text-[.95rem] leading-[1.45] shadow-[0_24px_60px_#13244950]',
        'max-w-[calc(100dvw_-_24px)]',
        '[&:modal]:overscroll-contain',
        '[&::backdrop]:bg-[#202f52a0] [&::backdrop]:overflow-hidden [&::backdrop]:overscroll-contain',
        '[@media(max-width:480px)]:rounded-[.95rem] [@media(max-width:480px)]:text-[.88rem]',
    ].join(' '),
    dialogHead: [
        'grid grid-cols-[auto_minmax(0,1fr)] [align-items:start] gap-4 [padding:1rem_1.1rem_.8rem]',
        '[&_h2]:text-[1.48rem] [&_h2]:font-extrabold [&_h2]:tracking-[-.035em] [&_h2]:leading-[1.2]',
        '[&_p]:mt-[.3rem] [&_p]:text-[#526885] [&_p]:text-[.83rem] [&_p]:leading-[1.4]',
        '[@media(max-width:480px)]:[padding:.7rem_.72rem] [@media(max-width:480px)]:gap-[.65rem]',
    ].join(' '),
    dialogIcon: [
        'grid place-items-center w-15 aspect-square rounded-[.85rem] bg-[#e5edff] text-[#1459c1]',
        '[@media(max-width:480px)]:w-[2.7rem]',
        '[@media(max-width:480px)]:[&_svg]:w-[1.2rem]',
    ].join(' '),
    fields: [
        'grid grid-cols-1 gap-[.8rem] [padding:1rem_1.15rem]',
        '[&_label]:grid [&_label]:grid-cols-1 [&_label]:gap-[.32rem] [&_label]:text-[.87rem] [&_label]:font-bold',
        '[&_:is(input,select)]:w-full [&_:is(input,select)]:[border:1px_solid_#cad9ed] [&_:is(input,select)]:rounded-[.55rem]',
        '[&_:is(input,select)]:p-[.6rem] [&_:is(input,select)]:bg-[#fff] [&_:is(input,select)]:text-[#173457]',
        '[&_select:user-invalid]:border-[#a5232b]',
        '[&_fieldset]:min-w-0 [&_fieldset]:p-3 [&_fieldset]:[border:1px_solid_#e0eafb] [&_fieldset]:rounded-[.8rem]',
        '[&_legend]:px-[.3rem] [&_legend]:text-[#153b64] [&_legend]:font-extrabold',
    ].join(' '),
    fieldGrid: [
        'grid grid-cols-2 gap-[.7rem]',
        '[&_:is(input,select)]:min-w-0 [&_:is(input,select)]:min-h-[2.65rem]',
        '[&+.ve-teacher-create-class-dialog-help]:mt-[.55rem]',
        '[@media(max-width:480px)]:grid-cols-1',
    ].join(' '),
    scheduleRows: [
        'grid gap-[.65rem] mb-[.85rem]',
        '[&>button]:justify-self-start',
    ].join(' '),
    scheduleRow: [
        'grid grid-cols-2 [align-items:end] gap-[.65rem]',
        '[&:has(.ve-teacher-create-class-dialog-removeSchedule)]:grid-cols-[repeat(2,minmax(0,1fr))_auto]',
        '[&_:is(label,select)]:min-w-0',
        '[@media(max-width:480px)]:grid-cols-1',
        '[@media(max-width:480px)]:[&:has(.ve-teacher-create-class-dialog-removeSchedule)]:grid-cols-1',
    ].join(' '),
    removeSchedule: [
        've-teacher-create-class-dialog-removeSchedule min-w-[2.65rem]',
        '[@media(max-width:480px)]:justify-self-end',
    ].join(' '),
    help: 've-teacher-create-class-dialog-help text-[#526885] text-[.83rem]',
    endClass: 'me-auto text-[#b42318]',
    endNotes: 'grid gap-[.4rem] ps-[1.2rem] [list-style:disc] text-[#2a4265]',
    error: 'text-[#a5232b] text-[.85rem]',
    dialogFooter: [
        'flex justify-end items-center flex-wrap gap-[.55rem] [padding:.85rem_1.1rem] [border-block-start:1px_solid_#e5ecf9]',
        '[@media(max-width:480px)]:px-[.72rem]',
    ].join(' '),
}

export default styles
