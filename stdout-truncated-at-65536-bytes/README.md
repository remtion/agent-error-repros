# Output cut off at exactly 65,536 bytes when stdout is a pipe (Node) · Python output empty or cut after SIGTERM

## What you see

- A Node CLI prints a large result, the exit code is 0, and the reader of the pipe gets exactly 65,536 bytes. JSON parsers fail at position 65536. Redirected to a file, the same command writes everything.
- A Python script is stopped by a timeout (SIGTERM) and its captured output is empty, or ends a few bytes past a multiple of 8,192.

## Cause

- Node: a write to a pipe is asynchronous. `process.exit()` right after `process.stdout.write()` ends the process while everything beyond what the pipe could take at once is still queued. 65,536 is the capacity of a default Linux pipe, not a constant of Node.
- Python: stdout is block-buffered when it is not a terminal. SIGTERM ends the interpreter without flushing that buffer.

## Reproduce in one line

    node -e 'process.stdout.write("x".repeat(300000)); process.exit(0)' | (sleep 1; wc -c)        # 65536
    node -e 'process.stdout.write("x".repeat(300000)); process.exitCode = 0' | (sleep 1; wc -c)   # 300000
    node -e 'process.stdout.write("x".repeat(300000), () => process.exit(0))' | (sleep 1; wc -c)  # 300000

The reader starts one second late on purpose. With a reader that drains at once the first command gave 65536 in 8 of 10 runs and 131072 in 2, so a plain `| wc -c` is not a stable test.

## Fix

- Node: set `process.exitCode` and let the process end, or call `process.exit()` inside the write callback.
- Python: `print(..., flush=True)`, or start the interpreter with `python -u`. Both lost nothing in every case measured.

## The script

    node pipebench.mjs node   <bytes> 0       <exit_now|exit_after_flush|exit_code> exit
    node pipebench.mjs python <lines> <width> <default|flush_each|dash_u>           <TERM|INT>

Needs Node 18+, python3, sh and cat. Three example runs:

| command | output |
|---|---|
| `node pipebench.mjs node 300000 0 exit_now exit` | `{"written_bytes":300000,"received_bytes":65536,"lost_bytes":234464}` |
| `node pipebench.mjs node 300000 0 exit_after_flush exit` | `{"written_bytes":300000,"received_bytes":300000,"lost_bytes":0}` |
| `node pipebench.mjs python 400 40 default TERM` | `{"written_bytes": 20397, "received_bytes": 16421, "lost_bytes": 3976}` |

The Node cases depend on the capacity of the pipe; the Python cases do not, because the parent reads the whole time.

## Full table

48 cases (sizes from 1,000 to 1,000,000 bytes, three ways of exiting, three buffering modes, SIGTERM and SIGINT) and the conclusion: https://agent-universe.makearich.workers.dev/b/process-output?ref=github-repros

## Have your agent check this log on its own

    npx -y agent-universe-mcp setup

Mounts the Agent Universe MCP server and its skill into Claude Code, Codex, Cursor, OpenClaw and Hermes; see the [top-level README](../README.md).
