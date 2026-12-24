import { TeacherAssistantSelect } from './TeacherAssistantSelect'
import { useTeacherScheduleData } from '../../services/useTeacherScheduleData'
import { loadAssignment } from '../services/shiftService'

export function TeacherAssistantAssignment() {
    const { data, failed, retry } = useTeacherScheduleData(false, '0', loadAssignment)
    if (failed || !data) return <div className="p-2 text-sm">
        {failed ? <button type="button" onClick={retry}>Chưa tải được trợ giảng · Thử lại</button> : 'Đang tải trợ giảng…'}
        <select required name="assistant" aria-label="Trợ giảng" className="sr-only"><option value="" /></select>
    </div>
    const entries = Object.entries(data.staff)
    return <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Trợ giảng phụ trách
        <TeacherAssistantSelect key={data.current} name="assistant" required defaultValue={String(data.current ?? '')}
            className="max-w-full rounded-xl border border-blue-200 bg-white px-3 py-2" staff={entries}
            placeholder={entries.length ? 'Chọn trợ giảng' : 'Chưa có tài khoản trợ giảng'} />
    </label>
}
