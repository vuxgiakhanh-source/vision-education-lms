const colors: Record<string, string> = {
    PDF: 'bg-[#fae9ee] text-[#b9253b]',
    PPT: 'bg-[#fff1df] text-[#9b5808]',
    DOC: 'bg-[#e2eefc] text-[#1662b4]',
}

export function MaterialFileBadge({ name }: { name: string }) {
    const ext = name.match(/\.([a-z\d]{1,5})$/i)?.[1].toUpperCase() ?? 'TỆP'
    return (
        <span data-ext={ext} aria-hidden="true" className={[
            'grid aspect-square w-[3.18rem] flex-none place-items-center rounded-[.9rem] text-[.66rem] leading-[1.5] font-extrabold',
            '[@media(max-width:480px)]:w-[2.58rem] [@media(max-width:480px)]:rounded-[.65rem]',
            colors[ext === 'DOCX' || ext === 'PPTX' ? ext.slice(0, 3) : ext] ?? 'bg-[#e9eef7] text-[#314a70]',
        ].join(' ')}>
            <span className="relative rounded-[.22rem] border border-current bg-[#ffffffb5] px-[.16rem] py-[.28rem] shadow-[0_3px_9px_#19284214]">{ext}</span>
        </span>
    )
}
