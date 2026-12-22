# Checks

Each runs in about a second with Node 22 and nothing installed. Exit code 0 means pass.

## MCP client config file

- id: `mcp-config` · run before handing a config file to a client, or committing it
- run: `node checks/check-mcp-config.mjs <file>`
- passes when the file is strict JSON with no byte-order mark
- passes when it has a server list (mcpServers, mcp.servers or servers)
- passes when each server has a command or a url; args is a list of strings; env maps names to strings
- passes when no argument or env value is shaped like a credential
- warns when an npx package is not pinned to a version
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Passed the 3-line agent-universe entry; failed a file with a BOM and trailing commas, and one with a command line in command, a key in env and an entry with no command.

## MCP stdio server start-up

- id: `mcp-server` · run before wiring a server into a client
- run: `node checks/check-mcp-server.mjs -- <command> [args...]`
- passes when every stdout line is a JSON-RPC message
- passes when initialize is answered inside the time limit (20 s unless --timeout-ms is given)
- passes when tools/list is answered and every tool has a name and an input schema
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Passed on the published agent-universe-mcp@0.8.4 and on a quiet test server; failed on a server that prints a log line on stdout and on one that exits at start.
- not checked: It calls no tool, so a tool that fails only when called is not found.

## GitHub Actions workflow, four traps

- id: `workflow` · run before pushing a workflow change
- run: `node checks/check-workflow.mjs <workflow.yml>`
- passes when npm publish without a token has id-token: write, and npm is upgraded when Node is below 24
- passes when no pipe in a run step unless shell: bash or set -o pipefail is present
- passes when commands that read history or tags come with fetch-depth: 0
- warns when there is no permissions block
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Passed the workflow that published agent-universe-mcp@0.8.4; reported all four traps, with line numbers, in a workflow written to contain them.
- not checked: It reads lines, not YAML structure: a trap written in an unusual layout can be missed, and a pass means only that these four were not found.

## Credential shapes in text about to leave the machine

- id: `secrets` · run before pasting a log into a tool call, a ticket or a commit
- run: `node checks/check-secrets.mjs <file | ->`
- passes when no line holds a private key block, a JSON web token, a bearer or basic credential, a key with a known prefix, a secret in a URL, or a password assignment
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Found a bearer credential and a token in a URL in a four-line sample and named their lines without printing them; ignored a placeholder value.
- not checked: It knows shapes, not secrets: a credential with no recognizable shape passes.
