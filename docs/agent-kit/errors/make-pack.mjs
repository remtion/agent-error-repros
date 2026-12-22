// make-pack.mjs — writes errors-pack.json (the source of truth) and errors-pack.md (generated from it).
//   node make-pack.mjs
import { readFileSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const log = JSON.parse(readFileSync(join(here, "repro-log.json"), "utf8"));
const GH_SYNTAX = "https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions";
const E = [
  // ── MCP ──
  { id: "mcp-stdout-noise", area: "mcp", title: "Server prints a log line on stdout and the client reports invalid JSON",
    symptom: "SyntaxError: Unexpected token 'S', \"Server sta\"... is not valid JSON", match: ["is not valid JSON", "Unexpected token .* in JSON"],
    cause: "On the stdio transport, stdout carries only JSON-RPC messages, one per line. Anything else written there (console.log, a banner, a progress bar, a dependency's warning) is read by the client as a broken message.",
    diagnose: "Run the server command by hand and look at stdout: every line must start with {\"jsonrpc\".",
    fix: "Send all logging to stderr (console.error, or the logger's stderr stream). Check dependencies that print on import.",
    limits: "The official TypeScript SDK client reported the error and kept the session; a stricter client may drop the connection instead." },
  { id: "mcp-connection-closed", area: "mcp", title: "MCP error -32000: Connection closed, right after starting",
    symptom: "McpError: MCP error -32000: Connection closed", match: ["-32000", "Connection closed"],
    cause: "The server process exited before or while answering — usually a crash at start-up (missing module, bad path, wrong Node version). The client only sees the pipe close; the reason is on the server's stderr.",
    diagnose: "Run the exact command and args from the client config in a terminal and read stderr.",
    fix: "Fix what stderr names (install the dependency, correct the path, use an absolute path to the entry file), then reconnect." },
  { id: "mcp-request-timeout", area: "mcp", title: "MCP error -32001: Request timed out",
    symptom: "McpError: MCP error -32001: Request timed out", match: ["-32001", "Request timed out"],
    cause: "The server did not answer inside the client's limit. In the official TypeScript SDK the default is 60000 ms per request (DEFAULT_REQUEST_TIMEOUT_MSEC), whatever the tool is doing.",
    diagnose: "Time the tool's work outside MCP; if it needs more than 60 s the limit is the cause, not the tool.",
    fix: "Pass a longer limit for that call (SDK: callTool(params, undefined, { timeout: ms })), or make the tool return early and report progress, or split the work.",
    limits: "The 60000 ms default was read from SDK 1.32.2; the run itself used a 300 ms limit to stay short. Other clients set their own limits." },
  { id: "mcp-method-not-found", area: "mcp", title: "MCP error -32601: Method not found for resources/list or prompts/list",
    symptom: "McpError: MCP error -32601: Method not found", match: ["-32601", "Method not found"],
    cause: "The client asked for a feature the server never declared. A tools-only server answers resources/list and prompts/list with -32601.",
    diagnose: "Read the capabilities in the server's initialize result: only the keys present there may be called.",
    fix: "Call resources/* or prompts/* only when capabilities.resources / capabilities.prompts exists; otherwise skip." },
  { id: "mcp-tool-error-in-result", area: "mcp", title: "A tool failed but no exception was raised",
    symptom: "tools/call returns normally with { isError: true, content: [{ type: \"text\", text: \"Error: ...\" }] }", match: ["\"isError\"\\s*:\\s*true", "isError = true"],
    cause: "In MCP a tool's own failure is a successful JSON-RPC response whose result carries isError: true. Only protocol failures come back as a JSON-RPC error. Code that checks only for a thrown error treats the failure text as the answer.",
    diagnose: "Log result.isError for the call.",
    fix: "After every tools/call, branch on result.isError before using result.content." },
  { id: "mcp-spawn-enoent", area: "mcp", title: "spawn npx ENOENT when the client starts the server",
    symptom: "Error: spawn npx ENOENT", match: ["spawn \\S+ ENOENT"],
    cause: "The client started the command without a shell and the program is not on the PATH that the client process has. GUI apps often get a shorter PATH than the terminal (version managers add theirs in shell profiles).",
    diagnose: "From the client's environment: `which npx` (or `where npx`); compare with the terminal.",
    fix: "Put the absolute path of the program in `command`, or add its folder to PATH in the server entry's `env`.",
    limits: "Not run here: on Windows npx is npx.cmd, which cannot be started without a shell; the usual entry is command \"cmd\" with args [\"/c\", \"npx\", ...]." },
  { id: "mcp-python-env-not-inherited", area: "mcp", title: "Server works in a terminal but closes when started from a Python MCP client",
    symptom: "McpError: Connection closed (inside an ExceptionGroup: unhandled errors in a TaskGroup)", match: ["Connection closed", "unhandled errors in a TaskGroup"],
    cause: "The Python MCP client starts stdio servers with only HOME, LOGNAME, PATH, SHELL, TERM and USER unless env is given. Proxy settings, CA bundle paths, API keys and anything else the server needs from the environment are not passed on, so the server fails at start-up.",
    diagnose: "Print os.environ inside the server, or start it with env=dict(os.environ) once: if it then works, a missing variable is the cause.",
    fix: "Pass the variables the server needs in the server entry's env (StdioServerParameters(env=...), or \"env\" in a MultiServerMCPClient entry).",
    limits: "Seen with Python mcp 1.30.0 and langchain-mcp-adapters 0.3.2. The TypeScript SDK and desktop clients have their own rules." },
  // ── CLI / Node ──
  { id: "node-pipe-truncated", area: "cli", title: "Output cut at exactly 65536 bytes when piped",
    symptom: "A Node script's output is complete in a terminal but stops at 65536 bytes when piped or captured", match: ["65536", "truncated", "cut off"],
    cause: "process.stdout is asynchronous for pipes on Linux. process.exit() right after a large write ends the process with only the first pipe buffer (64 KiB) delivered.",
    diagnose: "node script.js | wc -c — a result of 65536 is this.",
    fix: "Do not call process.exit() after writing: let the process end, or exit in the write callback: process.stdout.write(data, () => process.exit(0)).",
    limits: "Measured on Linux; pipe buffer sizes differ on other systems." },
  { id: "node-esm-missing-extension", area: "cli", title: "ERR_MODULE_NOT_FOUND for a file that exists",
    symptom: "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/path/util' imported from /path/main.mjs", match: ["ERR_MODULE_NOT_FOUND", "Cannot find module"],
    cause: "In ES modules Node does not add file extensions or look for index files. import './util' does not find util.js.",
    diagnose: "Look at the path in the message: it has no extension.",
    fix: "Write the full name: import './util.js'. In TypeScript sources, import the .js name that will exist after the build." },
  { id: "node-fetch-failed-cause", area: "cli", title: "TypeError: fetch failed with no reason",
    symptom: "TypeError: fetch failed", match: ["fetch failed"],
    cause: "Node's fetch reports every network-level failure with this one message. The actual reason (ECONNREFUSED, ENOTFOUND, a certificate error, a proxy refusal) is on error.cause.",
    diagnose: "Print err.cause (err.cause.code or err.cause.message).",
    fix: "Handle the cause: wrong host or port, service not running, missing CA certificate (NODE_EXTRA_CA_CERTS), or a proxy that blocks the host." },
  { id: "json-config-not-strict", area: "cli", title: "A config file that looks fine fails to parse",
    symptom: "Expected double-quoted property name in JSON at position 36 (line 1 column 37) — or — Unexpected token '\\ufeff' ... is not valid JSON", match: ["Expected double-quoted property name", "is not valid JSON", "Unexpected token"],
    cause: "mcp.json, package.json and similar files are strict JSON: no trailing commas, no comments, no byte-order mark. Editors and generated snippets often add one of the three.",
    diagnose: "node -e \"JSON.parse(require('fs').readFileSync('mcp.json','utf8'))\" — the position in the message is where it breaks.",
    fix: "Remove the trailing comma or comment at that position; save the file as UTF-8 without BOM." },
  { id: "shell-exit-126-127", area: "cli", title: "Exit code 126 or 127 from a command or CI step",
    symptom: "Permission denied (exit 126) — or — command not found (exit 127)", match: ["exit(?: code)? 126", "exit(?: code)? 127", "Permission denied", "command not found"],
    cause: "127: the shell found no such program on PATH (not installed, or installed in a step or shell that has ended). 126: the file was found but may not be executed (no execute bit, or it is a folder).",
    diagnose: "command -v <name> for 127; ls -l <file> for 126.",
    fix: "127: install it in the same job or call it by full path (npx <tool> for a project dependency). 126: chmod +x <file>, or run it through its interpreter (sh file.sh, node file.js)." },
  // ── npm ──
  { id: "npm-ci-lock-out-of-sync", area: "npm", title: "npm ci refuses: package.json and lock file are not in sync",
    symptom: "npm error code EUSAGE — `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync", match: ["EUSAGE", "can only install packages when your package.json and package-lock.json"],
    cause: "package.json was edited (a dependency added or its version changed) without updating package-lock.json. npm ci installs exactly what the lock file says and stops when the two disagree.",
    diagnose: "The lines after the message list what is missing or different (Missing: <name>@<version> from lock file).",
    fix: "Run npm install (or npm install --package-lock-only) locally and commit the updated package-lock.json." },
  { id: "npm-e404", area: "npm", title: "npm error E404 Not Found for a package",
    symptom: "npm error code E404 — 404 Not Found - GET https://registry.npmjs.org/<name> - Not found", match: ["E404", "404 Not Found - GET https://registry\\.npmjs\\.org/"],
    cause: "The registry has no package by that exact name: a typo, a name invented by a model, or a private or scoped package requested without access.",
    diagnose: "npm view <name> version — and compare the name letter by letter with the project's documentation.",
    fix: "Use the exact published name. For a private package, log in or configure the scope's registry and token first.",
    limits: "The private-package case was not run here." },
  { id: "npm-eresolve", area: "npm", title: "npm error ERESOLVE unable to resolve dependency tree",
    symptom: "npm error code ERESOLVE — ERESOLVE unable to resolve dependency tree — Found: react@17.0.2", match: ["ERESOLVE"],
    cause: "A package requires a peer dependency version that conflicts with what the project has (here react-dom 18 needs react 18, the project pins react 17).",
    diagnose: "Read the 'Found:' and 'Could not resolve dependency: peer ...' lines: they name both sides of the conflict.",
    fix: "Align the versions (upgrade or downgrade one side). --legacy-peer-deps installs anyway but ignores the declared requirement, so the conflict stays." },
  { id: "npm-ebadengine", area: "npm", title: "EBADENGINE: Unsupported engine",
    symptom: "npm warn EBADENGINE Unsupported engine { package: '<name>', required: { node: '>=NN' }, current: { node: 'vMM' } }", match: ["EBADENGINE", "Unsupported engine"],
    cause: "The package declares a Node (or npm) version range in engines that the running version is outside of. By default this is a warning and the install continues; with engine-strict it is an error.",
    diagnose: "node -v against the 'required' field in the message.",
    fix: "Run a Node version inside the range (nvm, setup-node, a container image). Ignoring the warning leaves a package running on a version its author did not support." },
  { id: "npm-bin-no-shebang", area: "npm", title: "A package's command fails with a shell syntax error",
    symptom: "node_modules/.bin/<cmd>: 1: Syntax error: word unexpected (expecting \")\")", match: ["Syntax error: word unexpected", "\\.bin/\\S+: \\d+: "],
    cause: "The file named in package.json \"bin\" has no interpreter line, so the shell tries to run JavaScript as a shell script.",
    diagnose: "head -1 on the bin file: it should be #!/usr/bin/env node.",
    fix: "Add #!/usr/bin/env node as the first line of the bin file and publish again; until then run it as node <path to file>." },
  // ── CI (GitHub Actions) ──
  { id: "ci-pipe-hides-failure", area: "github-actions", title: "A step passes although a command in a pipeline failed",
    symptom: "The job is green, but `cmd | tee log` (or `| grep`, `| head`) had a failing first command", match: ["pipefail", "\\| tee"],
    cause: "A pipeline's status is its last command's. When a run step names no shell, GitHub Actions uses bash -e {0} — without pipefail. Only shell: bash adds -o pipefail.",
    diagnose: "Look for a pipe in the step and at the 'shell:' line printed at the top of the step's log.",
    fix: "Set defaults.run.shell: bash for the workflow (or shell: bash on the step), or start the script with set -o pipefail.",
    sources: [GH_SYNTAX + "#jobsjob_idstepsshell"], limits: "The bash behaviour was run here; the runner's choice of shell is from GitHub's documentation." },
  { id: "ci-shallow-clone-describe", area: "github-actions", title: "git describe or a version script fails only in CI",
    symptom: "fatal: No names found, cannot describe anything.", match: ["No names found, cannot describe anything", "shallow"],
    cause: "actions/checkout fetches one commit by default (fetch-depth: 1) and no tags. Anything that needs history or tags — git describe, changelog tools, git diff against main — has nothing to read.",
    diagnose: "git rev-parse --is-shallow-repository prints true.",
    fix: "with: fetch-depth: 0 on actions/checkout (and fetch-tags: true when only tags are needed).",
    sources: ["https://github.com/actions/checkout"], limits: "Reproduced with git clone --depth 1; the checkout default is from the action's README." },
  { id: "ci-403-resource-not-accessible", area: "github-actions", title: "403 Resource not accessible by integration",
    symptom: "HttpError: Resource not accessible by integration (HTTP 403)", match: ["Resource not accessible by integration"],
    cause: "The workflow's GITHUB_TOKEN lacks the permission the API call needs. The default can be read-only, and on pull requests from forks it is read-only regardless of the workflow.",
    diagnose: "The 'GITHUB_TOKEN Permissions' group at the start of the job log lists what the token has.",
    fix: "Declare what the job needs, for example permissions: { contents: write, pull-requests: write }. For fork pull requests, move the write into a separate workflow that runs with the base repository's rights.",
    sources: [GH_SYNTAX + "#permissions"] },
  { id: "ci-npm-oidc-publish", area: "github-actions", title: "npm publish with trusted publishing (OIDC) fails to authenticate",
    symptom: "npm publish in CI ends with an authentication error (reported as ENEEDAUTH) although a trusted publisher is configured", match: ["ENEEDAUTH", "trusted publish"],
    cause: "npm's documentation gives three requirements: the job has permissions id-token: write, npm CLI is 11.5.1 or later, and Node is 22.14.0 or later. Node 22 images bundle npm 10, so the CLI is too old unless upgraded.",
    diagnose: "Add `npm -v` before publishing and check the job's permissions block.",
    fix: "permissions: id-token: write, and either use a Node release that bundles npm ≥ 11.5.1 or run npm install -g npm@latest before npm publish.",
    sources: ["https://docs.npmjs.com/trusted-publishers"], limits: "Checked here only that Node v22.23.5 bundles npm 10.9.9; the publish itself was not run." },
  // ── Cloudflare ──
  { id: "d1-too-many-sql-variables", area: "cloudflare", title: "D1_ERROR: too many SQL variables",
    symptom: "D1_ERROR: too many SQL variables at offset N: SQLITE_ERROR", match: ["too many SQL variables"],
    cause: "D1 allows at most 100 bound parameters in one statement. A bulk INSERT or an IN (...) list built from an array passes it quickly (10 columns × 11 rows).",
    diagnose: "Count the ? placeholders in the failing statement.",
    fix: "Split into statements of at most 100 parameters (rows per statement = floor(100 / columns)) and send them with db.batch().",
    sources: ["https://developers.cloudflare.com/d1/platform/limits/"] },
  { id: "d1-no-such-table", area: "cloudflare", title: "D1 says no such table after migrations were applied",
    symptom: "D1_ERROR: no such table: <name>", match: ["no such table"],
    cause: "A D1 database exists twice: the local copy used by local development and the remote one. Migrations applied to one are not in the other, and which one a command targets by default depends on the command and tool version.",
    diagnose: "List applied migrations for each side explicitly: ... d1 migrations list <db> --local and ... --remote.",
    fix: "Always pass --local or --remote, and apply the migrations to the side the failing code runs against.",
    sources: ["https://developers.cloudflare.com/d1/reference/migrations/"] },
  { id: "sqlite-duplicate-column", area: "cloudflare", title: "duplicate column name when a migration runs again",
    symptom: "duplicate column name: <column>", match: ["duplicate column name"],
    cause: "SQLite (and so D1) has no ADD COLUMN IF NOT EXISTS. An ALTER TABLE ... ADD COLUMN that ran once fails on every later run — a retried deploy, or a schema step executed at start-up.",
    diagnose: "PRAGMA table_info(<table>) lists the columns that already exist.",
    fix: "Check PRAGMA table_info first and add the column only when it is absent; or keep the ALTER in a migration that is recorded as applied.",
    limits: "Run on SQLite through node:sqlite, not on D1." },
  { id: "workers-1101-1102", area: "cloudflare", title: "Cloudflare error page 1101 or 1102 from a Worker",
    symptom: "Error 1101: Worker threw exception — or — Error 1102: Worker exceeded resource limits", match: ["\\b1101\\b", "\\b1102\\b", "Worker threw exception", "exceeded resource limits"],
    cause: "1101: the Worker threw a JavaScript exception that nothing caught (including errors while loading top-level code). 1102: it went over its CPU time or memory limit.",
    diagnose: "wrangler tail (or the Worker's logs in the dashboard) shows the exception for 1101 and the exceededCpu / exceededMemory outcome for 1102.",
    fix: "1101: fix the exception and wrap the handler so errors return a response. 1102: move heavy work out of the request path or reduce what is held in memory.",
    sources: ["https://developers.cloudflare.com/workers/observability/errors/"] },
];
const ENV = `node ${log.env.node}, npm ${log.env.npm}, git ${log.env.git}, bash ${log.env.bash}, ${log.env.os}, @modelcontextprotocol/sdk ${log.env.mcp_sdk}, Python mcp ${log.env.python_mcp}`;
const errors = E.map((e) => {
  const r = log.results[e.id];
  const evidence = r && !r.error ? { level: "reproduced", repro: `repro/repro.mjs#${e.id}`, observed_before: r.before, observed_after: r.after, ...(e.sources ? { sources: e.sources } : {}) } : { level: "documented", sources: e.sources ?? [] };
  const { sources, limits, ...rest } = e;
  return { ...rest, evidence, ...(limits ? { limits } : {}) };
});
const pack = { schema: "au-errors-pack/1", generated: log.ran_on, license: "MIT", reproduced_on: ENV,
  note: "Entries marked reproduced were run on the environment above, failure first and then the fix (observed_before / observed_after are the actual output). Entries marked documented come from the linked vendor documentation and were not run. No entry claims how often an error occurs.",
  errors };
writeFileSync(join(here, "errors-pack.json"), JSON.stringify(pack, null, 2) + "\n");
export function toMarkdown(p) {
  const areas = { mcp: "MCP", cli: "CLI / Node", npm: "npm", "github-actions": "GitHub Actions", cloudflare: "Cloudflare" };
  const out = [`# Errors agents hit, with the cause and the fix`, ``, `${p.errors.length} entries. ${p.errors.filter((e) => e.evidence.level === "reproduced").length} were reproduced (failure, then fix) on: ${p.reproduced_on}. The rest are from the linked vendor documentation and were not run. Machine-readable copy: \`errors-pack.json\`.`, ``];
  for (const [area, name] of Object.entries(areas)) {
    out.push(`## ${name}`, ``);
    for (const e of p.errors.filter((x) => x.area === area)) {
      out.push(`### ${e.title}`, ``, `- id: \`${e.id}\``, `- symptom: \`${e.symptom}\``, `- cause: ${e.cause}`, `- diagnose: ${e.diagnose}`, `- fix: ${e.fix}`);
      if (e.evidence.level === "reproduced") out.push(`- evidence: reproduced — before: \`${e.evidence.observed_before}\` → after: \`${e.evidence.observed_after}\``);
      else out.push(`- evidence: documented, not run — ${e.evidence.sources.join(" ")}`);
      if (e.evidence.level === "reproduced" && e.evidence.sources) out.push(`- source: ${e.evidence.sources.join(" ")}`);
      if (e.limits) out.push(`- limits: ${e.limits}`);
      out.push(``);
    }
  }
  return out.join("\n");
}
writeFileSync(join(here, "errors-pack.md"), toMarkdown(pack));
// one short line per entry, for retrieval indexes and small context windows
export const toJsonl = (p) => p.errors.map((e) => JSON.stringify({ id: e.id, area: e.area, symptom: e.symptom, cause: e.cause, diagnose: e.diagnose, fix: e.fix, evidence: e.evidence.level })).join("\n") + "\n";
writeFileSync(join(here, "errors-pack.jsonl"), toJsonl(pack));
console.log(`${errors.length} entries: ${errors.filter((e) => e.evidence.level === "reproduced").length} reproduced, ${errors.filter((e) => e.evidence.level === "documented").length} documented`);
