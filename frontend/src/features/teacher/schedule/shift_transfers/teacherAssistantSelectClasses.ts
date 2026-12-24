const styles = {
    wrap: [
        'block relative min-w-0',
        '[&_select]:w-full [&_select]:min-h-11',
        '[&_.ve-teacher-assistant-select-avatar+select]:ps-12',
        '[&_option[data-initial]::before]:grid [&_option[data-initial]::before]:place-items-center',
        '[&_option[data-initial]::before]:w-7 [&_option[data-initial]::before]:h-7',
        '[&_option[data-initial]::before]:rounded-[50%] [&_option[data-initial]::before]:bg-[#e6efff]',
        '[&_option[data-initial]::before]:text-[#094cd0] [&_option[data-initial]::before]:font-bold',
        '[&_option[data-initial]::before]:text-[.875rem]',
        '[@supports(appearance:base-select)]:[&_select]:[appearance:base-select]',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:[appearance:base-select]',
        '[@supports(appearance:base-select)]:[&_select]:items-center',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:[border:1px_solid_#cad9ed]',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:rounded-[.7rem]',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:p-1',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:max-h-64',
        '[@supports(appearance:base-select)]:[&_select::picker(select)]:shadow-[0_9px_24px_#193e691a]',
        '[@supports(appearance:base-select)]:[&_option]:p-[.45rem] [@supports(appearance:base-select)]:[&_option]:gap-[.65rem]',
        '[@supports(appearance:base-select)]:[&_option]:rounded-[.5rem]',
        '[@supports(appearance:base-select)]:[&_option:checked]:bg-[#edf4ff]',
        '[@supports(appearance:base-select)]:[&_option:hover]:bg-[#edf4ff]',
        '[@supports(appearance:base-select)]:[&_option[data-initial]::before]:[content:attr(data-initial)]',
        '[@supports(appearance:base-select)]:[&_option::checkmark]:order-[1]',
        '[@supports(appearance:base-select)]:[&_option::checkmark]:ml-auto',
        '[@supports(appearance:base-select)]:[&_option::checkmark]:text-[#205ea5]',
    ].join(' '),
    avatar: [
        've-teacher-assistant-select-avatar grid place-items-center w-7 h-7 rounded-[50%] bg-[#e6efff] text-[#094cd0] font-bold text-[.875rem]',
        'absolute start-[.65rem] top-[50%] [transform:translateY(-50%)] pointer-events-none',
    ].join(' '),
}

export default styles
