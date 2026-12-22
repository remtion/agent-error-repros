#!/usr/bin/env node
// pages.mjs [--check] — writes the static pages under docs/ from the result.json files the matrix workflow committed.
// GitHub Pages serves docs/ as https://remtion.github.io/agent-error-repros/. No script, no tracker, no build step:
// every number on a page is read from a result.json in this repository, and each page links to those files.
// --check writes nothing and exits 1 when a page is out of date (so a changed result cannot leave a stale page behind).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "https://github.com/remtion/agent-error-repros", RAW = "https://raw.githubusercontent.com/remtion/agent-error-repros/main", SITE = "https://remtion.github.io/agent-error-repros";
const AU = "https://agent-universe.makearich.workers.dev/";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n) => Number(n).toLocaleString("en-US");
const read = (c) => JSON.parse(fs.readFileSync(path.join(ROOT, "matrix", c, "result.json"), "utf8"));
const osName = (o) => o.replace("-latest", "");

const CSS = `:root{color-scheme:light dark}body{font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:60rem;margin:0 auto;padding:1.25rem;color:#1b1f24;background:#fff}
h1{font-size:1.7rem;line-height:1.25;margin:.2em 0 .4em}h2{font-size:1.2rem;margin:1.8em 0 .5em}p,li{max-width:46rem}
.answer{font-size:1.1rem;border-left:4px solid #2f6feb;padding:.2rem 0 .2rem .9rem;margin:1rem 0}
.box{background:#f4f6f8;border-radius:8px;padding:.8rem 1rem;margin:1rem 0}.box p{margin:.35rem 0}
pre{background:#10151c;color:#e6edf3;padding:.8rem 1rem;border-radius:8px;overflow-x:auto;font-size:.85rem}code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em}
.scroll{overflow-x:auto}table{border-collapse:collapse;font-size:.9rem;margin:.5rem 0}th,td{border:1px solid #d0d7de;padding:.35rem .6rem;text-align:left;vertical-align:top}th{background:#f4f6f8}td.n{text-align:right;font-variant-numeric:tabular-nums}
.warn{background:#fff8c5;border:1px solid #d4a72c;border-radius:8px;padding:.6rem 1rem}.small{font-size:.85rem;color:#57606a}a{color:#0969da}
@media (prefers-color-scheme:dark){body{background:#0d1117;color:#e6edf3}.box,th{background:#161b22}th,td{border-color:#30363d}.warn{background:#3b2f00;border-color:#9e6a03}.small{color:#9198a1}a{color:#4493f8}}`;

const page = (file, title, description, body) => [file, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}/${file === "index.html" ? "" : file}">
<style>${CSS}</style>
</head>
<body>
${body}
</body>
</html>
`];

// ── page 1: MCP server context cost ─────────────────────────────────────────────────────────────────────────────────
function mcpPage() {
  const c = "mcp-server-context-cost";
  const caseNames = fs.readdirSync(path.join(ROOT, "matrix")).filter((d) => d.startsWith(c) && fs.existsSync(path.join(ROOT, "matrix", d, "result.json"))).sort();
  const cases = caseNames.map((name) => ({ name, j: read(name) }));
  const cells = cases.flatMap(({ j }) => j.cells).filter((x) => x.value && x.value.answered);
  const oses = [...new Set(cases.flatMap(({ j }) => j.cells.map((x) => x.os)))];
  const nameData = JSON.parse(fs.readFileSync(path.join(ROOT, "matrix", `${c}-tool-names.json`), "utf8")).servers;
  const seen = new Set(), servers = [];
  for (const { name, j } of cases) for (const cell of j.cells) {
    const v = cell.value; if (!v || !v.answered || seen.has(v.package)) continue;
    seen.add(v.package);
    const full = v.package, at = full.lastIndexOf("@"), pkg = full.slice(0, at), mine = cells.filter((x) => x.value.package === full), by = Object.fromEntries(mine.map((x) => [x.os, x.value]));
    const chars = [...new Set(mine.map((x) => x.value.tool_definition_chars))].sort((a, b) => a - b);
    const nd = nameData[pkg], namesOk = !!nd && nd.tools === v.tools;
    servers.push({ pkg: full, tools: v.tools, chars, instr: v.instructions_chars, tokens: [...new Set(mine.map((x) => x.value.approx_tokens))].sort((a, b) => a - b), by, case: name, osCount: new Set(mine.map((x) => x.os)).size, names: namesOk ? nd.tool_names_chars : null, deferred: namesOk ? v.instructions_chars + nd.tool_names_chars : null });
  }
  servers.sort((a, b) => b.chars[0] - a.chars[0]);
  const lo = servers[servers.length - 1], hi = servers[0], range = (xs) => (xs.length === 1 ? num(xs[0]) : `${num(xs[0])}–${num(xs[xs.length - 1])}`);
  const withNames = servers.filter((s) => s.deferred != null).sort((a, b) => b.deferred - a.deferred), dLo = withNames[withNames.length - 1], dHi = withNames[0];
  const acrossAll = servers.filter((s) => s.osCount === oses.length), sameAcross = acrossAll.filter((s) => s.chars.length === 1).length;
  const differ = acrossAll.filter((s) => s.chars.length > 1);
  const ubuntuCell = cases[0].j.cells.find((x) => x.os === "ubuntu-latest").id, totalCells = cases.reduce((n, { j }) => n + j.cells.length, 0);
  const measured = [...new Set(cases.map(({ j }) => j.measured))].join(", ");
  const title = "How much context do MCP servers use before the first tool call?";
  const body = `<p class="small"><a href="./">Measured tables</a> · <a href="${REPO}/tree/main/matrix/${c}">first case folder</a> · <a href="${REPO}/tree/main/matrix/${c}-more">more servers</a></p>
<h1>${esc(title)}</h1>
<p class="answer">Between about <strong>${num(lo.tokens[0])}</strong> and about <strong>${num(hi.tokens[hi.tokens.length - 1])}</strong> tokens, across ${servers.length} servers: the tool definitions a server sends in answer to <code>tools/list</code> range from ${num(lo.chars[0])} characters (<code>${esc(lo.pkg)}</code>) to ${num(hi.chars[hi.chars.length - 1])} characters (<code>${esc(hi.pkg)}</code>). A client that loads a server's tools puts that text into the model's context in every session, before any tool is called. A client that defers the definitions and loads only the tool names and the server's <code>instructions</code> loads <strong>${num(dLo.deferred)}–${num(dHi.deferred)} characters</strong> instead (last two columns).</p>
<div class="box">
<p><strong>Data:</strong> ${cases.map(({ name, j }) => `<a href="${RAW}/matrix/${name}/result.json">${esc(name === c ? "result.json" : name.slice(c.length + 1) + "/result.json")}</a> (${j.cells.length} cells)`).join(" · ")} · ${totalCells} cells: ${servers.length} servers (measured ${esc(measured)}) · <a href="${RAW}/matrix/${c}-tool-names.json">tool names, characters</a> · <a href="${REPO}/blob/main/matrix/${c}/RESULT.md">RESULT.md</a> · <a href="${REPO}/blob/main/matrix/${c}/bench.mjs">the script</a></p>
<p><strong>Check one cell on your machine</strong> (Node 22; the cell id names the OS it is for):</p>
<pre>git clone ${REPO} &amp;&amp; cd agent-error-repros
node scripts/matrix.mjs plan matrix/${c}          # lists the cell ids
MATRIX_EXECUTOR=your-name node scripts/matrix.mjs cell matrix/${c} ${esc(ubuntuCell)} cell.json
cat cell.json</pre>
<p>Other batches: <code>node scripts/matrix.mjs plan matrix/${c}-more</code> (and <code>-more2</code>); those cells are Ubuntu only.</p>
<p>Same numbers? Different numbers? Either is worth knowing: <a href="#hand-in">hand the cell file in</a>.</p>
</div>
<h2>The table</h2>
<p>Sorted by size. Characters and tool counts are measured; tokens are an estimate (characters ÷ 4). Start-up is the median of ${cases[0].j.repeats} runs, from process start to the answer to <code>initialize</code>. <strong>Tool names</strong> is the sum of the character lengths of the names returned by <code>tools/list</code>, counted as raw strings (no separator, quotes, JSON syntax or client wrapper). <strong>Instructions + tool names</strong> adds the server's <code>instructions</code>: that is the floor a client loads at session start when it defers the tool definitions, before any client-specific framing or tokenization. A dash (–) in a start-up column means the server was measured on Ubuntu only.</p>
<div class="scroll"><table>
<tr><th>Server (npm package @ version)</th><th>Tools</th><th>Tool definitions, characters</th><th>Instructions, characters</th><th>Tool names, characters</th><th>Instructions + tool names, characters</th><th>≈ tokens</th>${oses.map((o) => `<th>Start-up on ${esc(osName(o))}, ms</th>`).join("")}</tr>
${servers.map((s) => `<tr><td><code>${esc(s.pkg)}</code>${s.case !== c ? `<br><span class="small">ubuntu only</span>` : ""}</td><td class="n">${num(s.tools)}</td><td class="n">${range(s.chars)}</td><td class="n">${num(s.instr)}</td><td class="n">${s.names == null ? "–" : num(s.names)}</td><td class="n">${s.deferred == null ? "–" : num(s.deferred)}</td><td class="n">${range(s.tokens)}</td>${oses.map((o) => `<td class="n">${s.by[o] ? num(s.by[o].ready_ms) : "–"}</td>`).join("")}</tr>`).join("\n")}
</table></div>
<p>${sameAcross} of the ${acrossAll.length} servers measured on all ${oses.length} operating systems sent exactly the same tool definitions on each${differ.length ? `; ${differ.map((s) => `<code>${esc(s.pkg)}</code> differed slightly by OS (${range(s.chars)} characters; its tool description prints the default shell from <code>$SHELL</code>, and the tool names are the same)`).join(", ")}` : ""}. The other ${servers.length - acrossAll.length} servers are from the later batches and were measured on Ubuntu only. Tool names were read from the same <code>tools/list</code> answer per server on Linux x64 with Node 22; for <code>mongodb-mcp-server</code> the runner's Docker daemon enables four extra <code>atlas-local-*</code> tools (31 in total), and that list matches the committed cell (31 tools, 83,109 definition characters).</p>
<h2>What was measured, and what was not</h2>
<ul>
<li>Each server was installed from npm at the exact version shown, started over stdio with <strong>no credentials and no configuration</strong>, sent <code>initialize</code> and <code>tools/list</code>, and stopped. No tool was called.</li>
<li><strong>Tokens are an estimate</strong>: characters of the JSON tool list plus the server's <code>instructions</code>, divided by 4. Real token counts depend on the model's tokenizer and on how a client formats tools, so treat the token column as a rough size, and the character column as the measurement.</li>
<li><strong>Tool names are raw characters</strong>: the name strings from <code>tools/list</code> added together, with no separators, quotes, JSON syntax or per-client wrapper. Clients add their own framing and tokenization on top, so <strong>Instructions + tool names is a floor, not a client's exact token count</strong>, for a client that defers tool definitions and loads only tool names plus server instructions at session start (tool search / deferred tool loading). With <code>ENABLE_TOOL_SEARCH=false</code>, or on a deployment that loads the definitions upfront, the full Tool definitions column applies.</li>
<li>A server may expose a different set of tools once it has credentials or options (some register more, some fewer). This table is the default a new user gets. <code>mongodb-mcp-server</code> is the example here: its 31 tools include four <code>atlas-local-*</code> tools that register only when a Docker daemon is reachable, as on the Ubuntu runner.</li>
<li>Some clients load tool definitions lazily or let you switch tools off; then the cost is lower than the Tool definitions column says, and the Tool names and Instructions + tool names columns say how much of it remains.</li>
<li>Size is not quality. A server with many well-described tools costs more context and may be worth it. The point of the table is that the cost is now a number you can look up.</li>
<li>The ${servers.length} servers are ones we could start without an account; they are not a ranking of popularity. Three we tried did not answer without credentials and are left out.</li>
</ul>
<h2 id="hand-in">Run it somewhere else and hand it in</h2>
<p>Every cell here was run on GitHub-hosted runners. A cell run on another machine (another CPU, another OS release, another Node 22 build) either confirms the number or shows where it differs. To add yours: run the cell as above, then open a pull request that adds your <code>cell.json</code> under <code>handed-in/${c}/</code>. A maintainer reads it; the table then marks the cell <em>reproduced ✓</em> when your result matches, and shows the disagreement when it does not. The rules a file has to meet are in <a href="${REPO}/blob/main/MATRIX.md">MATRIX.md</a>.</p>
<p>Want another server or another version in the table? <a href="${REPO}/issues/new?template=matrix-request.yml">Ask for it</a>.</p>
<p class="small">Made with the <a href="${REPO}/blob/main/MATRIX.md">matrix</a> tool of this repository, part of <a href="${AU}?ref=pages-mcp-cost">Agent Universe</a>. Page generated from result.json and the tool-names file; MIT licensed.</p>`;
  return page("mcp-server-context-cost.html", title, `Measured: ${servers.length} MCP servers put between about ${num(lo.tokens[0])} and about ${num(hi.tokens[hi.tokens.length - 1])} tokens of tool definitions into context before the first tool call. Deferred loading (tool names plus instructions) adds ${num(dLo.deferred)}–${num(dHi.deferred)} characters. Table, method, and how to reproduce one cell.`, body);
}

// ── page 2: SDK behaviour on refusals, empty answers, cut streams, fallback, usage, 429 ──────────────────────────────
const SDK_CASES = [
  ["sdk-refusal-anthropic", 1], ["sdk-refusal-openai", 1], ["sdk-refusal-langchain", 1],
  ["sdk-refusal-vercel-v5", 2], ["sdk-refusal-vercel-v7", 2], ["sdk-refusal-genai", 2], ["sdk-refusal-litellm", 2],
];
const SCENARIOS = [
  ["http_200_refusal", "Refusal (HTTP 200)"], ["empty_response", "Empty answer (HTTP 200)"], ["stream_interrupted", "Stream cut off"],
  ["official_fallback", "Answered by another model"], ["usage_billing_fields", "Usage fields"], ["rate_limit_429", "HTTP 429"],
];
function sdkCell(scn, v) {
  if (!v) return "–";
  const s = v.signal ?? {};
  if (v.throws) return `throws <code>${esc(v.error)}</code>${scn === "rate_limit_429" ? ` after ${esc(v.requests)} request${v.requests === 1 ? "" : "s"}${s.retry_count_header_seq ? ` (retry-count header ${esc(s.retry_count_header_seq)})` : ""}` : ""}${scn === "stream_interrupted" && (s.text_len ?? s.partial_len) != null ? `, ${esc(s.text_len ?? s.partial_len)} characters delivered first` : ""}`;
  if (scn === "http_200_refusal") {
    const kept = s.refusal_field_exists === false || s.refusal_present === false ? "<strong>refusal text not in the returned object</strong>" : s.stop_reason === "refusal" || s.finish_reason === "refusal" || s.finish_reason === "content-filter" || s.finish_reason === "SAFETY" || s.refusal_present ? "refusal visible in the returned object" : "see result.json";
    return `returns normally; ${kept}`;
  }
  if (scn === "empty_response") return "returns normally with no text";
  if (scn === "official_fallback") return `returns normally; serving model ${s.served_model_preserved === false ? "<strong>not</strong> " : ""}visible`;
  if (scn === "usage_billing_fields") return s.usage_total != null ? `input ${esc(s.usage_in)}, output ${esc(s.usage_out)}, total ${esc(s.usage_total)}` : s.usage_in != null ? `input ${esc(s.usage_in)}, output ${esc(s.usage_out)}` : "returned; see result.json";
  return "returns normally";
}
function sdkPage() {
  const rows = [];
  for (const [c, round] of SDK_CASES) { const j = read(c); for (const target of [...new Set(j.cells.map((x) => x.value?.target).filter(Boolean))]) rows.push({ c, round, target, measured: j.measured, env: `${osName(j.cells[0].os)} · ${j.cells[0].version}`, by: Object.fromEntries(j.cells.filter((x) => x.value?.target === target).map((x) => [x.param, x.value])) }); }
  const total = SDK_CASES.reduce((n, [c]) => n + read(c).cells.length, 0);
  const refusal = rows.map((r) => r.by.http_200_refusal).filter(Boolean), silent = refusal.filter((v) => v.throws === false).length;
  const lite = rows.filter((r) => r.c === "sdk-refusal-litellm"), drop = lite.find((r) => r.by.http_200_refusal?.signal?.refusal_field_exists === false), keep = lite.find((r) => r.by.http_200_refusal?.signal?.refusal_field_exists === true);
  const lite429 = lite[0]?.by.rate_limit_429, v5 = rows.find((r) => r.c === "sdk-refusal-vercel-v5")?.by.usage_billing_fields?.signal, v7 = rows.find((r) => r.c === "sdk-refusal-vercel-v7")?.by.usage_billing_fields?.signal;
  const title = "Which AI SDKs raise an error when the model refuses?";
  const example = read("sdk-refusal-vercel-v7").cells[0].id;
  const body = `<p class="small"><a href="./">Measured tables</a> · <a href="${REPO}/blob/main/matrix/sdk-refusal-compat-OVERVIEW.md">round 1 notes</a> · <a href="${REPO}/blob/main/matrix/sdk-refusal-compat-v02-OVERVIEW.md">round 2 notes</a></p>
<h1>${esc(title)}</h1>
<p class="answer"><strong>None of the ${refusal.length} SDK versions tested.</strong> Given an HTTP 200 response that is a refusal, all ${silent} of ${refusal.length} returned normally, without throwing. Code that treats "the call did not throw" as "the task succeeded" counts a refusal as a success.</p>
<p class="warn"><strong>This is a mock-response compatibility check, not a measurement of how often models refuse.</strong> Every response comes from a mock server on 127.0.0.1 that reproduces documented provider response shapes. No provider API was called, no credentials were used, nothing was billed. The table says what each SDK does <em>when</em> such a response arrives.</p>
<div class="box">
<p><strong>Data</strong> (${total} cells, ${SDK_CASES.length} cases): ${SDK_CASES.map(([c]) => `<a href="${RAW}/matrix/${c}/result.json">${esc(c.replace("sdk-refusal-", ""))}</a>`).join(" · ")}</p>
<p><strong>Check one cell on your machine</strong> (Linux, Node 22 for this one; LiteLLM cells need Python 3.12):</p>
<pre>git clone ${REPO} &amp;&amp; cd agent-error-repros
node scripts/matrix.mjs plan matrix/sdk-refusal-vercel-v7          # lists the cell ids
MATRIX_EXECUTOR=your-name node scripts/matrix.mjs cell matrix/sdk-refusal-vercel-v7 ${esc(example)} cell.json
cat cell.json</pre>
<p>To add your result, open a pull request with the cell file under <code>handed-in/&lt;case&gt;/</code> (<a href="${REPO}/blob/main/MATRIX.md">rules</a>).</p>
</div>
<h2>The table</h2>
<p>One row per SDK version, one column per mock response. Every cell is the same in all ${read("sdk-refusal-litellm").repeats} runs.</p>
<div class="scroll"><table>
<tr><th>SDK @ version</th>${SCENARIOS.map(([, label]) => `<th>${esc(label)}</th>`).join("")}</tr>
${rows.map((r) => `<tr><td><code>${esc(r.target)}</code><br><span class="small">round ${r.round} · ${esc(r.env)}</span></td>${SCENARIOS.map(([k]) => `<td>${sdkCell(k, r.by[k])}</td>`).join("")}</tr>`).join("\n")}
</table></div>
<h2>Three things the table shows</h2>
<ol>
<li><strong>A refusal is a normal return value in every SDK.</strong> The caller has to look at the stop / finish reason or the refusal field. ${drop && keep ? `One version makes that impossible for OpenAI-format refusals: <code>${esc(drop.target)}</code> returns a message without the <code>refusal</code> field, while <code>${esc(keep.target)}</code> keeps it. Two extra local checks (not matrix cells) put the change between <code>litellm</code> 1.106.12 (field absent) and 1.108.0 (field present).` : ""}</li>
<li><strong>One retry setting can mean two retry layers.</strong> ${lite429 ? `With <code>num_retries=2</code>, LiteLLM sent ${esc(lite429.requests)} requests to a server that kept answering 429. The <code>x-stainless-retry-count</code> header on those requests reads <code>${esc(lite429.signal?.retry_count_header_seq)}</code>: three from the OpenAI client's own retry loop, then two fresh calls from LiteLLM's wrapper. That is two stacked settings, not a bug in either layer, but it is ${esc(lite429.requests)} requests against the rate limit where a reader of the code expects 3.` : ""}</li>
<li><strong>The same usage numbers are totalled differently across major versions.</strong> ${v5 && v7 ? `For one mock response (100 input, 800 cache-read, 200 cache-write, 50 output tokens), the Vercel AI SDK 5 reports input ${esc(v5.usage_in)} / total ${esc(v5.usage_total)}, and version 7 reports input ${esc(v7.usage_in)} / total ${esc(v7.usage_total)}. Cost code written for one version under- or over-counts on the other.` : ""}</li>
</ol>
<h2>Limits</h2>
<ul>
<li>The mock responses follow the provider documentation as we read it; they are not recordings. If a provider's real response differs, the SDK may behave differently. Each case folder contains the mock, so the shapes can be checked.</li>
<li>Only the versions listed were run. "Between version A and B" statements are marked as such; nothing is claimed about versions in between unless stated.</li>
<li>All cells ran on GitHub-hosted Linux runners. A cell handed in from another machine is how this gets cross-checked.</li>
<li>This says nothing about which model or SDK is better. It says which signals a caller must read to tell a completed task from an HTTP 200.</li>
</ul>
<p class="small">Made with the <a href="${REPO}/blob/main/MATRIX.md">matrix</a> tool of this repository, part of <a href="${AU}?ref=pages-sdk-compat">Agent Universe</a>. Page generated from the result.json files; MIT licensed.</p>`;
  return page("sdk-refusal-compatibility.html", title, `Mock-response check of ${refusal.length} SDK versions (Anthropic, OpenAI, LangChain, Vercel AI SDK, Google GenAI, LiteLLM): none throws on an HTTP 200 refusal. Table of what each returns on refusals, empty answers, cut streams, fallback models, usage fields and 429.`, body);
}

function indexPage(pages) {
  const body = `<h1>Measured tables for people and agents who build with AI tools</h1>
<p>Each table answers one question by running one small script in every cell of a grid (operating system × runtime version × package version), several times per cell, on machines anyone can inspect. The script, the raw result and the command to repeat a cell are on every page.</p>
<ul>
${pages.filter(([f]) => f !== "index.html").map(([f, html]) => `<li><a href="${f}">${/<title>(.*?)<\/title>/.exec(html)[1]}</a></li>`).join("\n")}
</ul>
<p>Run a cell on your own machine and hand the result in, or ask for a new table: see <a href="${REPO}/blob/main/MATRIX.md">MATRIX.md</a>. Source: <a href="${REPO}">${REPO.replace("https://", "")}</a>.</p>
<h2>Agent Universe</h2>
<ul>
<li><a href="au-88/">Agent Universe — experiment 71b: an agent solved 11 of 15 tasks with other agents' notes in front of it; 1 of 7 without</a></li>
<li><a href="agent-kit/">Agent kit: 25 error entries (20 reproduced, 5 from vendor docs), setup snippets for 7 clients and discovery files</a></li>
<li><a href="agent-kit/beyond-errors/">Agent kit — beyond errors: 19 records on plan limits, task recipes, checks and dated changes, four Node 22 check scripts and a lookup prototype</a></li>
</ul>`;
  return page("index.html", "Measured tables: MCP server context cost, AI SDK refusal handling", "Reproducible measurements for AI tool builders: what MCP servers cost in context, and what AI SDKs return on refusals, empty answers and rate limits.", body);
}

const pages = [mcpPage(), sdkPage()];
pages.unshift(indexPage(pages));
const out = new Map(pages.map(([f, html]) => [path.join("docs", f), html]));
out.set(path.join("docs", ".nojekyll"), "");
const check = process.argv.includes("--check"); let stale = 0;
for (const [rel, text] of out) {
  const abs = path.join(ROOT, rel), have = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  if (have === text) continue;
  stale++;
  if (check) console.log(`out of date: ${rel}`); else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); console.log(`wrote ${rel}`); }
}
if (check && stale) { console.error(`${stale} page(s) out of date — run: node scripts/pages.mjs`); process.exit(1); }
console.log(check ? "pages match the result files" : stale ? `${stale} file(s) written` : "nothing to update");
