export type AttendanceStatus = 'present' | 'absent' | 'pending'
export type AttendanceRow = { name: string; from: string; status: AttendanceStatus; note?: string }
export type AttendanceCandidate = { name: string; className: string }
export type AttendanceSession = { name: string; title: string; time: string; rows: AttendanceRow[]; startsAt?: string; endsAt?: string }
export type AttendancePreview = { initial: string; sessions: Record<string, AttendanceSession> }
