import { useState } from 'react'
import { BellRing } from 'lucide-react'
import { remindPushLater, shouldRemindPush } from '../../../lib/pushDevice'
import type { usePush } from '../PushToggle'

const card = [
  'fixed inset-x-3 bottom-[max(14px,env(safe-area-inset-bottom))] max-sm:bottom-[calc(82px+env(safe-area-inset-bottom))] z-20 mx-auto max-w-[412px] rounded-[20px] border border-[#dce5f2]',
  'bg-white p-4 leading-[1.45] text-[#152f52] shadow-[0_18px_54px_#132e5633,0_3px_10px_#132e561a]',
].join(' ')
const button = 'min-h-[44px] rounded-[22px] px-[18px] text-[14px] font-semibold disabled:opacity-60'

/** Thẻ nhắc bật thông báo. Nằm trong header nên tự ẩn cùng header khi đang thi hoặc tự luyện. */
export function StudentPushReminder({ push }: { push: ReturnType<typeof usePush> }) {
  const [closed, setClosed] = useState(false)
  if (closed || push.state !== 'off' || !push.enable || !shouldRemindPush()) return null

  return (
    <section className={card} aria-labelledby="push-reminder-title">
      <div className="flex gap-3">
        <span className="grid size-[44px] flex-none place-items-center rounded-[14px] bg-[#deebff] text-[#155fc1]" aria-hidden="true">
          <BellRing size={24} strokeWidth={1.85} />
        </span>
        <div>
          <h2 id="push-reminder-title" className="text-[16px] font-bold">Bật thông báo</h2>
          <p className="mt-[2px] text-[14px] text-[#405775]" role="status">
            {push.failed ? 'Chưa bật được. Vui lòng thử lại.' : 'Để không lỡ bài tập mới, lịch thi và thay đổi lịch học.'}
          </p>
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button + ' text-[#546781] hover:underline'} disabled={push.busy}
          onClick={() => { remindPushLater(); setClosed(true) }}>Để sau</button>
        <button type="button" className={button + ' min-w-[96px] bg-[#0c60bc] text-white hover:bg-[#0a529f]'} disabled={push.busy}
          onClick={push.enable}>{push.busy ? 'Đang bật…' : 'Bật'}</button>
      </div>
    </section>
  )
}
