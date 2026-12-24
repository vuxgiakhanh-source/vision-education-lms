import './StaffFont.css'

// The two unicode ranges must share one family to preserve Vietnamese text metrics.
export const staffFont = [
    "[--teacher-reference-font:'Teacher_Jakarta','Segoe_UI',sans-serif]",
    '[font-family:var(--teacher-reference-font)] [font-synthesis:none]',
].join(' ')
