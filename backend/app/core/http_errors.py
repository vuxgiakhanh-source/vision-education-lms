"""Đổi lỗi nghiệp vụ thuần Python sang HTTPException tại một chỗ cho mỗi router.

Service chỉ ném lỗi của module (exceptions.py); router khai báo bảng {lớp lỗi: mã HTTP} và dùng route class sinh ra
ở đây, thay vì lặp try/except trong từng endpoint. Lỗi có thuộc tính `detail` thì dùng nó làm nội dung phản hồi
(ví dụ danh sách điều kiện còn thiếu khi phát hành), không thì dùng thông điệp của lỗi.
"""

from collections.abc import Mapping

from fastapi import HTTPException, Request
from fastapi.routing import APIRoute


def mapped_error_route(mapping: Mapping[type[Exception], int]) -> type[APIRoute]:
    errors = tuple(mapping)

    class MappedErrorRoute(APIRoute):
        def get_route_handler(self):
            handle = super().get_route_handler()

            async def handle_mapped(request: Request):
                try:
                    return await handle(request)
                except errors as error:
                    code = next(c for kind, c in mapping.items() if isinstance(error, kind))
                    raise HTTPException(code, getattr(error, "detail", None) or str(error)) from error

            return handle_mapped

    return MappedErrorRoute
