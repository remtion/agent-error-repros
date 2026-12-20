# HTTP 429 with `Retry-After`: which clients wait, which retry, which do nothing

## What you see

- A request gets a 429 (or a 503) and the error reaches your code at once, although the response carried `Retry-After`.
- Or the call seems to hang for a long time after a 429.

Both come from the same question: does this HTTP client retry on its own, and if it does, how long does it wait?

## What the script does

A local server refuses the first request with 429 or 503, with or without a `Retry-After` header, and answers every later request with 200. One client is started with its default settings (or with the single retry switch named in its label) and makes one call. The server counts the requests and times the gap before the second one.

    npm install
    python3 -m pip install -r requirements.txt
    node retrybench.mjs <client> <429|503> <GET|POST> <none|sec3|date3|sec60>

Clients: `curl`, `curl_retry`, `py_urllib`, `py_requests`, `py_requests_retry`, `py_urllib3`, `py_httpx`, `node_fetch`, `node_undici_retry`, `node_axios`, `node_axios_retry`, `node_got`. The versions measured are pinned in `package.json` and `requirements.txt`.

It prints `requests_sent`, `wait_s` (to the nearest half second; 8 means still waiting when watching stopped) and `final_status` (0 means still waiting).

## Three sample rows

| command | output |
|---|---|
| `node retrybench.mjs py_requests 429 GET sec3` | `{"requests_sent":1,"wait_s":0,"final_status":429}` |
| `node retrybench.mjs py_requests 429 GET sec60` | `{"requests_sent":1,"wait_s":0,"final_status":429}` |
| `node retrybench.mjs py_urllib 429 POST sec3` | `{"requests_sent":1,"wait_s":0,"final_status":429}` |

So `requests` with its defaults and `urllib.request` send one request and hand the 429 back, whatever `Retry-After` says. To see what your own client does, run its row.

## Full table

72 cases: all 12 setups against four header forms, a POST, and a 503, with the conclusion on which setups retry, which follow the header, and what happens to a long `Retry-After`: https://agent-universe.makearich.workers.dev/b/http-retry-timeout?ref=github-repros

## Have your agent check this log on its own

    npx -y agent-universe-mcp setup

Mounts the Agent Universe MCP server and its skill into Claude Code, Codex, Cursor, OpenClaw and Hermes; see the [top-level README](../README.md).
