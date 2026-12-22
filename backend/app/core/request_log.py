"""ASGI request correlation. Log only server-owned routes and verified identity."""
from asyncio import CancelledError
from collections import OrderedDict
from time import monotonic
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict

from app.core.dependencies import LoginIdentity, get_login_identity
from app.core.logger import logger, trace_id


class BrowserEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["runtime", "promise", "network", "timeout"]
    area: Literal["admin", "teacher", "student", "account", "other"]
    category: Literal["TypeError", "RangeError", "ReferenceError", "ChunkLoadError", "SyntaxError", "other"]


client_router = APIRouter()
_recent = OrderedDict()


@client_router.post("/client-errors", status_code=204)
async def client_error(event: BrowserEvent, identity: LoginIdentity = Depends(get_login_identity)):
    # Per worker, no await between checking and reserving the slot.
    key = (identity.user_id, event.kind)
    now = monotonic()
    if now - _recent.get(key, -60) >= 60:
        _recent[key] = now
        _recent.move_to_end(key)
        if len(_recent) > 4096:
            _recent.popitem(last=False)
        logger.warning("browser actor={} role={} area={} kind={} category={}", identity.user_id,
                       identity.role.value, event.area, event.kind, event.category)
    return Response(status_code=204)


class RequestLog:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = monotonic()
        key = uuid4().hex
        token = trace_id.set(key)
        status, finished, disconnected, stream = 500, False, False, False

        async def read():
            nonlocal disconnected
            message = await receive()
            if message["type"] == "http.disconnect":
                disconnected = True
            return message

        async def respond(message):
            nonlocal status, finished, stream, body_bytes
            if message["type"] == "http.response.body":
                body_bytes += len(message.get("body", b""))
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"x-request-id"]
                stream = any(k.lower() == b"content-type" and v.startswith(b"text/event-stream") for k, v in headers)
                message = {**message, "headers": headers + [(b"x-request-id", key.encode())]}
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                finished = True

        body_bytes = 0
        failed = False
        try:
            await self.app(scope, read, respond)
        except CancelledError:
            disconnected = True
            raise
        except Exception:
            failed = True
            raise
        finally:
            try:
                route = getattr(scope.get("route"), "path", "<unmatched>")
                state = scope.get("state", {})
                elapsed = round((monotonic() - started) * 1000)
                result = ("error" if failed else "disconnect" if disconnected and (stream or not finished)
                          else "complete" if finished else "incomplete")
                # Frequent successes are counted in ApiMetrics. Always keep failures and slow calls.
                hot = route in {"/health", "/health/ready", "/activity/pulse", "/client-errors"} or (
                    route.startswith("/student/") and route.endswith(("/heartbeat", "/answers", "/events", "/sync", "/progress"))
                )
                if not hot or status >= 400 or elapsed >= 1000 or result != "complete":
                    level = "ERROR" if failed or status >= 500 else "WARNING" if status >= 400 else "INFO"
                    logger.log(level, "http method={} route={} status={} result={} ms={} actor={} role={} sse={} app_bytes={}",
                               scope["method"], route, status, result, elapsed, state.get("audit_id", state.get("login_id", "-")),
                               state.get("login_role", "-"), stream, body_bytes)
            finally:
                trace_id.reset(token)
