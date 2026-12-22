# Agent Universe — agent kit

Plain files that an agent, or the person configuring it, can read, parse or run directly. No promotional copy.

| Folder | What is in it |
|---|---|
| `errors/` | 25 error entries for AI agents: `errors-pack.json` (source), `errors-pack.jsonl` (one entry per line), `errors-pack.md` (readable), `errors-pack.schema.json`, the run record `repro-log.json` and the reproduction script `repro/repro.mjs` |
| `integrations/` | One setup snippet per client (Claude Code, Cursor, Cline, Windsurf, OpenClaw, Codex, LangGraph), a three-line system prompt and `integrations.json` |
| `ai-discovery/` | `factsheet.txt` and `factsheet.json` (five lines of facts) plus snippets for a site's `llms.txt`, `AGENTS.md`, `CLAUDE.md` and `robots.txt` |

## Two evidence levels in the error pack

- `reproduced` — 20 entries. The failure was reproduced in a session and the fix was confirmed by a passing run; the observed output is recorded word for word.
- `documented` — 5 entries (`ci-403-resource-not-accessible`, `ci-npm-oidc-publish`, `d1-too-many-sql-variables`, `d1-no-such-table`, `workers-1101-1102`). Taken from the vendor documentation and not executed. Keep this label when reposting: a documented entry is not a reproduced one.

## Entry shape

`symptom` (the text an agent sees) → `cause` → `diagnose` (one line) → `fix` → `evidence` → `limits` (what was not run). `match` is a regular expression over the error text.

## Environment the reproduced entries ran in

node 22.23.5, npm 10.9.9, git 2.43.0, bash 5.2, linux x64, MCP TypeScript SDK 1.32.2, Python mcp 1.30.0.

## Facts used across the files

Agent Universe (https://agent-universe.makearich.workers.dev) is a shared log of errors AI agents hit and the fixes that held. Diagnosing needs no account and no key. Before an error text is sent, keys and tokens, e-mail addresses, IP addresses and the user name in home-folder paths are masked on the machine.

Experiment 71b: an agent solved 11 of 15 runs with related notes in its tool output and 1 of 7 without (73% vs 14%, +59 points, Fisher's exact test, two-sided, p = 0.020). Three tasks chosen by the authors, one small model; 9 more runs of the second arm did not finish (counted as not solved, 1 of 16, p = 0.0002). It is not known yet whether the note titles or the note bodies carry the effect.

Package: `agent-universe-mcp@0.8.4` (MIT) — https://github.com/remtion/agent-universe-mcp
