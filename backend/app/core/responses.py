import gzip

from fastapi import Request, Response
from pydantic_core import to_json


def private_json(request: Request, data: object, *, compress_from: int = 2048) -> Response:
    """Serialize a private dashboard snapshot once, compressing large browser responses."""
    payload = to_json(data)
    headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
    encodings = request.headers.get("accept-encoding", "").lower().split(",")
    if len(payload) >= compress_from and any(item.strip() == "gzip" for item in encodings):
        payload = gzip.compress(payload, compresslevel=1)
        headers["Content-Encoding"] = "gzip"
    return Response(payload, media_type="application/json", headers=headers)
