const styles = {
    list: [
        'grid max-h-88 overflow-auto [border:1px_solid_#e0eafb] rounded-[.8rem] bg-[#fff]',
        '[&>li]:[padding:.5rem_.75rem]',
        '[&>li+li]:[border-block-start:1px_solid_#eef2fa]',
    ].join(' '),
    row: [
        '[&:is(label)]:flex [&:is(label)]:flex-wrap [&:is(label)]:items-center [&:is(label)]:[gap:.35rem_.65rem]',
        '[&:is(label)]:font-semibold',
        '[&_input]:w-[1.1rem] [&_input]:h-[1.1rem] [&_input]:p-0 [&_input]:flex-none [&_input]:accent-[#155cb0]',
        '[&>span]:flex-[1_1_9rem] [&>span]:min-w-0 [&>span]:wrap-anywhere',
        '[&>span_small]:block',
        '[&_small]:text-[#526885] [&_small]:font-medium',
    ].join(' '),
    selectAll: 'px-3',
    undo: [
        'flex-none [border:1px_solid_#c9d8f0] rounded-[.6rem] [padding:.3rem_.65rem] bg-[#f4f8ff] text-[#155cb0] font-semibold',
        'text-[.85rem]',
        '[&:hover:not(:disabled)]:bg-[#e6effd]',
        '[&:disabled]:opacity-[.6]',
    ].join(' '),
}

export default styles
