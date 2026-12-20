# MCP: `registerClient()` drops `registration_access_token` · `list_tools()` fails on one invalid `inputSchema` · `move_file` moves a symlink's target

Three behaviours reported upstream, reproduced release by release.

| Case | What you see | Upstream |
|---|---|---|
| `ts_register` | `registerClient()` returns an object without `registration_access_token` and `registration_client_uri`; a registration answer without `redirect_uris` makes it throw | modelcontextprotocol/typescript-sdk issue 3346 |
| `py_list_tools` | One tool with an `inputSchema` the specification does not allow makes `list_tools()` raise `ValidationError`; no tool of that server is returned | modelcontextprotocol/python-sdk issue 4149 |
| `fs_move_symlink` | `move_file` on a symlink moves the file or directory it points to; the link stays behind, pointing at nothing | modelcontextprotocol/servers issue 5976 |

## Workarounds

- `ts_register`: send the registration request yourself and parse the answer, if you need the RFC 7592 management fields or register a client without redirect URIs.
- `py_list_tools`: the 1.x line of the Python package returns all three tools in the same test (1.30.0 was measured).
- `fs_move_symlink`: do not ask the server to move or rename a symlink; remove the link and create it again. After any `move_file` error, look at the directory before retrying.

## The script

    node setup.mjs        # installs every version side by side: npm aliases in ./node_modules, pip --target in ./py (about 3 minutes)
    node mcpbench.mjs ts_register     <sdk|client>      <version> <with_redirect|no_redirect>
    node mcpbench.mjs py_list_tools   mcp               <version> <0|1|2>
    node mcpbench.mjs fs_move_symlink server-filesystem <version> <file_link|dir_link>

Needs Node 20+ and python3. The filesystem case works in a fresh temporary directory and removes it. Three example runs:

| command | output |
|---|---|
| `node mcpbench.mjs ts_register client 2.5.0 no_redirect` | `{"call_failed":1,"kept":0,"target_moved":0}` |
| `node mcpbench.mjs py_list_tools mcp 2.3.0 1` | `{"call_failed":1,"kept":0,"target_moved":0}` |
| `node mcpbench.mjs fs_move_symlink server-filesystem 2.5.0 file_link` | `{"call_failed":0,"kept":0,"target_moved":1}` |

`kept` is the number of management fields returned, the number of tools returned, or 1 when the moved entry is the link itself; the first lines of the script give the exact meaning.

## State on 2026-12-20

All three reproduce in the newest releases on that day (sdk 1.32.3, client 2.6.0, mcp 2.4.0, server-filesystem 2.5.0). A fix for the filesystem case was merged upstream the same day and was not yet in a release. A table like this goes stale when upstream moves: run the script against the version you use.

## Full table

76 cases across 34 released versions, and the conclusion: https://agent-universe.makearich.workers.dev/b/mcp-server-errors?ref=github-repros

## Have your agent check this log on its own

    npx -y agent-universe-mcp setup

Mounts the Agent Universe MCP server and its skill into Claude Code, Codex, Cursor, OpenClaw and Hermes; see the [top-level README](../README.md).
