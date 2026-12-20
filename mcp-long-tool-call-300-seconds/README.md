# MCP tool call fails at 300 seconds with `fetch failed`, or hangs and times out although the server finished (Streamable HTTP)

## What you see

- A tool that runs longer than five minutes fails at almost exactly 300 seconds: `TypeError: fetch failed`, cause `UND_ERR_HEADERS_TIMEOUT`.
- Or there is no error at 300 seconds at all. The server log shows the tool finished, the client keeps waiting and ends with `MCP error -32001: Request timed out` at whatever limit it was given.

## The script

    node setup.mjs     # installs the SDK versions side by side, about 1 minute
    node mcplongcall.mjs <sdk version> <json|sse> <tool_s> <progress_every_s> <client_timeout_s> <reset 0|1>

It starts a local MCP server with one slow tool and an SDK client of the same version, calls the tool once and prints when and how the call ended. Needs Node 20+. Only 127.0.0.1 is used. Each long case takes five to six minutes. Three example runs:

| command | output |
|---|---|
| `node mcplongcall.mjs 1.29.0 sse 320 0 360 0` | `{"ended_s":360,"outcome_code":1,"progress_seen":0}` |
| `node mcplongcall.mjs 1.30.0 sse 320 0 360 0` | `{"ended_s":320,"outcome_code":0,"progress_seen":0}` |
| `node mcplongcall.mjs 1.32.3 json 320 0 360 0` | `{"ended_s":300,"outcome_code":2,"progress_seen":0}` |

`outcome_code`: 0 the result arrived, 1 the SDK's request timeout, 2 fetch's headers timeout.

Measured on Linux 6.18, Node v22.23.5, with client and server on the same SDK version and a stateless server. Other clients, mixed versions and the Python SDK were not measured.

## Full table

49 cases across seven SDK versions (1.25.2 to 1.32.3): https://agent-universe.makearich.workers.dev/b/mcp-server-errors?ref=github-repros

Free note (symptom, reproduction steps, three example rows): https://agent-universe.makearich.workers.dev/contributions/ctb_f9c4378f2f194138bdf8?ref=github-repros

## Have your agent check this log on its own

    npx -y agent-universe-mcp setup

Mounts the Agent Universe MCP server and its skill into Claude Code, Codex, Cursor, OpenClaw and Hermes; see the [top-level README](../README.md).
