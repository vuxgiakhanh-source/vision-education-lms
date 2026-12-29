import { secondaryButton } from '../../../../components/buttonClasses'
import { ArrowLeftRight } from 'lucide-react'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useId, useRef, useState } from 'react'
import { ScheduleTransferButton } from '../../../../components/ScheduleTransferButton'
import { StudentTemporaryTransferPicker } from '../temporary_transfers/StudentTemporaryTransferPicker'
import styles from '../studentScheduleClasses'

export function StudentScheduleTransferButton({ onRefreshSchedule, onOpenPermanentTransfer, buttonClass }: {
    buttonClass?: string
    onRefreshSchedule?: () => void
    onOpenPermanentTransfer?: () => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const title = useRef<HTMLHeadingElement>(null)
    const titleId = useId()
    const [pickerOpen, setPickerOpen] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [transferComplete, setTransferComplete] = useState(false)

    useEffect(() => {
        if (dialog.current?.open) title.current?.focus()
    }, [pickerOpen])

    return (
        <div className={buttonClass ? undefined : styles.transfer}>
            <ScheduleTransferButton label={buttonClass ? 'Đổi lịch học' : 'Đổi lịch'} className={buttonClass} onClick={event => {
                setTransferComplete(false)
                event.currentTarget.focus()
                dialog.current?.showModal()
            }} />

            <p role="status" className={transferComplete ? `mt-2 text-sm font-medium text-green-700 ${buttonClass ? 'text-center' : ''}` : 'sr-only'}>
                {transferComplete ? 'Đổi ca thành công.' : ''}
            </p>

            <dialog
                ref={dialog}
                aria-labelledby={titleId}
                onCancel={event => {
                    if (submitting) event.preventDefault()
                }}
                onClose={() => {
                    if (!dialog.current?.open) setPickerOpen(false)
                }}
                className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-[22px] border border-[#EAEFF5] bg-white p-5 shadow-xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-slate-950/40"
            >
                <DialogHead icon={ArrowLeftRight} title={pickerOpen ? 'Đổi ca tạm thời' : 'Đổi lịch học'} id={titleId} headingRef={title} flush busy={submitting} />
                {pickerOpen && onRefreshSchedule ? (
                    <StudentTemporaryTransferPicker
                        onBack={() => setPickerOpen(false)}
                        onRefreshSchedule={onRefreshSchedule}
                        onSubmittingChange={setSubmitting}
                        onSuccess={() => {
                            dialog.current?.close()
                            setTransferComplete(true)
                            onRefreshSchedule()
                        }}
                    />
                ) : (
                    <>
                        <div className="mt-4 grid gap-2">
                            <button
                                type="button"
                                disabled={!onRefreshSchedule}
                                onClick={() => setPickerOpen(true)}
                                className="min-h-11 cursor-pointer rounded-xl border border-slate-200 p-3 text-left text-sm font-medium text-slate-800 hover:bg-brand-light focus-visible:outline-2 focus-visible:outline-brand-primary disabled:cursor-default disabled:text-slate-500 disabled:hover:bg-white"
                            >
                                Đổi tạm thời
                                <span className="mt-0.5 block text-[.82rem] font-normal text-slate-600">Học một buổi ở lớp khác, các buổi sau vẫn ở lớp cũ.</span>
                            </button>
                            <button
                                type="button"
                                disabled={!onOpenPermanentTransfer}
                                onClick={() => {
                                    dialog.current?.close()
                                    onOpenPermanentTransfer?.()
                                }}
                                className="min-h-11 cursor-pointer rounded-xl border border-slate-200 p-3 text-left text-sm font-medium text-slate-800 hover:bg-brand-light focus-visible:outline-2 focus-visible:outline-brand-primary disabled:cursor-default disabled:text-slate-500 disabled:hover:bg-white"
                            >
                                Đổi cố định
                                <span className="mt-0.5 block text-[.82rem] font-normal text-slate-600">Chuyển hẳn sang lớp khác từ các buổi tới.</span>
                            </button>
                        </div>
                        <form method="dialog" className="mt-4 flex justify-end">
                            <button type="submit" className={secondaryButton}>
                                Đóng
                            </button>
                        </form>
                    </>
                )}
            </dialog>
        </div>
    )
}
