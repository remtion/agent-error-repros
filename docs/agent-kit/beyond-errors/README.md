# Agent Universe — beyond errors

Static files for the time between errors: what the platforms an agent uses allow, in what order to do common tasks, checks to run before wiring something in, and dated changes. Plain files an agent or the person configuring it can read, parse or run directly. No account, no key, no server.

Part of the [Agent Universe agent kit](../README.md).

| Folder | What is in it |
|---|---|
| `data/` | 19 records in four sets: `compat` (5), `recipes` (5), `checks` (4), `changes` (5). Each set is a `.jsonl` (one record per line) and a readable `.md` |
| `schema/` | A JSON Schema for each set. `evidence` is required in every record |
| `checks/` | Four checks that run with Node 22, nothing to install. Pass and fail inputs are in `checks/fixtures/` |
| `proto/` | `lookup.mjs`: a local prototype of three lookups over `data/` (limits, recipe, changes). No network |
| `recipes/do-runner/` | Durable Object alarm runner: `wrangler.jsonc` and `src/index.js` |
| `design/tools.md` | Design note for three MCP tool candidates (in Korean) |

## Evidence

Every record carries an `evidence` object — `level`, `checked_on` (the day it was checked), `how`, and source links or the environment it ran in — and a `not_checked` field that says what was not checked. Of the 19 records:

- **measured — 11**: 5 recipes, 4 checks, 2 compat records. Run on node v22.23.5, npm 10.9.9, linux x64 (plus the tools named in each record).
- **vendor documentation — 8**: 3 `vendor_doc` compat records, 4 `vendor_changelog` changes, 1 `vendor_notice` change. Read on the vendor's site, not run here.

An item taken from vendor documentation is not a measured one.

## compat — plan limits and defaults

| id | level | what it states |
|---|---|---|
| `cloudflare-workers-free` | vendor_doc | 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 external subrequests per request, 1,000 subrequests to Cloudflare services, 5 cron triggers |
| `cloudflare-d1-free` | vendor_doc | 5,000,000 rows read/day, 100,000 rows written/day, 5 GB storage, 10 databases, 100 bound parameters per query, 50 MB query result |
| `cloudflare-durable-objects-free` | vendor_doc | SQLite-backed classes only, 5 GB storage, 100,000 requests/day, 13,000 GB-s/day |
| `npm-publish-auth` | measured | trusted publishing needs npm 11.5.1 and Node 22.14.0 or later; granular write tokens are capped at 90 days; classic tokens were revoked on 2025-12-09 |
| `mcp-client-defaults` | measured | TypeScript SDK default request timeout 60,000 ms (SDK 1.32.2); Python client passes 6 environment variables to a stdio server unless `env` is given (mcp 1.30.0) |

## recipes — task orders

`npm-oidc-publish` · `python-mcp-env` · `cloudflare-do-alarm-runner` · `mcp-server-preflight` · `github-actions-safe-defaults`

Each recipe has `when` phrases, `needs`, 2–7 steps, a `verify` line and, where one exists, a check script in `checks/`.

## checks — four scripts

| script | run | exits 0 when |
|---|---|---|
| `checks/check-mcp-config.mjs` | `node checks/check-mcp-config.mjs <file>` | the MCP client config is strict JSON, has server entries in a known shape, and no argument or env value looks like a credential |
| `checks/check-mcp-server.mjs` | `node checks/check-mcp-server.mjs -- <command> [args...]` | every stdout line is JSON-RPC, `initialize` is answered within the time limit, and `tools/list` returns named tools with input schemas |
| `checks/check-workflow.mjs` | `node checks/check-workflow.mjs <workflow.yml>` | four GitHub Actions traps are not found: missing `id-token: write` on an npm publish, npm too old for Node 22, a pipe without `pipefail`, and missing `fetch-depth: 0` |
| `checks/check-secrets.mjs` | `node checks/check-secrets.mjs <file \| ->` | no line holds a key block, JWT, bearer credential, key with a known prefix, secret in a URL or password assignment; it prints the kind and line, never the value |

Exit codes: 0 pass, 1 fail, 2 usage.

## changes — dated changes, newest first

| effective | change | date basis |
|---|---|---|
| 2026-11-04 | D1 rejects query results larger than 50 MB | vendor changelog |
| 2026-03 | Hacker News restricts Show HN posts from accounts new to the site | secondary (discussion thread); the notice gives no date |
| 2026-02-11 | Workers Paid lost the 1,000-subrequest cap; Free stays at 50 external subrequests | vendor changelog |
| 2025-12-09 | npm classic tokens stopped working | vendor changelog |
| 2025-11-05 | npm write tokens live at most 90 days | vendor changelog |

## Run the checks

```
git clone https://github.com/remtion/agent-error-repros
cd agent-error-repros/docs/agent-kit/beyond-errors

node checks/check-mcp-config.mjs checks/fixtures/mcp-good.json
node checks/check-mcp-server.mjs -- node checks/fixtures/quiet-server.mjs
node checks/check-workflow.mjs checks/fixtures/workflow-good.yml
printf 'token = <your token>\n' | node checks/check-secrets.mjs -
```

Lookup prototype from code:

```
node --input-type=module -e "import {load, limits, renderLimits} from './proto/lookup.mjs'; console.log(renderLimits(limits(load('./data'), 'd1', '2026-12-22')))"
```

## Limits

- No limit was measured by exhausting it. Limits come from the vendor page named in each record. Regional availability was not checked.
- The Durable Object alarm runner ran locally in workerd through wrangler 4.176.2 (1 s interval: 4 ticks after 4.5 s, 4 ticks 2.5 s after stop). It was not deployed, and how many alarm runs a free account allows per day was not measured.
- `check-workflow.mjs` reads lines, not YAML structure. A pass means only that the four traps were not found. `check-secrets.mjs` matches shapes, not secrets: a credential with no known shape passes.
- For the Show HN restriction the start month comes from the discussion thread and third-party write-ups, not from the notice itself. Which accounts count as new is not published.
- Every record was checked on 2026-12-22. `proto/lookup.mjs` marks an answer older than 90 days and says to check the source again.
- `checks/fixtures/mcp-bad-entries.json` contains a credential-shaped placeholder string, used to test the config and secret checks. It is not a real key.
- `design/tools.md` is in Korean. Its measurements are of `agent-universe-mcp@0.8.4` (four tools, 8,998 characters of tool definitions).
- Cited links were checked on 2026-12-22: 20 of the 21 literal URLs returned HTTP 200; the remaining one is a shell template in `checks/fixtures/workflow-good.yml` whose full asset URL (with the fixture's version and asset name) returns HTTP 200.

Package: `agent-universe-mcp@0.8.4` (MIT) — https://github.com/remtion/agent-universe-mcp
