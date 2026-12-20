"""Measure 300 fresh HTTP/2 connections from the load machine, outside the LMS.
Python 3.11+, pip install h2. For --chrome install playwright and Google Chrome.
Baseline: python deploy/check_https.py burst --chrome
Windows comparison: python deploy/check_https.py burst --chrome --spread-retries
The comparison changes the test sockets' initial TCP retry timers only. It
does not tune Chrome or the server. The separate paced mode delays launches.
Exit 0 requires all 300 responses to finish before 2 s, not just handshakes.
DNS, process creation and browser startup precede the clock. The optional
Chrome observer loads assets independently of the 300 GET /login responses.
"""
import argparse
import asyncio
import math
import multiprocessing as mp
import socket
import ssl
import sys
import time
from contextlib import ExitStack

from h2.connection import H2Connection
from h2.events import DataReceived, ResponseReceived, StreamEnded

HOST = "visionedu.duckdns.org"
COUNT = 300
WORKERS = 12


def offset(index, mode):
    if mode == "burst":
        return 0
    # Empirical bound on this Wi-Fi path, including startup headroom.
    # Charge queueing time to the total, including the final launch at 1.55 s.
    return max(index * 0.0025, (index + 1 - 145) * 0.010)


def set_initial_rto(sock, ms):
    import ctypes
    import struct

    # mstcpip.h: SIO_TCP_INITIAL_RTO, TCP_INITIAL_RTO_PARAMETERS.
    # Keep the system's SYN retry count. This applies only to this socket.
    params = struct.pack("<HBx", ms, 0xFF)
    returned = ctypes.c_ulong()
    winsock = ctypes.windll.ws2_32
    if winsock.WSAIoctl(ctypes.c_size_t(sock.fileno()), 0x98000011, params, len(params),
                       None, 0, ctypes.byref(returned), None, None):
        raise ctypes.WinError(winsock.WSAGetLastError())


async def measure(index, mode, ip, context, start, connection, initial_rto):
    await asyncio.sleep(max(0, start + offset(index, mode) - time.perf_counter()))
    with socket.socket() as sock:
        sock.setblocking(False)
        if initial_rto == "spread":
            # Only unacknowledged SYNs get a different retry timer. Every
            # original connect still starts at the common burst barrier.
            # 113 is coprime with 300, so adjacent workers don't retry in lockstep.
            slot = index * 113 % COUNT
            set_initial_rto(sock, 300 + 10 * (slot * 130 // COUNT))
        elif initial_rto is not None:
            set_initial_rto(sock, initial_rto)
        launch = time.perf_counter() - start
        await asyncio.get_running_loop().sock_connect(sock, (ip, 443))
        tcp = time.perf_counter() - start
        reader, writer = await asyncio.open_connection(sock=sock, ssl=context, server_hostname=HOST)
        try:
            tls = time.perf_counter() - start
            session = writer.get_extra_info("ssl_object")
            if session.session_reused or session.selected_alpn_protocol() != "h2":
                raise RuntimeError("Expected fresh TLS with HTTP/2")
            writer.write(connection.data_to_send())
            status = None
            size = 0
            while chunk := await reader.read(65536):
                for event in connection.receive_data(chunk):
                    if isinstance(event, ResponseReceived):
                        status = dict(event.headers)[b":status"]
                    elif isinstance(event, DataReceived):
                        size += len(event.data)
                        connection.acknowledge_received_data(event.flow_controlled_length, event.stream_id)
                    elif isinstance(event, StreamEnded) and event.stream_id == 1:
                        if status != b"200" or not size:
                            raise RuntimeError(f"status={status}, bytes={size}")
                        return launch, tcp, tls, time.perf_counter() - start
                writer.write(connection.data_to_send())
            raise EOFError("Incomplete HTTP response")
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except OSError:
                pass


async def run_group(worker, mode, ip, ready, go, start, results, initial_rto):
    context = ssl.create_default_context()
    context.set_alpn_protocols(["h2"])
    clients = {}
    for index in range(worker, COUNT, WORKERS):
        conn = H2Connection()
        conn.initiate_connection()
        conn.send_headers(1, [(":method", "GET"), (":path", "/login"), (":scheme", "https"),
                              (":authority", HOST), ("accept-encoding", "gzip, br")], end_stream=True)
        clients[index] = conn
    ready.put(worker)
    if not go.wait(45):
        return
    rows = await asyncio.gather(*(
        asyncio.wait_for(measure(i, mode, ip, context, start.value, c, initial_rto), 15)
        for i, c in clients.items()
    ), return_exceptions=True)
    results.put([repr(row) if isinstance(row, BaseException) else row for row in rows])


def worker_main(*args):
    asyncio.run(run_group(*args))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["burst", "paced"])
    parser.add_argument("--chrome", action="store_true")
    timing = parser.add_mutually_exclusive_group()
    timing.add_argument("--initial-rto-ms", type=int, help="Windows only, per load socket (default: system)")
    timing.add_argument("--spread-retries", action="store_true", help="Windows only, vary SYN retry timers")
    args = parser.parse_args()
    if args.initial_rto_ms is not None:
        if sys.platform != "win32" or args.initial_rto_ms not in range(300, 3001, 10):
            parser.error("--initial-rto-ms requires Windows and 300..3000 ms in steps of 10")
        with socket.socket() as probe:
            set_initial_rto(probe, args.initial_rto_ms)
    if args.spread_retries:
        if sys.platform != "win32" or args.mode != "burst":
            parser.error("--spread-retries requires Windows burst mode")
        with socket.socket() as probe:
            set_initial_rto(probe, 300)
        args.initial_rto_ms = "spread"
    print("Initial RTO (ms)", "300..1590" if args.spread_retries else args.initial_rto_ms or "system")
    ip = socket.gethostbyname(HOST)
    ready, go, start, results = mp.Queue(), mp.Event(), mp.Value("d", 0), mp.Queue()
    with ExitStack() as stack:
        if args.chrome:
            from playwright.sync_api import sync_playwright
            pw = stack.enter_context(sync_playwright())
            browser = pw.chromium.launch(channel="chrome", headless=True)
            stack.callback(browser.close)
            page = browser.new_page()
            cdp = page.context.new_cdp_session(page)
            cdp.send("Network.enable")
            docs = []
            cdp.on("Network.responseReceived", lambda event: docs.append(event["response"])
                   if event["type"] == "Document" else None)
        group = []
        try:
            for i in range(WORKERS):
                p = mp.Process(target=worker_main, args=(i, args.mode, ip, ready, go, start, results,
                                                         args.initial_rto_ms))
                p.start()
                group.append(p)
            for _ in group:
                ready.get(timeout=30)
            start.value = time.perf_counter() + 0.3
            go.set()
            if args.chrome:
                time.sleep(max(0, start.value - time.perf_counter()))
                page.goto(f"https://{HOST}/login", wait_until="commit", timeout=15000)
                page.locator("input[type=password]").first.wait_for(timeout=15000)
                shown = time.perf_counter() - start.value
                page.locator("button[type=submit]:enabled").first.wait_for(timeout=15000)
                ready_at = time.perf_counter() - start.value
                page.wait_for_load_state(timeout=15000)
            data = [row for _ in group for row in results.get(timeout=20)]
        finally:
            for p in group:
                p.join(1)
                if p.is_alive():
                    p.terminate()
                    p.join()
        if args.chrome:
            print("Chrome status, protocol, reused, password visible ms", docs[-1]["status"],
                  docs[-1]["protocol"], docs[-1]["connectionReused"], round(shown * 1000))
            print("Chrome submit enabled ms", round(ready_at * 1000))
        errors = [r for r in data if isinstance(r, str)]
        rows = [r for r in data if not isinstance(r, str)]
        print(args.mode, "ok", len(rows), "errors", len(errors), errors[:2])
        print("ms from common start    p50   p95   max  under 2s")
        for name, times in zip(("launch", "TCP", "TLS", "HTML"), zip(*rows)):
            values = sorted(times)
            print(name.ljust(21), *(f"{values[math.ceil(q * len(values)) - 1]*1000:5.0f}"
                                     for q in (0.5, 0.95, 1)), sum(v < 2 for v in values))
        return 0 if len(rows) == COUNT and all(row[3] < 2 for row in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
