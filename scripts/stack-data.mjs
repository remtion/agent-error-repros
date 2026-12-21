#!/usr/bin/env node
// stack-data.mjs [--check] — writes docs/stack-check.json: the measured facts of this repository in a form a program
// can match against a package list (the AU endpoint POST /check-stack bundles a copy of this file; it is also served
// by GitHub Pages). Every sentence is built from, or checked against, a committed result.json: when a new run changes
// a value a sentence depends on, this script stops with the name of the claim instead of writing a stale sentence.
// Statements that do not come from matrix cells carry basis "local_check" or "source_reading", never "measured".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://remtion.github.io/agent-error-repros", REPO = "https://github.com/remtion/agent-error-repros";
const read = (c) => JSON.parse(fs.readFileSync(path.join(ROOT, "matrix", c, "result.json"), "utf8"));
const must = (ok, claim) => { if (!ok) { console.error(`stack-data: the results no longer support "${claim}" — update the sentence in scripts/stack-data.mjs`); process.exit(2); } };
const cellCmd = (c, id) => `git clone ${REPO} && cd agent-error-repros && node scripts/matrix.mjs cell matrix/${c} ${id} cell.json`;

// ── MCP servers ─────────────────────────────────────────────────────────────────────────────────────────────────────
function mcp() {
  // every case that runs the context-cost bench: the first table, and any later batch (see scripts/add-mcp-server.mjs)
  const c = "mcp-server-context-cost", servers = {};
  const cases = fs.readdirSync(path.join(ROOT, "matrix")).filter((d) => d.startsWith(c) && fs.existsSync(path.join(ROOT, "matrix", d, "result.json"))).sort();
  const j = read(c);
  for (const dir of cases) for (const cell of read(dir).cells) {
    const v = cell.value; if (!v || !v.answered) continue;
    const at = v.package.lastIndexOf("@"), name = v.package.slice(0, at), version = v.package.slice(at + 1);
    if (servers[name] && servers[name].case !== dir) continue;   // the first case that measured a server keeps it
    const s = (servers[name] ??= { version, tools: v.tools, chars: [v.tool_definition_chars, v.tool_definition_chars], instructions_chars: v.instructions_chars, tokens: [v.approx_tokens, v.approx_tokens], cell: null, case: dir });
    s.chars = [Math.min(s.chars[0], v.tool_definition_chars), Math.max(s.chars[1], v.tool_definition_chars)];
    s.tokens = [Math.min(s.tokens[0], v.approx_tokens), Math.max(s.tokens[1], v.approx_tokens)];
    if (cell.os === "ubuntu-latest") s.cell = cell.id;
  }
  must(Object.keys(servers).length >= 1, "at least one MCP server answered");
  return {
    page: `${SITE}/mcp-server-context-cost.html`, case: c, measured: j.measured, reproduce: cellCmd(c, "<cell id>"),
    measure_locally: `git clone ${REPO} && mkdir t && cd t && npm init -y >/dev/null && npm i {package}@{version} && MATRIX_PARAM="{package}" node ../agent-error-repros/matrix/${c}/bench.mjs`,
    limits: [
      "Tokens are an estimate: characters of the tools/list answer plus the server instructions, divided by 4. The character counts are the measurement.",
      "Measured with no credentials and no configuration; a configured server may expose a different tool list.",
      "A client that loads tools lazily or with some tools switched off spends less than this.",
      "Measured at the version shown; another version of the same server may differ.",
    ],
    servers,
  };
}

// ── SDKs ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const SDK = [
  { c: "sdk-refusal-anthropic", eco: "npm", family: "anthropic" }, { c: "sdk-refusal-openai", eco: "npm", family: "openai" },
  { c: "sdk-refusal-langchain", eco: "npm", family: "langchain" }, { c: "sdk-refusal-vercel-v5", eco: "npm", family: "vercel" },
  { c: "sdk-refusal-vercel-v7", eco: "npm", family: "vercel" }, { c: "sdk-refusal-genai", eco: "npm", family: "genai" },
  { c: "sdk-refusal-litellm", eco: "pypi", family: "litellm" },
];
const REFUSAL_FIX = {
  anthropic: 'Check `message.stop_reason === "refusal"` before using the content; the call does not throw.',
  openai: 'Check `choices[0].message.refusal`. `finish_reason` is "stop" on a refusal, so branching on it treats the refusal as a normal empty answer.',
  langchain: 'Check the stop reason on the returned message for "refusal" before using the content; the call does not throw.',
  vercel: 'Check `result.finishReason === "content-filter"` (or `providerMetadata.anthropic.stopDetails.type === "refusal"`); the call does not throw.',
  genai: 'Check `candidates[0].finishReason` (here "SAFETY") and do not rely on `response.text`: it is `undefined`, not an empty string.',
  litellm: "Check `choices[0].message.refusal`; `finish_reason` is \"stop\" on a refusal.",
};
function factsFor(family, c, cells) {
  const by = Object.fromEntries(cells.map((x) => [x.param, x])), out = [];
  const add = (scenario, id, text, fix, extra = {}) => out.push({ id, scenario, level: "pitfall", text, fix, basis: "measured", cell: by[scenario].id, ...extra });
  const r = by.http_200_refusal?.value, e = by.empty_response?.value, s = by.stream_interrupted?.value, u = by.usage_billing_fields?.value, q = by.rate_limit_429?.value;
  if (r && r.throws === false) {
    const lost = r.signal.refusal_field_exists === false;
    add("http_200_refusal", "refusal_is_not_an_error", "An HTTP 200 refusal returns normally; no exception is raised.", lost ? "No exception will tell you; and on this version the refusal field is missing too (next entry)." : REFUSAL_FIX[family]);
    if (lost) add("http_200_refusal", "refusal_field_lost", "The message returned for a refusal has no `refusal` field: `content` is null, `finish_reason` is \"stop\", and nothing in the object says it was a refusal.", "Upgrade (see `boundaries`), or read the raw provider response; with this version a refusal cannot be told from an empty answer.");
    if (family === "langchain" && r.signal.finish_reason == null) add("http_200_refusal", "finish_reason_null_on_refusal", "On a refusal `finish_reason` is null in this version (the stop reason \"refusal\" is still present).", "Read the stop reason, not `finish_reason`.");
  }
  if (e && e.throws === false) add("empty_response", "empty_answer_is_not_an_error", `An HTTP 200 answer with no content returns normally${e.signal.text_outcome === "undefined" ? "; `response.text` is `undefined`" : " with 0 characters of text"}.`, "Treat an empty answer as a failed task explicitly; no exception will tell you.");
  if (s && s.throws) add("stream_interrupted", "stream_cut_error_class", `A stream that ends without its final event throws \`${s.error}\`${s.error_code ? ` (code ${s.error_code})` : ""}${s.error_status != null ? ` with status ${s.error_status}` : ""} after ${s.signal.text_len ?? s.signal.partial_len} characters were already delivered.`, "Do not treat text received before the error as a complete answer; the error class differs between versions, so catch broadly.", { level: "info" });
  if (u) {
    const g = u.signal, parts = [`input ${g.usage_in}`, `output ${g.usage_out}`]; if (g.usage_total != null) parts.push(`total ${g.usage_total}`);
    if (family === "vercel" || family === "langchain") {   // Anthropic-format mock: 100 uncached input, 800 cache-read, 200 cache-write, 50 output (10 thinking)
      const missing = []; if (g.usage_cache_write == null) missing.push("cache-write tokens"); if (g.usage_reasoning == null) missing.push("thinking tokens");
      const incl = g.usage_in === 1100; must(incl || g.usage_in === 100, `${family} usage input is 100 or 1100 for the test response`);
      add("usage_billing_fields", incl ? "usage_input_includes_cache" : "usage_input_excludes_cache",
        `For a provider response with 100 uncached input, 800 cache-read, 200 cache-write and 50 output tokens, this version reports ${parts.join(", ")}: its input figure ${incl ? "includes" : "does NOT include"} the cached tokens${missing.length ? `, and ${missing.join(" and ")} are not in the usage object` : ""}.`,
        incl ? "When pricing, subtract cache-read and cache-write from the input figure before applying the uncached rate, or cached tokens are counted twice." : `When pricing, add cache-read and cache-write on top of the input figure${family === "vercel" ? " (cache-write and thinking are only in `providerMetadata.anthropic`)" : ""}; the total leaves them out.`);
    } else add("usage_billing_fields", "usage_as_reported", `Usage for the test response is reported as ${parts.join(", ")}.`, null, { level: "info" });
  }
  if (q && q.throws) {
    const g = q.signal;
    if (family === "litellm") add("rate_limit_429", "retry_layers_stack", `With \`num_retries=2\`, a server that keeps answering 429 receives ${q.requests} requests, not 3: the \`x-stainless-retry-count\` header reads ${g.retry_count_header_seq} (the OpenAI client's loop, then LiteLLM's own wrapper).`, "Use `max_retries=N` instead of `num_retries=N` for 1+N requests (see `notes` for the local check behind this).");
    else if (g.retry_supported === false) add("rate_limit_429", "no_retry_option", `On HTTP 429 this version makes ${q.requests} request and throws \`${q.error}\`; it has no retry option, and the error has no \`status\` property (the status is only in the message text).`, "Add your own retry with backoff, and parse the status from the message, or upgrade to a version with `httpOptions.retryOptions`.");
    else add("rate_limit_429", "retries_then_throws", `On HTTP 429 with 2 retries configured this version makes ${q.requests} requests about a second apart and then throws \`${q.error}\`.`, null, { level: "info" });
  }
  return out;
}
function sdk() {
  const packages = [];
  for (const { c, eco, family } of SDK) {
    const j = read(c), groups = new Map();
    for (const cell of j.cells) { if (!cell.value) continue; const first = cell.packages.split(",")[0]; (groups.get(first) ?? groups.set(first, []).get(first)).push(cell); }
    for (const [first, cells] of groups) {
      const at = first.lastIndexOf("@"), name = first.slice(0, at), version = first.slice(at + 1);
      let p = packages.find((x) => x.name === name && x.ecosystem === eco);
      if (!p) packages.push((p = { ecosystem: eco, name, family, versions: {} }));
      p.versions[version] = { case: c, measured: j.measured, with: cells[0].packages.split(",").slice(1), reproduce: cellCmd(c, "<cell id>"), facts: factsFor(family, c, cells) };
      const companions = cells[0].packages.split(",").slice(1).map((x) => x.slice(0, x.lastIndexOf("@"))), scenarios = [...new Set(cells.map((x) => x.param))].join(" ");
      p.versions[version].measure_locally = eco === "pypi"
        ? `git clone ${REPO} && cd agent-error-repros/matrix/${c} && python3 -m venv .venv && .venv/bin/pip install ${[name + "=={version}", ...companions].join(" ")} && for s in ${scenarios}; do MATRIX_PARAM=$s .venv/bin/python probe.py; done`
        : `git clone ${REPO} && mkdir t && cd t && cp ../agent-error-repros/matrix/${c}/*.mjs . && npm init -y >/dev/null && npm i ${[name + "@{version}", ...companions].join(" ")} && for s in ${scenarios}; do MATRIX_PARAM=$s node probe.mjs; done`;
    }
  }
  const fact = (name, version, id) => packages.find((p) => p.name === name)?.versions[version]?.facts.find((f) => f.id === id);
  // Hand-written statements. Each is tied to the cells it rests on; the script stops when they no longer hold.
  const lite = packages.find((p) => p.name === "litellm");
  must(fact("litellm", "1.74.15", "refusal_field_lost") && !fact("litellm", "1.114.2", "refusal_field_lost"), "litellm 1.74.15 drops message.refusal and 1.114.2 keeps it");
  lite.boundaries = [{
    id: "refusal_field", fact: "refusal_field_lost", affected: "<=1.106.12", unverified: ">1.106.12 <1.108.0", fixed: ">=1.108.0",
    text: "`message.refusal` is dropped up to 1.106.12 and kept from 1.108.0. Matrix cells measured 1.74.15 (dropped) and 1.114.2 (kept); 1.106.12 and 1.108.0 were checked locally, outside the matrix. Releases between those two were not checked.",
    fix: "Upgrade litellm to 1.108.0 or later.", basis: "local_check",
  }];
  must(fact("litellm", "1.74.15", "retry_layers_stack") && fact("litellm", "1.114.2", "retry_layers_stack"), "litellm num_retries=2 sends 5 requests on both measured versions");
  lite.notes = [{
    id: "retry_setting", basis: "local_check",
    text: "Local check on litellm 1.74.15 and 1.114.2 (openai 3.74.1), same 429 mock, not a matrix cell: `max_retries=2` sent 3 requests (retry-count 0,1,2); `num_retries=1` sent 3 (0,1,0); `num_retries=2` sent 5; `num_retries=3` sent 7; `num_retries=2, max_retries=0` still sent 5; neither option set sent 3.",
  }];
  const ai = packages.find((p) => p.name === "ai");
  must(fact("ai", "5.0.301", "usage_input_excludes_cache") && fact("ai", "7.1.15", "usage_input_includes_cache"), "Vercel AI SDK 5 excludes and 7 includes cached tokens in inputTokens");
  ai.notes = [{ id: "usage_changes_between_majors", basis: "measured", text: "`usage.inputTokens` / `totalTokens` mean different things in ai 5.0.301 (150 total for the test response) and ai 7.1.15 (1,150 total). ai 6 was not measured. Cost code carried across the upgrade changes its result without any error.", }];
  const lc = packages.find((p) => p.name === "@langchain/anthropic");
  must(fact("@langchain/anthropic", "0.3.20", "usage_input_excludes_cache") && fact("@langchain/anthropic", "1.6.10", "usage_input_includes_cache"), "@langchain/anthropic 0.3.20 excludes and 1.6.10 includes cached tokens in input_tokens");
  must(Object.values(lc.versions).every((v) => v.facts.some((f) => /thinking tokens are not/.test(f.text))), "@langchain/anthropic drops thinking tokens on both versions");
  lc.notes = [{ id: "usage_changes_between_versions", basis: "measured", text: "`usage_metadata.input_tokens` / `total_tokens` mean different things in 0.3.20 (150 total for the test response) and 1.6.10 (1,150 total); both leave thinking tokens out. Versions in between were not measured.", }];
  const ga = packages.find((p) => p.name === "@google/genai");
  must(fact("@google/genai", "0.8.0", "no_retry_option") && fact("@google/genai", "3.12.0", "retries_then_throws"), "@google/genai 0.8.0 has no retry and 3.12.0 retries");
  ga.notes = [{ id: "backoff_is_its_own", basis: "source_reading", text: "In 3.12.0 the waits between retries come from the SDK's own exponential backoff (initial delay 1.0 s), not from the `retry-after` header. This is from reading the SDK source; the cells cannot tell the two apart because the mock sent `retry-after: 1`.", }];
  const all = packages.flatMap((p) => Object.values(p.versions)), silent = all.filter((v) => v.facts.some((f) => f.scenario === "http_200_refusal")).length;
  must(silent === all.length, "every measured SDK version returns normally on an HTTP 200 refusal");
  return {
    page: `${SITE}/sdk-refusal-compatibility.html`,
    limits: [
      "Mock-response check: every response came from a mock server on 127.0.0.1 that reproduces documented provider response shapes. No provider API was called. This says what the SDK does when such a response arrives, not how often it arrives.",
      "Only the listed versions were run. For any other version the nearest measured versions are shown and marked as not measured at your version.",
      "The npm package `openai` and the PyPI package `openai` are different libraries; facts are per ecosystem.",
    ],
    packages,
  };
}

const actions = {
  find_existing_request: `${REPO}/issues?q=is%3Aissue+{name}`,
  request_measurement: `${REPO}/issues/new?template=matrix-request.yml&title=matrix%3A+measure+{name}%40{version}`,
  hand_in: `${REPO}/blob/main/MATRIX.md`,
};
const data = { schema: "stack-check/1", repository: REPO, actions, mcp: mcp(), sdk: sdk() };
const text = JSON.stringify(data, null, 1) + "\n", abs = path.join(ROOT, "docs", "stack-check.json");
const have = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
if (process.argv.includes("--check")) { if (have !== text) { console.error("docs/stack-check.json is out of date — run: node scripts/stack-data.mjs"); process.exit(1); } console.log("stack-check.json matches the result files"); }
else if (have === text) console.log("nothing to update");
else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); console.log(`wrote docs/stack-check.json (${text.length} bytes, ${Object.keys(data.mcp.servers).length} MCP servers, ${data.sdk.packages.length} SDK packages)`); }
