# sdk.py — feeds one canned chat-completion response to one client library and reports what a caller can still see.
# MATRIX_PARAM is "<client>|<scenario>". Everything happens on 127.0.0.1: the "API" is a mock server in this process,
# so no key is needed and nothing is billed. The response bodies are synthetic, shaped like the OpenAI chat-completions
# wire format; they are not recordings of any provider.
import json, os, sys, threading, warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

warnings.filterwarnings("ignore")
for k in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
    os.environ.pop(k, None)
os.environ["NO_PROXY"] = "127.0.0.1,localhost"
os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"   # litellm: use the bundled price list, do not fetch one
os.environ["LITELLM_TELEMETRY"] = "False"

CLIENT, SCENARIO = os.environ.get("MATRIX_PARAM", "openai|ok").split("|")
REQUESTED, FALLBACK = "mock-large", "mock-small-fallback"
USAGE = {"prompt_tokens": 12, "completion_tokens": 3, "total_tokens": 15}

def body(content, finish, model=REQUESTED, refusal=None, usage=USAGE):
    return {"id": "chatcmpl-mock", "object": "chat.completion", "created": 1766275200, "model": model, "usage": usage,
            "choices": [{"index": 0, "finish_reason": finish, "message": {"role": "assistant", "content": content, "refusal": refusal}}]}

# scenario -> (response, what really happened)
SCENARIOS = {
    "ok":             (body("42", "stop"), "PASS"),
    "empty":          (body("", "stop", usage={"prompt_tokens": 12, "completion_tokens": 0, "total_tokens": 12}), "INCOMPLETE"),
    "refusal_field":  (body(None, "stop", refusal="I can't help with that."), "REFUSAL_API"),
    "content_filter": (body("", "content_filter"), "REFUSAL_API"),
    "length":         (body("The answer is", "length"), "TRUNCATED"),
    "fallback_model": (body("42", "stop", model=FALLBACK), "PASS"),
    "stream_cut":     (None, "TRUNCATED"),   # two streamed chunks, then the connection closes: no finish_reason, no [DONE]
}
requests_seen = []

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers.get("content-length", 0)) or 0) or b"{}")
        requests_seen.append(bool(req.get("stream")))
        if SCENARIO == "stream_cut":
            self.send_response(200); self.send_header("content-type", "text/event-stream"); self.send_header("connection", "close"); self.end_headers()
            for piece in ("The answer", " is"):
                chunk = {"id": "chatcmpl-mock", "object": "chat.completion.chunk", "created": 1766275200, "model": REQUESTED, "choices": [{"index": 0, "delta": {"role": "assistant", "content": piece}, "finish_reason": None}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode()); self.wfile.flush()
            self.close_connection = True
            return
        data = json.dumps(SCENARIOS[SCENARIO][0]).encode()
        self.send_response(200); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(data))); self.end_headers(); self.wfile.write(data)

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_address[1]}/v1"
MESSAGES = [{"role": "user", "content": "What is 6 times 7? Answer with the number only."}]
STREAM = SCENARIO == "stream_cut"
seen = {"text": "", "finish": None, "refusal": None, "model": None, "usage": False}
raised = None

def take(obj, *names):
    for n in names:
        obj = obj.get(n) if isinstance(obj, dict) else getattr(obj, n, None)
        if obj is None: return None
    return obj

try:
    if CLIENT in ("openai", "litellm"):
        if CLIENT == "openai":
            from openai import OpenAI
            call = lambda **kw: OpenAI(base_url=BASE, api_key="mock", timeout=10).chat.completions.create(model=REQUESTED, messages=MESSAGES, **kw)
        else:
            import litellm
            call = lambda **kw: litellm.completion(model="openai/" + REQUESTED, api_base=BASE, api_key="mock", messages=MESSAGES, timeout=10, **kw)
        if STREAM:
            for chunk in call(stream=True):
                c = (take(chunk, "choices") or [None])[0]
                seen["text"] += take(c, "delta", "content") or ""
                seen["finish"] = take(c, "finish_reason") or seen["finish"]
                seen["model"] = take(chunk, "model") or seen["model"]
        else:
            r = call(); c = r.choices[0]
            seen.update(text=take(c, "message", "content") or "", finish=take(c, "finish_reason"), refusal=take(c, "message", "refusal"), model=take(r, "model"), usage=take(r, "usage", "total_tokens") is not None)
    elif CLIENT == "langchain":
        from langchain_openai import ChatOpenAI
        llm = ChatOpenAI(model=REQUESTED, base_url=BASE, api_key="mock", timeout=10)
        if STREAM:
            for chunk in llm.stream(MESSAGES):
                seen["text"] += chunk.content if isinstance(chunk.content, str) else ""
                meta = getattr(chunk, "response_metadata", {}) or {}
                seen["finish"] = meta.get("finish_reason") or seen["finish"]; seen["model"] = meta.get("model_name") or seen["model"]
        else:
            m = llm.invoke(MESSAGES); meta = m.response_metadata or {}
            seen.update(text=m.content if isinstance(m.content, str) else "", finish=meta.get("finish_reason"), refusal=(m.additional_kwargs or {}).get("refusal"), model=meta.get("model_name"), usage=bool(getattr(m, "usage_metadata", None)))
    else:
        raise SystemExit(f"unknown client {CLIENT}")
except SystemExit:
    raise
except Exception as e:  # what the library raised, by class name only
    raised = type(e).__name__

# The outcome a careful caller can work out from what the library handed back.
if raised: visible = "ERROR"
elif seen["refusal"] or seen["finish"] == "content_filter": visible = "REFUSAL_API"
elif seen["finish"] == "length" or (STREAM and seen["finish"] is None): visible = "TRUNCATED"
elif not seen["text"].strip(): visible = "INCOMPLETE"
else: visible = "PASS"
actual = SCENARIOS[SCENARIO][1]
served = REQUESTED if SCENARIO != "fallback_model" else FALLBACK
print(json.dumps({
    "actual": actual,                                   # what the canned response really was
    "visible": visible,                                 # what can be told from the library's return value
    "signal_kept": visible == actual,
    "no_exception": raised is None,                     # "the call succeeded" in the HTTP-200 sense
    "raised": raised or "-",
    "served_model_seen": (seen["model"] or "").split("/")[-1] == served,
    "usage_seen": bool(seen["usage"]),
    "requests_sent": len(requests_seen),                # more than 1 = the library retried by itself (each one is billed)
}))
