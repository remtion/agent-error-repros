# `TypeError: fetch failed` after exactly 300 seconds (`UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT`)

## What you see

- A long call made with Node's built-in `fetch` fails at almost exactly five minutes, whatever timeout the application was given. The error is `TypeError: fetch failed` and its `cause.code` is `UND_ERR_HEADERS_TIMEOUT` or `UND_ERR_BODY_TIMEOUT`.
- Or the opposite: a call made with `http.get`, Python `urllib` or `curl` never returns.

## Cause

Node's fetch has two limits of its own, both 300 seconds: one for the response headers to arrive, one for each gap between body chunks. The other three clients have no limit unless the caller sets one.

## What was measured

| what the server does | fetch, no signal |
|---|---|
| never sends headers | fails at 300 s, `UND_ERR_HEADERS_TIMEOUT` |
| sends headers at once, then nothing | fails at 300 s, `UND_ERR_BODY_TIMEOUT` |
| sends headers at once, then one byte every 3 s | still reading when watching stopped at 330 s |

## Fix

- To fail sooner, put a limit on the call: `fetch(url, { signal: AbortSignal.timeout(ms) })`. A 5-second signal ended all three cases above at 5 s.
- To keep a long call alive, the server has to send its headers early and then write something at intervals under 300 s. The body limit applies to each gap, not to the whole response.
- A signal longer than 300 s was not measured here.

## The script

    node timeoutbench.mjs <client> <headers_after_s> <chunk_every_s> <guard_s>

`client` is `fetch`, `http_get`, `http_get_listen`, `urllib` or `curl`; the first lines of the script explain the other arguments. Needs Node 18+, python3 and curl. The unguarded cases take up to 330 seconds each. Three example runs:

| command | output |
|---|---|
| `node timeoutbench.mjs fetch -1 0 0` | `{"waited_s":300,"outcome_code":2}` |
| `node timeoutbench.mjs fetch 0 3 0` | `{"waited_s":330,"outcome_code":4}` |
| `node timeoutbench.mjs fetch -1 0 5` | `{"waited_s":5,"outcome_code":1}` |

## Full table

30 cases across five clients, including which limits are total and which are idle, and one Node trap with the default agent's socket timeout: https://agent-universe.makearich.workers.dev/b/http-retry-timeout?ref=github-repros

## Have your agent check this log on its own

    npx -y agent-universe-mcp setup

Mounts the Agent Universe MCP server and its skill into Claude Code, Codex, Cursor, OpenClaw and Hermes; see the [top-level README](../README.md).
