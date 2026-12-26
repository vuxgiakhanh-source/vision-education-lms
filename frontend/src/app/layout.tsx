import type { Metadata } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import type { ReactNode } from 'react'
import '../index.css'
import { BrowserDiagnostics } from '../components/BrowserDiagnostics'
import { FormValidation } from '../components/FormValidation'
import selectArrowClasses from '../components/selectArrowClasses'

// next/font tải phông lúc build rồi phục vụ từ chính máy chủ của mình, không gọi tới Google
// khi học sinh mở trang. Bộ 'vietnamese' bắt buộc phải có, thiếu thì dấu tiếng Việt rơi về phông hệ thống.
const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin', 'latin-ext', 'vietnamese'],
  display: 'swap',
  variable: '--font-plus-jakarta-sans',
})

export const metadata: Metadata = {
  title: 'Vision Education - LMS Dashboard',
  icons: {
    icon: { url: '/favicon-ve.png', type: 'image/png', sizes: '64x64' },
    apple: { url: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180' },
  },
}

// Keep phone pages full width while allowing vertical scrolling.
const nativeScroll = [
  'max-sm:[&:has([data-student-dashboard],[data-student-exam-overview])::-webkit-scrollbar]:hidden',
  'sm:[&:has([data-student-dashboard],[data-student-exam-overview])::-webkit-scrollbar]:size-[revert]!',
  'sm:[&:has([data-student-dashboard],[data-student-exam-overview])::-webkit-scrollbar-track]:[background:revert]!',
  'sm:[&:has([data-student-dashboard],[data-student-exam-overview])::-webkit-scrollbar-thumb]:[background:revert]!',
  'sm:[&:has([data-student-dashboard],[data-student-exam-overview])::-webkit-scrollbar-thumb]:rounded-[revert]!',
].join(' ')

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className={`${plusJakartaSans.variable} ${nativeScroll}
      max-sm:[&:has([data-student-dashboard],[data-student-exam-overview])]:[scrollbar-width:none]
      sm:[&:has([data-student-dashboard],[data-student-exam-overview])]:[scrollbar-width:auto]
      sm:[&:has([data-student-dashboard],[data-student-exam-overview])]:[scrollbar-gutter:stable]`}>
      <body className={nativeScroll + ' ' + selectArrowClasses}><BrowserDiagnostics /><FormValidation />{children}</body>
    </html>
  )
}
