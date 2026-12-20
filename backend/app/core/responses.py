import gzip

from fastapi import Request, Response
from pydantic_core import to_json


def private_json(request: Request, data: object) -> Response:
    """Serialize a private dashboard snapshot once, compressing large browser responses."""
    payload = to_json(data)
    headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
    encodings = request.headers.get("accept-encoding", "").lower().split(",")
    if len(payload) >= 2048 and any(item.strip() == "gzip" for item in encodings):
        payload = gzip.compress(payload, compresslevel=1)
        headers["Content-Encoding"] = "gzip"
    return Response(payload, media_type="application/json", headers=headers)
