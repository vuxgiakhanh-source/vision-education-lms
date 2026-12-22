class TuitionNotFound(Exception):
    pass


class TuitionConflict(Exception):
    pass


class ReceiptCancelled(TuitionConflict):
    detail = {
        "code": "receipt_cancelled",
        "message": ("Phiếu này đã bị hủy. Chưa ghi nhận khoản thu mới. "
                    "Hãy kiểm tra lịch sử thu trước khi lập phiếu mới."),
    }


class InvalidTuition(Exception):
    pass
