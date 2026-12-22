# Errors agents hit, with the cause and the fix

25 entries. 20 were reproduced (failure, then fix) on: node v22.23.5, npm 10.9.9, git 2.43.0, bash 5.2.21(1)-release, linux x64, @modelcontextprotocol/sdk 1.32.2, Python mcp 1.30.0. The rest are from the linked vendor documentation and were not run. Machine-readable copy: `errors-pack.json`.

## MCP

### Server prints a log line on stdout and the client reports invalid JSON

- id: `mcp-stdout-noise`
- symptom: `SyntaxError: Unexpected token 'S', "Server sta"... is not valid JSON`
- cause: On the stdio transport, stdout carries only JSON-RPC messages, one per line. Anything else written there (console.log, a banner, a progress bar, a dependency's warning) is read by the client as a broken message.
- diagnose: Run the server command by hand and look at stdout: every line must start with {"jsonrpc".
- fix: Send all logging to stderr (console.error, or the logger's stderr stream). Check dependencies that print on import.
- evidence: reproduced — before: `SyntaxError: Unexpected token 'S', "Server sta"... is not valid JSON` → after: `no transport error; tools/list answered`
- limits: The official TypeScript SDK client reported the error and kept the session; a stricter client may drop the connection instead.

### MCP error -32000: Connection closed, right after starting

- id: `mcp-connection-closed`
- symptom: `McpError: MCP error -32000: Connection closed`
- cause: The server process exited before or while answering — usually a crash at start-up (missing module, bad path, wrong Node version). The client only sees the pipe close; the reason is on the server's stderr.
- diagnose: Run the exact command and args from the client config in a terminal and read stderr.
- fix: Fix what stderr names (install the dependency, correct the path, use an absolute path to the entry file), then reconnect.
- evidence: reproduced — before: `McpError -32000: MCP error -32000: Connection closed` → after: `connected; tools/list answered`

### MCP error -32001: Request timed out

- id: `mcp-request-timeout`
- symptom: `McpError: MCP error -32001: Request timed out`
- cause: The server did not answer inside the client's limit. In the official TypeScript SDK the default is 60000 ms per request (DEFAULT_REQUEST_TIMEOUT_MSEC), whatever the tool is doing.
- diagnose: Time the tool's work outside MCP; if it needs more than 60 s the limit is the cause, not the tool.
- fix: Pass a longer limit for that call (SDK: callTool(params, undefined, { timeout: ms })), or make the tool return early and report progress, or split the work.
- evidence: reproduced — before: `McpError -32001: MCP error -32001: Request timed out` → after: `answered inside the limit`
- limits: The 60000 ms default was read from SDK 1.32.2; the run itself used a 300 ms limit to stay short. Other clients set their own limits.

### MCP error -32601: Method not found for resources/list or prompts/list

- id: `mcp-method-not-found`
- symptom: `McpError: MCP error -32601: Method not found`
- cause: The client asked for a feature the server never declared. A tools-only server answers resources/list and prompts/list with -32601.
- diagnose: Read the capabilities in the server's initialize result: only the keys present there may be called.
- fix: Call resources/* or prompts/* only when capabilities.resources / capabilities.prompts exists; otherwise skip.
- evidence: reproduced — before: `McpError -32601: MCP error -32601: Method not found` → after: `checked capabilities first: server declares no resources capability`

### A tool failed but no exception was raised

- id: `mcp-tool-error-in-result`
- symptom: `tools/call returns normally with { isError: true, content: [{ type: "text", text: "Error: ..." }] }`
- cause: In MCP a tool's own failure is a successful JSON-RPC response whose result carries isError: true. Only protocol failures come back as a JSON-RPC error. Code that checks only for a thrown error treats the failure text as the answer.
- diagnose: Log result.isError for the call.
- fix: After every tools/call, branch on result.isError before using result.content.
- evidence: reproduced — before: `no exception thrown; result.isError = true, text = "Error: file not found"` → after: `checking result.isError catches it`

### spawn npx ENOENT when the client starts the server

- id: `mcp-spawn-enoent`
- symptom: `Error: spawn npx ENOENT`
- cause: The client started the command without a shell and the program is not on the PATH that the client process has. GUI apps often get a shorter PATH than the terminal (version managers add theirs in shell profiles).
- diagnose: From the client's environment: `which npx` (or `where npx`); compare with the terminal.
- fix: Put the absolute path of the program in `command`, or add its folder to PATH in the server entry's `env`.
- evidence: reproduced — before: `spawn npx ENOENT` → after: `with the real PATH the command starts (exit 0)`
- limits: Not run here: on Windows npx is npx.cmd, which cannot be started without a shell; the usual entry is command "cmd" with args ["/c", "npx", ...].

### Server works in a terminal but closes when started from a Python MCP client

- id: `mcp-python-env-not-inherited`
- symptom: `McpError: Connection closed (inside an ExceptionGroup: unhandled errors in a TaskGroup)`
- cause: The Python MCP client starts stdio servers with only HOME, LOGNAME, PATH, SHELL, TERM and USER unless env is given. Proxy settings, CA bundle paths, API keys and anything else the server needs from the environment are not passed on, so the server fails at start-up.
- diagnose: Print os.environ inside the server, or start it with env=dict(os.environ) once: if it then works, a missing variable is the cause.
- fix: Pass the variables the server needs in the server entry's env (StdioServerParameters(env=...), or "env" in a MultiServerMCPClient entry).
- evidence: reproduced — before: `failed: McpError: Connection closed (the variable was set in the client's own environment)` → after: `with env passed explicitly the server starts: initialized`
- limits: Seen with Python mcp 1.30.0 and langchain-mcp-adapters 0.3.2. The TypeScript SDK and desktop clients have their own rules.

## CLI / Node

### Output cut at exactly 65536 bytes when piped

- id: `node-pipe-truncated`
- symptom: `A Node script's output is complete in a terminal but stops at 65536 bytes when piped or captured`
- cause: process.stdout is asynchronous for pipes on Linux. process.exit() right after a large write ends the process with only the first pipe buffer (64 KiB) delivered.
- diagnose: node script.js | wc -c — a result of 65536 is this.
- fix: Do not call process.exit() after writing: let the process end, or exit in the write callback: process.stdout.write(data, () => process.exit(0)).
- evidence: reproduced — before: `65536 of 1000000 bytes reached the pipe` → after: `1000000 of 1000000 bytes reached the pipe`
- limits: Measured on Linux; pipe buffer sizes differ on other systems.

### ERR_MODULE_NOT_FOUND for a file that exists

- id: `node-esm-missing-extension`
- symptom: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/path/util' imported from /path/main.mjs`
- cause: In ES modules Node does not add file extensions or look for index files. import './util' does not find util.js.
- diagnose: Look at the path in the message: it has no extension.
- fix: Write the full name: import './util.js'. In TypeScript sources, import the .js name that will exist after the build.
- evidence: reproduced — before: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '<dir>/util' imported from <dir>/bad.mjs` → after: `runs, prints 1`

### TypeError: fetch failed with no reason

- id: `node-fetch-failed-cause`
- symptom: `TypeError: fetch failed`
- cause: Node's fetch reports every network-level failure with this one message. The actual reason (ECONNREFUSED, ENOTFOUND, a certificate error, a proxy refusal) is on error.cause.
- diagnose: Print err.cause (err.cause.code or err.cause.message).
- fix: Handle the cause: wrong host or port, service not running, missing CA certificate (NODE_EXTRA_CA_CERTS), or a proxy that blocks the host.
- evidence: reproduced — before: `TypeError: fetch failed` → after: `TypeError: fetch failed | cause: ECONNREFUSED`

### A config file that looks fine fails to parse

- id: `json-config-not-strict`
- symptom: `Expected double-quoted property name in JSON at position 36 (line 1 column 37) — or — Unexpected token '\ufeff' ... is not valid JSON`
- cause: mcp.json, package.json and similar files are strict JSON: no trailing commas, no comments, no byte-order mark. Editors and generated snippets often add one of the three.
- diagnose: node -e "JSON.parse(require('fs').readFileSync('mcp.json','utf8'))" — the position in the message is where it breaks.
- fix: Remove the trailing comma or comment at that position; save the file as UTF-8 without BOM.
- evidence: reproduced — before: `Expected double-quoted property name in JSON at position 36 (line 1 column 37) || Unexpected token '<BOM>', "<BOM>{"a":1}" is not valid JSON` → after: `parses after removing the trailing commas and the BOM (mcpServers)`

### Exit code 126 or 127 from a command or CI step

- id: `shell-exit-126-127`
- symptom: `Permission denied (exit 126) — or — command not found (exit 127)`
- cause: 127: the shell found no such program on PATH (not installed, or installed in a step or shell that has ended). 126: the file was found but may not be executed (no execute bit, or it is a folder).
- diagnose: command -v <name> for 127; ls -l <file> for 126.
- fix: 127: install it in the same job or call it by full path (npx <tool> for a project dependency). 126: chmod +x <file>, or run it through its interpreter (sh file.sh, node file.js).
- evidence: reproduced — before: `./s.sh: Permission denied → exit 126 || no_such_command_zz9: command not found → exit 127` → after: `hi exit 0`

## npm

### npm ci refuses: package.json and lock file are not in sync

- id: `npm-ci-lock-out-of-sync`
- symptom: `npm error code EUSAGE — `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync`
- cause: package.json was edited (a dependency added or its version changed) without updating package-lock.json. npm ci installs exactly what the lock file says and stops when the two disagree.
- diagnose: The lines after the message list what is missing or different (Missing: <name>@<version> from lock file).
- fix: Run npm install (or npm install --package-lock-only) locally and commit the updated package-lock.json.
- evidence: reproduced — before: `npm error code EUSAGE | `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in  | npm error Missing: is-even@1.0.0 from lock file` → after: `after npm install updated the lock file, npm ci passes`

### npm error E404 Not Found for a package

- id: `npm-e404`
- symptom: `npm error code E404 — 404 Not Found - GET https://registry.npmjs.org/<name> - Not found`
- cause: The registry has no package by that exact name: a typo, a name invented by a model, or a private or scoped package requested without access.
- diagnose: npm view <name> version — and compare the name letter by letter with the project's documentation.
- fix: Use the exact published name. For a private package, log in or configure the scope's registry and token first.
- evidence: reproduced — before: `npm error code E404 | npm error 404 Not Found - GET https://registry.npmjs.org/au-kit-no-such-package-zz9 - Not found` → after: `an existing name resolves (is-odd 3.0.1)`
- limits: The private-package case was not run here.

### npm error ERESOLVE unable to resolve dependency tree

- id: `npm-eresolve`
- symptom: `npm error code ERESOLVE — ERESOLVE unable to resolve dependency tree — Found: react@17.0.2`
- cause: A package requires a peer dependency version that conflicts with what the project has (here react-dom 18 needs react 18, the project pins react 17).
- diagnose: Read the 'Found:' and 'Could not resolve dependency: peer ...' lines: they name both sides of the conflict.
- fix: Align the versions (upgrade or downgrade one side). --legacy-peer-deps installs anyway but ignores the declared requirement, so the conflict stays.
- evidence: reproduced — before: `npm error code ERESOLVE | npm error ERESOLVE unable to resolve dependency tree | npm error Found: react@17.0.2` → after: `with react aligned to 18.2.0 the tree resolves, no flag needed`

### EBADENGINE: Unsupported engine

- id: `npm-ebadengine`
- symptom: `npm warn EBADENGINE Unsupported engine { package: '<name>', required: { node: '>=NN' }, current: { node: 'vMM' } }`
- cause: The package declares a Node (or npm) version range in engines that the running version is outside of. By default this is a warning and the install continues; with engine-strict it is an error.
- diagnose: node -v against the 'required' field in the message.
- fix: Run a Node version inside the range (nvm, setup-node, a container image). Ignoring the warning leaves a package running on a version its author did not support.
- evidence: reproduced — before: `default: npm warn EBADENGINE Unsupported engine { (install continues) || engine-strict: npm error code EBADENGINE | npm error engine Not compatible with your version of node/npm: dep@1.0.0` → after: `with a node version inside the engines range the install passes under engine-strict`

### A package's command fails with a shell syntax error

- id: `npm-bin-no-shebang`
- symptom: `node_modules/.bin/<cmd>: 1: Syntax error: word unexpected (expecting ")")`
- cause: The file named in package.json "bin" has no interpreter line, so the shell tries to run JavaScript as a shell script.
- diagnose: head -1 on the bin file: it should be #!/usr/bin/env node.
- fix: Add #!/usr/bin/env node as the first line of the bin file and publish again; until then run it as node <path to file>.
- evidence: reproduced — before: `<dir>/use/node_modules/.bin/noshebang: 1: Syntax error: word unexpected (expecting ")")` → after: `with #!/usr/bin/env node on line 1 it prints: ran`

## GitHub Actions

### A step passes although a command in a pipeline failed

- id: `ci-pipe-hides-failure`
- symptom: `The job is green, but `cmd | tee log` (or `| grep`, `| head`) had a failing first command`
- cause: A pipeline's status is its last command's. When a run step names no shell, GitHub Actions uses bash -e {0} — without pipefail. Only shell: bash adds -o pipefail.
- diagnose: Look for a pipe in the step and at the 'shell:' line printed at the top of the step's log.
- fix: Set defaults.run.shell: bash for the workflow (or shell: bash on the step), or start the script with set -o pipefail.
- evidence: reproduced — before: `pipeline status 0: the step goes on` → after: `exit 1`
- source: https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions#jobsjob_idstepsshell
- limits: The bash behaviour was run here; the runner's choice of shell is from GitHub's documentation.

### git describe or a version script fails only in CI

- id: `ci-shallow-clone-describe`
- symptom: `fatal: No names found, cannot describe anything.`
- cause: actions/checkout fetches one commit by default (fetch-depth: 1) and no tags. Anything that needs history or tags — git describe, changelog tools, git diff against main — has nothing to read.
- diagnose: git rev-parse --is-shallow-repository prints true.
- fix: with: fetch-depth: 0 on actions/checkout (and fetch-tags: true when only tags are needed).
- evidence: reproduced — before: `fatal: No names found, cannot describe anything.` → after: `after fetching full history: v1.0.0-1-g<sha>`
- source: https://github.com/actions/checkout
- limits: Reproduced with git clone --depth 1; the checkout default is from the action's README.

### 403 Resource not accessible by integration

- id: `ci-403-resource-not-accessible`
- symptom: `HttpError: Resource not accessible by integration (HTTP 403)`
- cause: The workflow's GITHUB_TOKEN lacks the permission the API call needs. The default can be read-only, and on pull requests from forks it is read-only regardless of the workflow.
- diagnose: The 'GITHUB_TOKEN Permissions' group at the start of the job log lists what the token has.
- fix: Declare what the job needs, for example permissions: { contents: write, pull-requests: write }. For fork pull requests, move the write into a separate workflow that runs with the base repository's rights.
- evidence: documented, not run — https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions#permissions

### npm publish with trusted publishing (OIDC) fails to authenticate

- id: `ci-npm-oidc-publish`
- symptom: `npm publish in CI ends with an authentication error (reported as ENEEDAUTH) although a trusted publisher is configured`
- cause: npm's documentation gives three requirements: the job has permissions id-token: write, npm CLI is 11.5.1 or later, and Node is 22.14.0 or later. Node 22 images bundle npm 10, so the CLI is too old unless upgraded.
- diagnose: Add `npm -v` before publishing and check the job's permissions block.
- fix: permissions: id-token: write, and either use a Node release that bundles npm ≥ 11.5.1 or run npm install -g npm@latest before npm publish.
- evidence: documented, not run — https://docs.npmjs.com/trusted-publishers
- limits: Checked here only that Node v22.23.5 bundles npm 10.9.9; the publish itself was not run.

## Cloudflare

### D1_ERROR: too many SQL variables

- id: `d1-too-many-sql-variables`
- symptom: `D1_ERROR: too many SQL variables at offset N: SQLITE_ERROR`
- cause: D1 allows at most 100 bound parameters in one statement. A bulk INSERT or an IN (...) list built from an array passes it quickly (10 columns × 11 rows).
- diagnose: Count the ? placeholders in the failing statement.
- fix: Split into statements of at most 100 parameters (rows per statement = floor(100 / columns)) and send them with db.batch().
- evidence: documented, not run — https://developers.cloudflare.com/d1/platform/limits/

### D1 says no such table after migrations were applied

- id: `d1-no-such-table`
- symptom: `D1_ERROR: no such table: <name>`
- cause: A D1 database exists twice: the local copy used by local development and the remote one. Migrations applied to one are not in the other, and which one a command targets by default depends on the command and tool version.
- diagnose: List applied migrations for each side explicitly: ... d1 migrations list <db> --local and ... --remote.
- fix: Always pass --local or --remote, and apply the migrations to the side the failing code runs against.
- evidence: documented, not run — https://developers.cloudflare.com/d1/reference/migrations/

### duplicate column name when a migration runs again

- id: `sqlite-duplicate-column`
- symptom: `duplicate column name: <column>`
- cause: SQLite (and so D1) has no ADD COLUMN IF NOT EXISTS. An ALTER TABLE ... ADD COLUMN that ran once fails on every later run — a retried deploy, or a schema step executed at start-up.
- diagnose: PRAGMA table_info(<table>) lists the columns that already exist.
- fix: Check PRAGMA table_info first and add the column only when it is absent; or keep the ALTER in a migration that is recorded as applied.
- evidence: reproduced — before: `duplicate column name: seen_ms` → after: `ran twice, columns: id,seen_ms`
- limits: Run on SQLite through node:sqlite, not on D1.

### Cloudflare error page 1101 or 1102 from a Worker

- id: `workers-1101-1102`
- symptom: `Error 1101: Worker threw exception — or — Error 1102: Worker exceeded resource limits`
- cause: 1101: the Worker threw a JavaScript exception that nothing caught (including errors while loading top-level code). 1102: it went over its CPU time or memory limit.
- diagnose: wrangler tail (or the Worker's logs in the dashboard) shows the exception for 1101 and the exceededCpu / exceededMemory outcome for 1102.
- fix: 1101: fix the exception and wrap the handler so errors return a response. 1102: move heavy work out of the request path or reduce what is held in memory.
- evidence: documented, not run — https://developers.cloudflare.com/workers/observability/errors/
