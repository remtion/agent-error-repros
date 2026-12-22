# Recipes

The shortest order of steps that was seen to work, with how to confirm it.

## Publish to npm from GitHub Actions without a token

- id: `npm-oidc-publish`
- needs: A package that already exists on npm (the first version is published by hand); A trusted publisher set on the package's npm settings page: repository and workflow file name

1. In the workflow: permissions: { contents: read, id-token: write }.
2. actions/setup-node with registry-url: https://registry.npmjs.org.
3. If Node is 22: run npm install -g npm@11 before publishing (trusted publishing needs npm 11.5.1 or later).
4. Do not set NODE_AUTH_TOKEN or NPM_TOKEN for the publish step.
5. npm ci, then npm publish --provenance --access public.

- verify: npm view <name>@<version> dist.attestations --json shows a provenance entry.
- check: `checks/check-workflow.mjs`
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — agent-universe-mcp@0.8.4 on the registry carries a SLSA provenance attestation; the workflow that published it has exactly these steps (checks/fixtures/workflow-good.yml). Sources: https://docs.npmjs.com/trusted-publishers
- not checked: The publish was done by the package's own pipeline, not run from here.

## Start a stdio MCP server from Python so that it sees your environment

- id: `python-mcp-env`
- needs: Python with the mcp package (or langchain-mcp-adapters)

1. Decide which variables the server needs: proxy settings, a CA bundle path, API keys.
2. Pass them in the server entry: StdioServerParameters(command=..., args=[...], env={...}) or "env": {...} in a MultiServerMCPClient entry.
3. To find out whether a missing variable is the cause, pass env=dict(os.environ) once.

- verify: The session initializes and list_tools returns the server's tools.
- check: `checks/check-mcp-server.mjs`
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64, Python mcp 1.30.0 — Without env the client failed with Connection closed; with env the published agent-universe-mcp@0.8.4 returned its 4 tools through langchain-mcp-adapters 0.3.2.
- not checked: Other Python MCP clients were not checked.

## A job that runs on a schedule inside one SQLite-backed Durable Object

- id: `cloudflare-do-alarm-runner`
- needs: wrangler 4; A Cloudflare account for deployment (the free plan allows SQLite-backed classes)

1. Declare the class under migrations with new_sqlite_classes (recipes/do-runner/wrangler.jsonc).
2. In the constructor create the table with CREATE TABLE IF NOT EXISTS.
3. start(): if getAlarm() is null, setAlarm(Date.now() + interval).
4. alarm(): do the work, then setAlarm again — re-arming inside alarm() is what keeps it running.
5. stop(): deleteAlarm().
6. Keep the table bounded (delete old rows in alarm()).

- verify: npx wrangler dev --local, then GET /start and GET /status a few seconds later: ticks grows by one per interval; after GET /stop it stays the same.
- files: `recipes/do-runner/wrangler.jsonc`, `recipes/do-runner/src/index.js`
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64, wrangler 4.176.2 (local mode) — Ran locally in workerd through wrangler 4.176.2 with a 1 s interval: 4 ticks after 4.5 s, 4 ticks 2.5 s after stop. Sources: https://developers.cloudflare.com/durable-objects/platform/pricing/ https://developers.cloudflare.com/durable-objects/release-notes/
- not checked: Not deployed. How many alarm runs a free account allows per day was not measured.

## Check an MCP server before adding it to a client

- id: `mcp-server-preflight`
- needs: node 22

1. Check the config file: node checks/check-mcp-config.mjs <file>.
2. Start the entry's command the way a client does: node checks/check-mcp-server.mjs -- <command> <args...>.
3. If it fails, read the server stderr line it prints: the cause is there, not in the client's message.

- verify: Both commands exit 0 and the second one lists the tools.
- check: `checks/check-mcp-server.mjs`
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64 — Passed on the published agent-universe-mcp@0.8.4 (4 tools); failed as intended on a server that logs to stdout and on one that crashes at start.
- not checked: Remote (HTTP) servers are not covered by the second check.

## Workflow defaults that keep a failure visible

- id: `github-actions-safe-defaults`
- needs: A GitHub Actions workflow

1. At the top: defaults: { run: { shell: bash } } — this adds -o pipefail, which the default shell does not have.
2. Where history or tags are read: actions/checkout with fetch-depth: 0.
3. State the token's rights: permissions: { contents: read } and add only what a job needs.

- verify: node checks/check-workflow.mjs <file> exits 0.
- check: `checks/check-workflow.mjs`
- evidence: measured, checked 2026-12-22 on node v22.23.5, npm 10.9.9, linux x64, bash 5.2.21, git 2.43.0 — bash -e let `false | tee` pass and bash -eo pipefail stopped it; git describe failed in a depth-1 clone and worked after fetching history. Sources: https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions#jobsjob_idstepsshell https://github.com/actions/checkout
- not checked: The runner's choice of shell and the checkout default are from the vendor pages; no workflow was run on GitHub from here.
