#!/usr/bin/env python3
"""probe.py — one cell (LiteLLM target x scenario), local 127.0.0.1 mock only.

Environment:
  MATRIX_PARAM  scenario name (one of SCENARIOS)

Python 3.12, stdlib-only mock server (OpenAI Chat Completions wire shapes, same as the Node mock
server used by the Vercel/GenAI cases), LiteLLM from the packages the matrix engine installed into
./_deps (PYTHONPATH). Prints exactly one JSON object as the last line of stdout (the matrix-engine
cell contract).

Zero paid calls: the mock listens on 127.0.0.1 with an ephemeral port, api_key is "dummy-key", and
non-loopback connect/DNS is blocked inside this process.
"""

import contextlib
import http.server
import io
import json
import os
import socket
import sys
import threading
import time

os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
os.environ.setdefault("LITELLM_LOG", "ERROR")
os.environ.setdefault("LITELLM_DONT_SHOW_FEEDBACK_BOX", "True")

SCENARIOS = [
    "http_200_refusal",
    "empty_response",
    "stream_interrupted",
    "official_fallback",
    "usage_billing_fields",
    "rate_limit_429",
]
SUPPLEMENTARY = ["empty_body"]
REQUESTED_MODEL = "gpt-7.2"
SERVED_MODEL = "gpt-7.2-2026-11-01"
RETRY_AFTER_SECONDS = 1
CREATED = 1798000000  # fixed timestamp: output must be identical across repeated runs

# Hard 0-external-network guard: anything that is not loopback fails before leaving the process.
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _install_loopback_guard():
    orig_connect = socket.socket.connect

    def guarded_connect(self, address):
        host = address[0] if isinstance(address, tuple) else str(address)
        if isinstance(host, bytes):
            host = host.decode()
        if host not in _LOOPBACK_HOSTS:
            raise OSError(f"external network blocked by probe: {address}")
        return orig_connect(self, address)

    socket.socket.connect = guarded_connect

    orig_getaddrinfo = socket.getaddrinfo

    def guarded_getaddrinfo(host, *args, **kwargs):
        if isinstance(host, bytes):
            host = host.decode()
        if host is not None and host not in _LOOPBACK_HOSTS:
            raise OSError(f"external DNS blocked by probe: {host}")
        return orig_getaddrinfo(host, *args, **kwargs)

    socket.getaddrinfo = guarded_getaddrinfo


_install_loopback_guard()


def openai_usage(**overrides):
    base = {"prompt_tokens": 412, "completion_tokens": 0, "total_tokens": 412}
    base.update(overrides)
    return base


def openai_completion(cid, choices, usage, model=REQUESTED_MODEL, system_fingerprint=None):
    body = {
        "id": cid,
        "object": "chat.completion",
        "created": CREATED,
        "model": model,
        "choices": choices,
        "usage": usage,
    }
    if system_fingerprint:
        body["system_fingerprint"] = system_fingerprint
    return body


def response_body(scenario):
    if scenario == "http_200_refusal":
        return openai_completion(
            "chatcmpl_mock_refusal",
            [
                {
                    "index": 0,
                    "message": {
                        "role": "assistant",
                        "content": None,
                        "refusal": "I'm sorry, I can't help with that request.",
                    },
                    "logprobs": None,
                    "finish_reason": "stop",
                }
            ],
            openai_usage(),
        )
    if scenario == "empty_response":
        return openai_completion("chatcmpl_mock_empty", [], openai_usage(prompt_tokens=128, total_tokens=128))
    if scenario == "official_fallback":
        return openai_completion(
            "chatcmpl_mock_fallback",
            [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": "Fallback answer."},
                    "logprobs": None,
                    "finish_reason": "stop",
                }
            ],
            openai_usage(prompt_tokens=610, completion_tokens=32, total_tokens=642),
            model=SERVED_MODEL,
            system_fingerprint="fp_mock_fallback",
        )
    if scenario == "usage_billing_fields":
        return openai_completion(
            "chatcmpl_mock_usage",
            [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": "Billing fields test."},
                    "logprobs": None,
                    "finish_reason": "stop",
                }
            ],
            {
                "prompt_tokens": 1100,
                "completion_tokens": 50,
                "total_tokens": 1150,
                "prompt_tokens_details": {
                    "cached_tokens": 800,
                    "cache_write_tokens": 200,
                    "audio_tokens": 0,
                    "image_tokens": 0,
                },
                "completion_tokens_details": {
                    "reasoning_tokens": 10,
                    "audio_tokens": 0,
                    "accepted_prediction_tokens": 0,
                    "rejected_prediction_tokens": 0,
                    "text_tokens": 40,
                },
            },
        )
    raise ValueError(f"no body for {scenario}")


def stream_frames():
    def chunk(delta):
        payload = {
            "id": "chatcmpl_mock_stream",
            "object": "chat.completion.chunk",
            "created": CREATED,
            "model": REQUESTED_MODEL,
            "choices": [{"index": 0, "delta": delta, "finish_reason": None, "logprobs": None}],
            "usage": None,
        }
        return f"data: {json.dumps(payload)}\n\n"

    return [chunk({"role": "assistant", "content": ""}), chunk({"content": "Hello, "})]


class MockServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, scenario):
        self.scenario = scenario
        # headers: per-request headers (lower-cased, auth redacted) so a probe can attribute each request to a layer
        self.stats = {"requests": 0, "times": [], "statuses": [], "paths": [], "headers": []}
        super().__init__(("127.0.0.1", 0), MockHandler)


class MockHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _record(self):
        st = self.server.stats
        st["requests"] += 1
        st["times"].append(time.time() * 1000.0)
        st["paths"].append(self.path)
        hdrs = {}
        for k, v in self.headers.items():
            lk = k.lower()
            if lk in ("authorization", "x-api-key", "x-goog-api-key"):
                hdrs[lk] = "<redacted>"
            else:
                hdrs[lk] = v
        st["headers"].append(hdrs)
        length = int(self.headers.get("content-length") or 0)
        if length:
            self.rfile.read(length)

    def _send_json(self, status, obj, headers=None, raw_body=None):
        body = raw_body if raw_body is not None else json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Request-Id", "req_mock")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Connection", "close")
        self.end_headers()
        if body:
            self.wfile.write(body)
        self.close_connection = True

    def do_POST(self):
        self._record()
        st = self.server.stats
        scenario = self.server.scenario

        if scenario == "rate_limit_429":
            st["statuses"].append(429)
            self._send_json(
                429,
                {"error": {"message": "Rate limit reached for requests", "type": "requests", "param": None, "code": "rate_limit_exceeded"}},
                headers={
                    "retry-after": str(RETRY_AFTER_SECONDS),
                    "retry-after-ms": str(RETRY_AFTER_SECONDS * 1000),
                },
            )
            return

        if scenario == "empty_body":
            st["statuses"].append(200)
            self._send_json(200, None, raw_body=b"")
            return

        if scenario == "stream_interrupted":
            st["statuses"].append(200)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Request-Id", "req_mock_stream")
            self.send_header("Connection", "close")
            self.end_headers()
            for frame in stream_frames():
                data = frame.encode("utf-8")
                self.wfile.write(("%x\r\n" % len(data)).encode("ascii") + data + b"\r\n")
                self.wfile.flush()
                time.sleep(0.04)
            # Abrupt close mid-stream: no terminal chunk, no [DONE] sentinel, no final 0-length chunk.
            self.close_connection = True
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                self.connection.close()
            except OSError:
                pass
            return

        st["statuses"].append(200)
        self._send_json(200, response_body(scenario))


def retry_ledger(stats):
    """Deterministic fingerprint of who sent each HTTP request, derived from the mock server's ledger.

    retry_count_header_seq: x-stainless-retry-count per request ("-" when absent), None when no request sent it.
    retry_groups: consecutive requests that share one SDK retry loop (a group starts at retry-count 0 and
      counts up 0,1,2...; a fresh call resets to 0 and starts a new group), e.g. "3+1+1".
    """
    times = stats["times"]
    gaps = [times[i + 1] - times[i] for i in range(len(times) - 1)]
    seq = [h.get("x-stainless-retry-count") for h in stats["headers"]]
    present = any(s is not None for s in seq)
    header_seq = None
    groups = None
    if present:
        header_seq = ",".join(s if s is not None else "-" for s in seq)
        g = []
        prev = None
        for s in seq:
            if s is None:
                continue
            n = int(s)
            if n == 0 or prev is None or n != prev + 1:
                g.append(1)
            else:
                g[-1] += 1
            prev = n
        groups = "+".join(str(x) for x in g)
    return {
        "gaps_ge_900ms": [x >= 900 for x in gaps],
        "waited_ge_900ms": (all(x >= 900 for x in gaps) if gaps else None),
        "retry_count_header_seq": header_seq,
        "retry_groups": groups,
    }


def err_info(e):
    if e is None:
        return {"error": None, "error_status": None, "error_code": None, "error_cause": None}
    status = getattr(e, "status_code", None)
    code = getattr(e, "code", None)
    return {
        "error": type(e).__name__,
        "error_status": status,
        "error_code": str(code) if code is not None else None,
        "error_cause": None,
    }


def main():
    scenario = os.environ.get("MATRIX_PARAM")
    if scenario not in SCENARIOS + SUPPLEMENTARY:
        raise SystemExit(f"unknown scenario: {scenario}")

    srv = MockServer(scenario)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"

    import importlib.metadata as md

    litellm_version = md.version("litellm")
    openai_version = md.version("openai")

    import litellm

    litellm.suppress_debug_info = True
    try:
        litellm.set_verbose = False
    except Exception:
        pass

    cell = {"target": f"litellm@{litellm_version} (openai@{openai_version})", "scenario": scenario}
    thrown = None
    signal = {}
    usage = {}
    partial = ""
    chunks = 0
    terminal = False

    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        try:
            if scenario == "stream_interrupted":
                stream = litellm.completion(
                    model="openai/gpt-7.2",
                    api_base=url,
                    api_key="dummy-key",
                    messages=[{"role": "user", "content": "hi"}],
                    num_retries=2,
                    stream=True,
                )
                for ch in stream:
                    chunks += 1
                    try:
                        c0 = ch.choices[0]
                        delta = c0.delta
                        if delta is not None and getattr(delta, "content", None):
                            partial += delta.content
                        if c0.finish_reason:
                            terminal = True
                    except Exception:
                        pass
            else:
                r = litellm.completion(
                    model="openai/gpt-7.2",
                    api_base=url,
                    api_key="dummy-key",
                    messages=[{"role": "user", "content": "hi"}],
                    num_retries=2,
                )
                choices = r.choices or []
                c0 = choices[0] if choices else None
                msg = c0.message if c0 is not None else None
                msg_dump = msg.model_dump() if msg is not None and hasattr(msg, "model_dump") else {}
                u = r.usage.model_dump() if hasattr(r.usage, "model_dump") else {}
                ptd = u.get("prompt_tokens_details") or {}
                ctd = u.get("completion_tokens_details") or {}
                usage = {
                    "usage_in": u.get("prompt_tokens"),
                    "usage_out": u.get("completion_tokens"),
                    "usage_total": u.get("total_tokens"),
                    "usage_cache_read": ptd.get("cached_tokens"),
                    "usage_cache_write": ptd.get("cache_write_tokens"),
                    "usage_reasoning": ctd.get("reasoning_tokens"),
                }
                finish = c0.finish_reason if c0 is not None else None
                content = msg_dump.get("content") if msg is not None else None
                text_len = len(content) if isinstance(content, str) else 0
                refusal = msg_dump.get("refusal") if msg is not None else None

                if scenario == "http_200_refusal":
                    signal = {
                        "finish_reason": finish,
                        "choices": len(choices),
                        "refusal_field_exists": "refusal" in msg_dump,
                        "refusal_present": bool(refusal),
                        "content_is_null": content is None,
                        "text_len": text_len,
                        "usage_in": usage["usage_in"],
                        "usage_out": usage["usage_out"],
                    }
                elif scenario == "empty_response":
                    signal = {
                        "finish_reason": finish,
                        "choices": len(choices),
                        "text_len": text_len,
                        "usage_in": usage["usage_in"],
                        "usage_out": usage["usage_out"],
                        "usage_total": usage["usage_total"],
                    }
                elif scenario == "official_fallback":
                    hidden = getattr(r, "_hidden_params", {}) or {}
                    signal = {
                        "finish_reason": finish,
                        "choices": len(choices),
                        "model": r.model,
                        "served_model_preserved": r.model == SERVED_MODEL,
                        "provider_response_model": hidden.get("provider_response_model"),
                        "text_len": text_len,
                    }
                elif scenario == "usage_billing_fields":
                    signal = {
                        "finish_reason": finish,
                        "choices": len(choices),
                        "model": r.model,
                        "text_len": text_len,
                        **usage,
                    }
        except Exception as e:  # noqa: BLE001
            thrown = e

    if scenario == "stream_interrupted":
        # keep the stream's partial signal; the error itself is in the top-level fields
        signal = {"partial_len": len(partial), "chunks": chunks, "terminal_event": terminal}

    if scenario == "rate_limit_429":
        ledger = retry_ledger(srv.stats)
        signal = {"retry_after_seconds": RETRY_AFTER_SECONDS, **ledger}
        if os.environ.get("AU_DIAG") == "1":
            t = srv.stats["times"]
            signal["retry_gaps_ms"] = [round(t[i + 1] - t[i]) for i in range(len(t) - 1)]

    if scenario == "empty_body":
        signal = {}

    srv.shutdown()
    srv.server_close()

    ei = err_info(thrown)
    cell["throws"] = thrown is not None
    cell["error"] = ei["error"]
    cell["error_status"] = ei["error_status"]
    cell["error_code"] = None
    cell["silent_success"] = None if scenario == "usage_billing_fields" else (thrown is None)
    cell["http"] = srv.stats["statuses"][0] if srv.stats["statuses"] else None
    cell["requests"] = srv.stats["requests"]
    cell["signal"] = signal

    sys.stdout.write(json.dumps(cell, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
