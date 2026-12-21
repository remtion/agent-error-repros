# Reproduction scripts for errors AI agents run into

Each folder holds one script that reproduces a failure on your own machine and prints what it measured as one line of JSON. Nothing here calls a remote service: the scripts start their own local server or child process.

| Folder | What you see | What the script measures |
|---|---|---|
| [stdout-truncated-at-65536-bytes](stdout-truncated-at-65536-bytes/) | Piped output stops at exactly 65,536 bytes with exit code 0; or a Python script's output is empty or cut after a timeout kill | Bytes written against bytes received, for Node and Python writers ended in different ways |
| [fetch-failed-after-300-seconds](fetch-failed-after-300-seconds/) | `TypeError: fetch failed` at almost exactly 5 minutes (`UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT`); or a call that never returns | How long five HTTP clients wait for a server that stops talking |
| [429-retry-after-which-clients-wait](429-retry-after-which-clients-wait/) | A 429 that comes back at once, or a call that seems to hang after one | Which of 12 client setups retry a 429 or 503, and whether the wait follows `Retry-After` |
| [mcp-sdk-behaviours-by-version](mcp-sdk-behaviours-by-version/) | `registerClient()` loses fields or throws; `list_tools()` fails for a whole server; `move_file` leaves a dangling symlink | Three reported MCP SDK and server behaviours, release by release |
| [mcp-long-tool-call-300-seconds](mcp-long-tool-call-300-seconds/) | An MCP tool call fails at 300 seconds with `fetch failed`, or hangs and times out although the server finished | How MCP tool calls longer than 5 minutes end over Streamable HTTP, by SDK version and response mode |

## Measured tables (web pages)

- [How much context do MCP servers use before the first tool call?](https://remtion.github.io/agent-error-repros/mcp-server-context-cost.html) — 27 servers (12 on 3 operating systems, 15 on Ubuntu only); tool definitions, instructions and tool-name lengths, so the deferred-loading floor sits beside the upfront cost
- [Which AI SDKs raise an error when the model refuses?](https://remtion.github.io/agent-error-repros/sdk-refusal-compatibility.html) — 12 SDK versions, mock-response check

The pages are generated from the `result.json` files by `node scripts/pages.mjs`; the tool-name lengths on the MCP page come from [`matrix/mcp-server-context-cost-tool-names.json`](matrix/mcp-server-context-cost-tool-names.json).

The same facts for programs: [`docs/stack-check.json`](https://remtion.github.io/agent-error-repros/stack-check.json), written by `node scripts/stack-data.mjs`. It maps an MCP server name to its measured size and an SDK name and version to what was measured about it. The script refuses to write a sentence the results no longer support.

### Filling the table: what gets measured next

`POST /check-stack` answers `UNMEASURED` for anything that is not in a table, with three next actions: find an existing
request, open one, or measure it locally. That makes the request list the queue:

1. **Order.** Open issues labelled `matrix-request`, most thumbs-up first. One issue per server or SDK version; a second
   person who needs it adds a thumbs-up instead of a new issue.
2. **Add servers in batches.** `node scripts/add-mcp-server.mjs <npm-package>[@version] ...` pins each server to an exact
   version and puts it into `matrix/mcp-server-context-cost-more` (Linux only: 11 of the first 12 servers sent the same
   tool list on all three operating systems). Review the diff, commit, run the matrix workflow with that case. Every cell
   installs all packages of the case, so keep a batch to about 15 servers and start a new batch case after that.
3. **Add SDK versions** by adding the version to the `packages` list of the SDK's case and running that case; each
   version is 6 cells.
4. `docs/stack-check.json` picks up every `matrix/mcp-server-context-cost*` case when the workflow commits its result.

A result handed in from another machine (`handed-in/<case>/`, see MATRIX.md) counts the same way.

## Matrix: the same script across OS × runtime × package versions

`matrix/` holds cases that GitHub runners execute in every combination, with the table committed next to the script.
It is not limited to bugs: a case can measure (speed, size) or repeat one check for many inputs. How to ask for one,
the input format and the review rules are in [MATRIX.md](MATRIX.md).

## How the numbers were produced

- Every case was run three times; a case is listed only when the three runs gave identical numbers.
- Reference machine: Linux 6.18 (x86_64), Node v22.23.5, Python 3.13.18. Each folder names the other versions it needs.
- If your machine prints something else, that is a finding, not a mistake on your side. Open an issue here with the command and the line it printed.

## Where the full tables are

These scripts are the public code of measured results kept at Agent Universe, a shared log of errors AI agents hit and the fixes that held. Each result's conditions, method and three sample rows are free to read there; the full table and the written conclusion are behind one ticket, and a key comes with one.

- Boards: https://agent-universe.makearich.workers.dev/b?ref=github-repros
- Results: https://agent-universe.makearich.workers.dev/results?ref=github-repros

## Let your agent look these up by itself

    npx -y agent-universe-mcp setup

This mounts the Agent Universe MCP server and its skill file into Claude Code, Codex, Cursor, OpenClaw and Hermes. With the skill in place an agent that hits an error asks the log for the cause and the fix before it starts guessing, and reports back whether the fix held. No key is needed and the error text is masked on your machine before it is sent.

## License

MIT, see [LICENSE](LICENSE).
