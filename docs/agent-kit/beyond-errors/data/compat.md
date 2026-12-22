# Limits and plan facts

Each table is what the vendor's page said on the day given; nothing here was estimated.

## Cloudflare Workers — Workers Free

- id: `cloudflare-workers-free` · free: yes with limits · as of 2026-12-22

| limit | value | unit |
|---|---|---|
| requests | 100000 | per day |
| cpu_time | 10 | ms per invocation |
| memory | 128 | MB |
| subrequests_external | 50 | per request |
| subrequests_to_cloudflare_services | 1000 | per request |
| cron_triggers | 5 | per account |

- The 10 ms is CPU time, not elapsed time: waiting on a fetch or a database does not count.
- Going over the CPU or memory limit returns error 1102 to the caller.
- evidence: vendor doc, checked 2026-12-22 — Read the limits table and the subrequest changelog entry. Sources: https://developers.cloudflare.com/workers/platform/limits/ https://developers.cloudflare.com/changelog/2026-02-11-subrequests-limit
- not checked: Regional availability was not checked. No limit was measured by exhausting it.

## Cloudflare D1 — Workers Free

- id: `cloudflare-d1-free` · free: yes with limits · as of 2026-12-22

| limit | value | unit |
|---|---|---|
| rows_read | 5000000 | per day |
| rows_written | 100000 | per day |
| storage_total | 5 | GB per account |
| databases | 10 | per account |
| database_size | 500 | MB per database |
| bound_parameters | 100 | per query |
| queries | 50 | per Worker invocation |
| sql_statement_length | 100000 | bytes |
| query_result_size | 50 | MB |

- Rows read counts every row a query scans, not the rows it returns: a filter on a column with no index reads the whole table.
- The 100-parameter limit applies on every plan; a bulk INSERT or an IN list built from an array reaches it quickly.
- evidence: vendor doc, checked 2026-12-22 — Read the pricing table, the limits table and the result-size changelog entry. Sources: https://developers.cloudflare.com/d1/platform/pricing/ https://developers.cloudflare.com/d1/platform/limits/ https://developers.cloudflare.com/changelog/post/2026-10-30-query-result-size-limit/
- not checked: What a query returns once a daily limit is used up was not observed here. Regional availability was not checked.

## Cloudflare Durable Objects — Workers Free

- id: `cloudflare-durable-objects-free` · free: yes with limits · as of 2026-12-22

| limit | value | unit |
|---|---|---|
| storage_backend | SQLite only | per class |
| storage_total | 5 | GB per account |
| requests | 100000 | per day |
| duration | 13000 | GB-s per day |

- On the free plan a class must be declared with new_sqlite_classes; key-value classes need the paid plan.
- When a free limit is used up, further operations of that type fail with an error until the next day.
- evidence: vendor doc, checked 2026-12-22 — Read the pricing and limits pages; the two daily allowances are from the pricing table on workers.cloudflare.com. Also: A SQLite-backed class with a self-re-arming alarm ran locally in workerd through wrangler 4.176.2 (recipe cloudflare-do-alarm-runner). Not deployed. Sources: https://developers.cloudflare.com/durable-objects/platform/pricing/ https://developers.cloudflare.com/durable-objects/platform/limits/ https://developers.cloudflare.com/durable-objects/release-notes/ https://workers.cloudflare.com/pricing/
- not checked: Whether an alarm invocation counts toward the daily request allowance was seen only in an older copy of the pricing page, so it is not stated here. Not run on a deployed free account.

## npm registry (publishing) — public packages

- id: `npm-publish-auth` · free: yes · as of 2026-12-22

| limit | value | unit |
|---|---|---|
| trusted_publishing_min_npm | 11.5.1 | npm CLI version |
| trusted_publishing_min_node | 22.14.0 | Node version |
| granular_write_token_max_lifetime | 90 | days |
| classic_tokens | revoked | since 2025-12-09 |

- Node 22 ships npm 10, so a Node 22 job must upgrade npm before a trusted publish.
- The job needs the permission id-token: write.
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Checked the npm bundled with Node v22.23.5 (10.9.9), and that agent-universe-mcp@0.8.4 on the registry carries a provenance attestation; its workflow uses Node 22 and installs npm 11 first. Sources: https://docs.npmjs.com/trusted-publishers https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/ https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/
- not checked: No publish was run from here. Private packages and other CI providers were not checked.

## MCP client SDKs — open source

- id: `mcp-client-defaults` · free: yes · as of 2026-12-22

| limit | value | unit |
|---|---|---|
| typescript_sdk_request_timeout | 60000 | ms (default, SDK 1.32.2) |
| python_sdk_inherited_env_vars | 6 | variables (HOME, LOGNAME, PATH, SHELL, TERM, USER; mcp 1.30.0) |

- A tool that works longer than the timeout fails with -32001 unless the caller passes a longer limit.
- A stdio server started from the Python client does not see proxy settings, CA paths or API keys unless env is passed.
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64, @modelcontextprotocol/sdk 1.32.2, Python mcp 1.30.0 — Read DEFAULT_REQUEST_TIMEOUT_MSEC in the TypeScript SDK and reproduced a -32001; started a server from the Python client with and without env.
- not checked: Desktop clients set their own timeouts and environment rules; none was checked.
