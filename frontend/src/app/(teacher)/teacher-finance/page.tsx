import { TeacherFinancePage } from '../../../features/teacher/finance/pages/TeacherFinancePage'

export default async function FinanceRoute({ searchParams }: { searchParams: Promise<{ unpaid?: string | string[] }> }) {
    const { unpaid } = await searchParams
    const period = typeof unpaid === 'string' && /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(unpaid) ? unpaid : undefined
    return <TeacherFinancePage key={period ?? 'all'} unpaidPeriod={period} />
}
