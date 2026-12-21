"""Short-lived encrypted PDF for early entrants. Never send the key with lobby data."""
import gzip
import hashlib
import hmac
import os
from pathlib import Path
from threading import BoundedSemaphore

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings

MAX_BYTES = 8 * 1024 * 1024
_encoders = BoundedSemaphore(2)


def paper_key(exam_id: int, digest: str) -> bytes:
    # Bind the release to this exam and this immutable revision across API workers.
    context = f"vision/lobby-pdf/v1/{exam_id}/{digest}".encode()
    return hmac.digest(settings.secret_key.encode(), context, "sha256")


def seal_pdf(path: Path, exam_id: int, digest: str) -> bytes | None:
    # Bound simultaneous work on large PDFs per worker. No DB connection is held here.
    with _encoders:
        try:
            with path.open("rb") as stream:
                content = stream.read(MAX_BYTES + 1)
        except OSError:
            return None
        if len(content) > MAX_BYTES or hashlib.sha256(content).hexdigest() != digest:
            return None
        nonce = os.urandom(12)
        packed = gzip.compress(content, compresslevel=3)
        return nonce + AESGCM(paper_key(exam_id, digest)).encrypt(nonce, packed, None)
