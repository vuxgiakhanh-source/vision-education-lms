const styles = {
    tabs: [
        'flex gap-4 [padding:0_1.15rem] [border-bottom:1px_solid_#d9e5f7]',
        '[&_button]:[border:0] [&_button]:[background:none] [&_button]:text-[#536d94] [&_button]:text-[.88rem]',
        '[&_button]:font-bold [&_button]:cursor-pointer [&_button]:[padding:.7rem_.25rem]',
        '[&_button[aria-pressed=true]]:text-[#14569e] [&_button[aria-pressed=true]]:shadow-[inset_0_-3px_#205ea5]',
        '[@media(max-width:490px)]:[padding:0_.65rem] [@media(max-width:490px)]:gap-2',
    ].join(' '),
    toggle: [
        'flex [border-bottom:1px_solid_#d9e5f7]',
        '[&_button]:[border:0] [&_button]:[background:none] [&_button]:text-[#536d94] [&_button]:font-bold',
        '[&_button]:cursor-pointer',
        'mt-[.35rem] p-[4px] bg-[#e8effb] [border:0] rounded-[.65rem] gap-0',
        '[&_button]:flex-1 [&_button]:text-[.82rem] [&_button]:[padding:.55rem_.18rem]',
        '[&_button[aria-pressed=true]]:bg-white [&_button[aria-pressed=true]]:text-[#1859ac]',
        '[&_button[aria-pressed=true]]:rounded-[.5rem] [&_button[aria-pressed=true]]:shadow-[0_2px_5px_#2046751a]',
    ].join(' '),
    line: [
        '[&_button]:[border:0] [&_button]:[background:none] [&_button]:text-[.88rem] [&_button]:font-bold',
        '[&_button]:cursor-pointer',
        'flex items-center flex-wrap justify-between gap-1 text-[.9rem]',
        '[&_strong]:text-[1rem]',
        '[&_button]:text-[#205ea5] [&_button]:flex [&_button]:items-center [&_button]:p-1 [&_button]:gap-[.2rem]',
    ].join(' '),
    panel: [
        '[border:1px_solid_#d9e5f7] rounded-[.9rem] p-[.85rem] grid gap-3 bg-white min-w-0 grid-cols-1',
        '[@media(max-width:490px)]:p-[.65rem]',
    ].join(' '),
    badge: [
        'text-[#20558f] bg-[#eaf2ff] text-[.83rem] rounded-[.6rem]',
        '[padding:.25rem_.55rem] font-bold',
    ].join(' '),
    notice: 'text-[#20558f] bg-[#eaf2ff] text-[.83rem] p-[.7rem] rounded-[.6rem]',
    row: [
        'grid grid-cols-[minmax(0,.85fr)_minmax(0,1.2fr)_auto] gap-[.55rem] [align-items:end]',
        '[&_select]:min-w-0',
        '[&_label]:min-w-0',
        '[@media(max-width:490px)]:grid-cols-[minmax(0,1fr)_auto]',
        '[@media(max-width:490px)]:[&_label:first-child]:col-[1/-1]',
    ].join(' '),
    ok: 'text-[#00735e] text-[.85rem]',
    summary: 'text-[.88rem] text-[#175899] font-bold cursor-pointer',
    list: 'pl-[1.2rem] text-[.84rem] max-h-44 overflow-auto mt-2',
    remove: 'grid place-items-center w-[2.55rem] h-[2.55rem] bg-[#fff2f2] text-[#b4232e] rounded-[.55rem] cursor-pointer',
    date: [
        'relative min-w-0',
        '[&_span]:bg-white [&_span]:absolute [&_span]:[inset:3px_2.2rem_3px_.5rem] [&_span]:flex [&_span]:items-center',
        '[&_span]:pl-[.18rem] [&_span]:pointer-events-none [&_span]:text-[#173457]',
        '[&_input:focus+span]:hidden',
    ].join(' '),
}

export default styles
