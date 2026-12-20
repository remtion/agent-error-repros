#!/usr/bin/env node
// matrix.mjs — run one small script in every cell of a grid and fold the results into one table.
//
// A cell is one combination of: OS × runtime version × package versions × param. The first use is reproducing a
// bug across versions, but nothing here is specific to bugs: the same grid measures speed or cost (aggregate "median"),
// or checks the same thing for many inputs (the "params" axis: URLs, prompts, file names, regions an executor covers).
//
//   node scripts/matrix.mjs validate <case dir>                  check case.json; exit 1 with reasons
//   node scripts/matrix.mjs plan     <case dir>                  print the grid as JSON (GitHub Actions matrix form)
//   node scripts/matrix.mjs cell     <case dir> <cell id> <out>  run one cell on this machine and write its cell file
//   node scripts/matrix.mjs table    <case dir> <dir> [<dir>...]  fold every cell file and review file found into RESULT.md + result.json
//
// The script prints ONE line of JSON (an object) as its last line of stdout. That line is the cell's result.
//   aggregate "exact"  (default)  a cell counts only when every run printed the same line
//   aggregate "median"            numeric fields become the median (min–max kept); other fields must be the same in every run
//   aggregate "tally"             for work that may end differently each time (a model doing a task): every run is counted
//                                 by its outcome code, and cost_usd is summed
//
// Outcome codes (the "outcome" field of a result line; optional except with "tally"):
//   PASS  REFUSAL_API  REFUSAL_TEXT  INCOMPLETE  INCORRECT  TRUNCATED  ERROR  UNCERTAIN
// Cost fields, when the script knows them: cost_usd (number), cost_basis ("billed" from an invoice or usage record,
// otherwise "estimated"), billed_on_refusal (true when a refused run was still charged), model_requested, model_served.
//
// Two different check marks:
//   reproduced ✓n   n different EXECUTORS ran the cell and got the same result
//   reviewed ✓n     n different REVIEWERS (none of them an executor of that cell) looked at the result and gave it the
//                   same outcome code; a review file is {"kind":"review","id":"<cell id>","reviewer":"<name>","outcome":"<code>"}
//                   (add "executor" and "run" to review one run of a tally cell). Reviewers who disagree make it UNCERTAIN.
//
// A cell file is the whole contract between whoever runs a cell and the table: any executor (a GitHub runner, a team
// agent's machine, later an outside agent) that can write this file can contribute. When several executors hand in the
// same cell, "exact" cells count only if all of them agree — that is the cross-check.
// Everything read from a cell file is treated as data: it is length-capped and escaped before it reaches the table.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export const LIMITS = { cells: 60, packages: 12, repeatsMax: 10, timeoutS: 600, params: 30, paramChars: 200, osList: ["ubuntu-latest", "macos-latest", "windows-latest"], valueChars: 400, fileBytes: 200_000 };
const KINDS = ["repro", "benchmark", "check"];
export const OUTCOMES = ["PASS", "REFUSAL_API", "REFUSAL_TEXT", "INCOMPLETE", "INCORRECT", "TRUNCATED", "ERROR", "UNCERTAIN"];
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;   // npm / PyPI package name
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;                  // exact versions only: no ranges, tags or URLs
const RUNTIME_VERSION = /^\d+(\.\d+)?$/;                             // "22" or "3.13"
const SCRIPT = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(mjs|js|py)$/;          // a file in the case folder, nothing else
const EXECUTOR = /^[a-z0-9][a-z0-9._-]{0,39}$/;

export function validate(dir) {
  const problems = [];
  let c; try { c = JSON.parse(fs.readFileSync(path.join(dir, "case.json"), "utf8")); } catch (e) { return { problems: [`case.json: ${e.message}`], spec: null }; }
  const str = (k, max) => typeof c[k] === "string" && c[k].length > 0 && c[k].length <= max;
  if (!str("title", 140)) problems.push("title: 1-140 characters");
  if (!str("question", 300)) problems.push("question: what the table answers, 1-300 characters");
  if (!KINDS.includes(c.kind ?? "repro")) problems.push(`kind: one of ${KINDS.join(", ")}`);
  if (c.source !== "own" && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(issues|pull|discussions)\/\d+$/.test(c.source ?? "")) problems.push('source: a github.com issue, pull request or discussion URL, or "own"');
  if (!["node", "python"].includes(c.runtime)) problems.push('runtime: "node" or "python"');
  if (!Array.isArray(c.versions) || !c.versions.length || !c.versions.every((v) => typeof v === "string" && RUNTIME_VERSION.test(v))) problems.push('versions: runtime versions such as ["20","22","24"] or ["3.12","3.13"]');
  if (!Array.isArray(c.os) || !c.os.length || !c.os.every((o) => LIMITS.osList.includes(o))) problems.push(`os: some of ${LIMITS.osList.join(", ")}`);
  if (typeof c.script !== "string" || !SCRIPT.test(c.script) || !fs.existsSync(path.join(dir, c.script))) problems.push("script: the name of a .mjs, .js or .py file in the case folder");
  else if ((c.runtime === "python") !== c.script.endsWith(".py")) problems.push("script: a .py file for python, a .mjs/.js file for node");
  const pk = c.packages ?? {};
  if (typeof pk !== "object" || Array.isArray(pk) || Object.keys(pk).length > LIMITS.packages) problems.push(`packages: at most ${LIMITS.packages} packages, each with a list of exact versions`);
  else for (const [name, list] of Object.entries(pk)) {
    if (!NAME.test(name)) problems.push(`packages: "${name}" is not a registry package name`);
    if (!Array.isArray(list) || !list.length || !list.every((v) => typeof v === "string" && VERSION.test(v))) problems.push(`packages.${name}: exact versions only, such as "1.2.3"`);
  }
  const params = c.params ?? [];
  if (!Array.isArray(params) || params.length > LIMITS.params || !params.every((p) => typeof p === "string" && p.length > 0 && p.length <= LIMITS.paramChars && !/[\r\n\0]/.test(p)) || new Set(params).size !== params.length) problems.push(`params: up to ${LIMITS.params} different one-line strings of at most ${LIMITS.paramChars} characters`);
  const t = c.timeout_s ?? 120, repeats = c.repeats ?? 3, aggregate = c.aggregate ?? "exact";
  if (!Number.isInteger(t) || t < 1 || t > LIMITS.timeoutS) problems.push(`timeout_s: 1 to ${LIMITS.timeoutS}`);
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > LIMITS.repeatsMax) problems.push(`repeats: 1 to ${LIMITS.repeatsMax}`);
  if (!["exact", "median", "tally"].includes(aggregate)) problems.push('aggregate: "exact", "median" or "tally"');
  if (aggregate === "exact" && repeats < 2) problems.push('repeats: at least 2 when aggregate is "exact" (one run cannot agree with itself)');
  if (!str("reviewed_by", 60)) problems.push("reviewed_by: the maintainer who read every file in this folder before it was merged");
  for (const f of fs.readdirSync(dir)) {
    const st = fs.lstatSync(path.join(dir, f));
    if (st.isSymbolicLink() || st.isDirectory()) problems.push(`${f}: only plain files in a case folder`);
    else if (st.size > LIMITS.fileBytes) problems.push(`${f}: larger than ${LIMITS.fileBytes} bytes`);
  }
  if (problems.length) return { problems, spec: null };
  const spec = { title: c.title, question: c.question, kind: c.kind ?? "repro", source: c.source, runtime: c.runtime, versions: c.versions, os: c.os, script: c.script, packages: pk, params, timeout_s: t, repeats, aggregate, reviewed_by: c.reviewed_by };
  const n = plan(spec).length;
  return n > LIMITS.cells ? { problems: [`${n} cells; the limit is ${LIMITS.cells}`], spec: null } : { problems: [], spec };
}

// short and file-name safe: a long package list becomes a hash, so cell ids stay usable as artifact names
const pkgId = (c) => { const s = (c.join("_") || "none").replace(/[^A-Za-z0-9._-]/g, "-"); return s.length <= 48 ? s : `pk${createHash("sha1").update(c.join(",")).digest("hex").slice(0, 8)}`; };
export function plan(spec) {
  let combos = [[]];
  for (const [name, list] of Object.entries(spec.packages)) combos = combos.flatMap((c) => list.map((v) => [...c, `${name}@${v}`]));
  const params = spec.params.length ? spec.params.map((p, i) => ({ p, i })) : [{ p: null, i: -1 }];
  const cells = [];
  for (const o of spec.os) for (const v of spec.versions) for (const c of combos) for (const { p, i } of params)
    cells.push({ os: o, version: v, packages: c.join(",") || "-", param: p ?? "", id: [o.replace("-latest", ""), v, pkgId(c), ...(i >= 0 ? [`p${i}`] : [])].join("_") });
  return cells;
}

function lastJsonLine(text) {
  const lines = String(text ?? "").trim().split(/\r?\n/);
  try { const v = JSON.parse(lines[lines.length - 1] ?? ""); return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Fold the result lines of several runs into one value, or null when they cannot be folded. */
export function fold(lines, aggregate, runs = []) {
  if (aggregate === "tally") {
    if (!lines.length) return null;
    const outcomes = {}; let cost = 0, anyCost = false, billed = true, billedOnRefusal = false;
    lines.forEach((l, i) => {
      const code = l === null ? (runs[i]?.timed_out ? "INCOMPLETE" : "ERROR") : OUTCOMES.includes(l.outcome) ? l.outcome : "UNCERTAIN"; // a line without a known code is not a pass
      outcomes[code] = (outcomes[code] ?? 0) + 1;
      if (l && typeof l.cost_usd === "number" && Number.isFinite(l.cost_usd) && l.cost_usd >= 0) { cost += l.cost_usd; anyCost = true; if (l.cost_basis !== "billed") billed = false; if (code.startsWith("REFUSAL") && (l.cost_usd > 0 || l.billed_on_refusal === true)) billedOnRefusal = true; }
      else if (l && l.billed_on_refusal === true && code.startsWith("REFUSAL")) billedOnRefusal = true;
    });
    return { outcomes, runs: lines.length, ...(anyCost ? { cost_usd: Math.round(cost * 1e6) / 1e6, cost_basis: billed ? "billed" : "estimated" } : {}), ...(billedOnRefusal ? { billed_on_refusal: true } : {}) };
  }
  if (!lines.length || lines.some((l) => l === null)) return null;
  if (lines.some((l) => "outcome" in l && !OUTCOMES.includes(l.outcome))) return null; // an outcome field must carry a known code
  if (aggregate === "exact") { const first = JSON.stringify(lines[0]); return lines.every((l) => JSON.stringify(l) === first) ? lines[0] : null; }
  const out = {};
  for (const k of Object.keys(lines[0])) {
    const vals = lines.map((l) => l[k]);
    if (vals.every((v) => typeof v === "number" && Number.isFinite(v))) { out[k] = median(vals); if (Math.min(...vals) !== Math.max(...vals)) out[`${k}_range`] = `${Math.min(...vals)}–${Math.max(...vals)}`; }
    else if (vals.every((v) => JSON.stringify(v) === JSON.stringify(vals[0]))) out[k] = vals[0];
    else return null; // a non-numeric field that differs between runs: the cell has no single answer
  }
  return out;
}

export function runCell(dir, spec, cell, env = process.env) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "cell-"));
  for (const f of fs.readdirSync(dir)) if (f !== "RESULT.md" && f !== "result.json") fs.copyFileSync(path.join(dir, f), path.join(work, f));
  const list = cell.packages === "-" ? [] : cell.packages.split(",");
  const py = process.platform === "win32" ? "python" : "python3";
  let install = { ok: true, note: "" };
  if (list.length) {
    const r = spec.runtime === "node"
      ? (fs.writeFileSync(path.join(work, "package.json"), '{"private":true,"type":"module"}\n'), spawnSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--silent", ...list], { cwd: work, encoding: "utf8", shell: process.platform === "win32", timeout: 600_000 })) // Windows install of 12 packages ran to ~300 s
      : spawnSync(py, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--target", path.join(work, "_deps"), ...list.map((p) => p.replace(/@(?=[^@]*$)/, "=="))], { cwd: work, encoding: "utf8", timeout: 600_000 });
    if (r.status !== 0) install = { ok: false, note: String(r.stderr || r.error?.message || "install failed").trim().split(/\r?\n/).pop().slice(0, 200) };
  }
  const runs = [], childEnv = { ...env, MATRIX_PARAM: cell.param, MATRIX_CELL_ID: cell.id, ...(spec.runtime === "python" ? { PYTHONPATH: path.join(work, "_deps") } : {}) };
  if (install.ok) for (let i = 0; i < spec.repeats; i++) {
    const t0 = Date.now();
    const r = spawnSync(spec.runtime === "node" ? process.execPath : py, [spec.script], { cwd: work, encoding: "utf8", timeout: spec.timeout_s * 1000, env: childEnv });
    runs.push({ exit: r.status, timed_out: r.error?.code === "ETIMEDOUT", line: lastJsonLine(r.stdout), seconds: Math.round((Date.now() - t0) / 100) / 10 });
  }
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows: a killed install may still hold a file */ }
  const value = install.ok ? fold(runs.map((r) => r.line), spec.aggregate, runs) : null;
  const actual = spec.runtime === "node" ? process.version : String(spawnSync(py, ["--version"], { encoding: "utf8" }).stdout).trim();
  const executor = EXECUTOR.test(env.MATRIX_EXECUTOR ?? "") ? env.MATRIX_EXECUTOR : "local";
  return { id: cell.id, executor, os: cell.os, version: cell.version, packages: cell.packages, param: cell.param, platform: `${process.platform} ${process.arch}`, os_release: os.release(), runtime: actual, install, runs, value };
}

const cap = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));
const md = (s) => cap(s, LIMITS.valueChars).replace(/[\r\n]+/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/`/g, "'").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
const fields = (v) => "`" + md(Object.entries(v).map(([k, x]) => `${k}=${typeof x === "object" ? JSON.stringify(x) : x}`).join(" ")) + "`";

const money = (n) => "$" + (n >= 1 ? n.toFixed(2) : n.toPrecision(3).replace(/\.?0+$/, ""));
const tallyText = (v) => [...OUTCOMES.filter((c) => v.outcomes[c]).map((c) => (c === "PASS" ? `PASS ${v.outcomes[c]}/${v.runs}` : `${c} ${v.outcomes[c]}`)), ...(v.outcomes.PASS ? [] : [`PASS 0/${v.runs}`]).slice(0, 1), ...(typeof v.cost_usd === "number" ? [`${money(v.cost_usd)} ${v.cost_basis === "billed" ? "billed" : "est."}`] : []), ...(v.billed_on_refusal ? ["charged on refusal"] : [])].join(" · ");

/** Agreed outcome of the reviews of one thing: {outcome, n} when ≥ 1 reviewer; outcome is UNCERTAIN when they differ. */
function reviewOf(list, executors) {
  const by = new Map();
  for (const r of list) if (EXECUTOR.test(r.reviewer ?? "") && OUTCOMES.includes(r.outcome) && !executors.includes(r.reviewer)) by.set(r.reviewer, r.outcome); // a review by the cell's own executor does not count
  if (!by.size) return null;
  const codes = [...new Set(by.values())];
  return { outcome: codes.length === 1 ? codes[0] : "UNCERTAIN", n: by.size, agreed: codes.length === 1 };
}

/** One table entry from every cell file handed in for that cell (possibly by several executors) and its reviews. */
export function merge(files, aggregate, reviews = []) {
  const none = { value: null, executors: [], reproduced: 0, reviewed: 0 };
  if (!files.length) return { ...none, text: "not run" };
  const executors = [...new Set(files.map((f) => (EXECUTOR.test(f.executor ?? "") ? f.executor : "unknown")))], base = { ...none, executors };
  if (files.every((f) => f.install && f.install.ok === false)) return { ...base, text: "install failed" };
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (aggregate === "tally") {
    // every run of every executor is one unit of work; a run's outcome can be replaced by reviewers who agree on it
    const lines = [], runs = []; let reviewedRuns = 0, uncertain = 0;
    for (const f of files) (Array.isArray(f.runs) ? f.runs : []).forEach((r, i) => {
      let line = isObj(r?.line) ? { ...r.line } : null;
      const rv = reviewOf(reviews.filter((x) => x.executor === f.executor && x.run === i), executors);
      if (rv && (rv.n >= 2 || !rv.agreed)) { line = { ...(line ?? {}), outcome: rv.outcome }; if (rv.agreed) reviewedRuns++; else uncertain++; }
      lines.push(line); runs.push(r ?? {});
    });
    const v = fold(lines, "tally", runs);
    if (!v) return { ...base, text: "no runs" };
    return { ...base, value: v, reproduced: executors.length >= 2 ? executors.length : 0, reviewed: reviewedRuns, text: tallyText(v) + (executors.length > 1 ? ` · ${executors.length} executors` : "") + (reviewedRuns ? ` · ${reviewedRuns} run${reviewedRuns > 1 ? "s" : ""} reviewed ✓` : "") + (uncertain ? ` · ${uncertain} disputed` : "") };
  }
  const values = files.map((f) => (isObj(f.value) ? f.value : null));
  if (values.some((v) => v === null)) {
    const runs = files.flatMap((f) => (Array.isArray(f.runs) ? f.runs : []));
    const why = runs.some((r) => r?.timed_out) ? "timed out" : runs.length && runs.every((r) => r?.line == null) ? `no result line (exit ${md([...new Set(runs.map((r) => r?.exit))].join("/"))})` : "runs disagree";
    return { ...base, text: why };
  }
  let v;
  if (aggregate === "exact") { if (!values.every((x) => JSON.stringify(x) === JSON.stringify(values[0]))) return { ...base, text: `executors disagree (${md(executors.join(", "))})` }; v = values[0]; }
  else { v = values.length === 1 ? values[0] : fold(values.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !k.endsWith("_range")))), "median"); if (!v) return { ...base, text: `executors disagree (${md(executors.join(", "))})` }; }
  const reproduced = executors.length >= 2 ? executors.length : 0;
  const rv = reviewOf(reviews.filter((x) => x.run === undefined), executors);
  let marks = reproduced ? ` · reproduced ✓${reproduced}` : "", reviewed = 0;
  if (rv) {
    if (!rv.agreed) { v = { ...v, outcome: "UNCERTAIN" }; marks += ` · reviewers disagree (${rv.n})`; }
    else if (rv.n >= 2) { reviewed = rv.n; marks += rv.outcome === v.outcome || !("outcome" in v) ? ` · reviewed ✓${rv.n}` : ` · reviewed ✓${rv.n}: was ${md(v.outcome)}`; v = { ...v, outcome: rv.outcome }; }
    else marks += " · 1 review (needs a second)";
  }
  return { ...base, value: v, reproduced, reviewed, text: fields(v) + marks };
}

/** Totals over every cell that carries outcome codes: one unit per exact cell, one per run for tally cells. */
export function summarize(mergedList) {
  const outcomes = {}; let units = 0, cost = 0, anyCost = false, billed = true, billedOnRefusal = false;
  for (const m of mergedList) {
    const v = m.value; if (!v) continue;
    if (v.outcomes && typeof v.runs === "number") { for (const [c, n] of Object.entries(v.outcomes)) if (OUTCOMES.includes(c)) { outcomes[c] = (outcomes[c] ?? 0) + n; units += n; } }
    else if (OUTCOMES.includes(v.outcome)) { outcomes[v.outcome] = (outcomes[v.outcome] ?? 0) + 1; units += 1; }
    else continue;
    if (typeof v.cost_usd === "number" && Number.isFinite(v.cost_usd)) { cost += v.cost_usd; anyCost = true; if (v.cost_basis !== "billed") billed = false; }
    if (v.billed_on_refusal === true) billedOnRefusal = true;
  }
  if (!units) return null;
  const pass = outcomes.PASS ?? 0;
  return { units, outcomes, pass, pass_rate: Math.round((1000 * pass) / units) / 1000,
    ...(anyCost ? { cost_usd: Math.round(cost * 1e6) / 1e6, cost_basis: billed ? "billed" : "estimated", cost_per_successful_task: pass ? Math.round((cost / pass) * 1e6) / 1e6 : null } : {}),
    billed_on_refusal: billedOnRefusal,
    reproduced_cells: mergedList.filter((m) => m.reproduced >= 2).length, reviewed_cells: mergedList.filter((m) => m.reviewed >= 1).length };
}

export function table(dir, spec, cellsDirs, now = new Date()) {
  const want = plan(spec), ids = new Set(want.map((c) => c.id)), byId = new Map(), reviewsById = new Map();
  for (const cellsDir of [cellsDirs].flat()) for (const f of fs.existsSync(cellsDir) ? fs.readdirSync(cellsDir, { recursive: true }) : []) {
    const p = path.join(cellsDir, String(f)); if (!p.endsWith(".json") || !fs.statSync(p).isFile() || fs.statSync(p).size > LIMITS.fileBytes) continue;
    try { const c = JSON.parse(fs.readFileSync(p, "utf8")); if (typeof c.id !== "string" || !ids.has(c.id)) continue;
      const into = c.kind === "review" ? reviewsById : byId; into.set(c.id, [...(into.get(c.id) ?? []), c]); } catch {}
  }
  const merged = new Map(want.map((c) => [c.id, merge(byId.get(c.id) ?? [], spec.aggregate, reviewsById.get(c.id) ?? [])]));
  const rt = spec.runtime === "node" ? "Node" : "Python";
  const cols = [...new Set(want.map((c) => `${c.os}|${c.version}`))], rowKey = (c) => `${c.packages}\u0000${c.param}`, rows = [...new Set(want.map(rowKey))];
  const oneSet = new Set(want.map((c) => c.packages)).size === 1 && want[0].packages !== "-" && spec.params.length > 0; // same packages in every cell: name them once, below the table
  const label = (k) => { const [p, param] = k.split("\u0000"); return [p === "-" || oneSet ? "" : md(p.split(",").join(" + ")), param ? "'" + md(param) + "'" : ""].filter(Boolean).join(" · ") || "(single case)"; };
  const done = [...merged.values()].filter((m) => m.value).length, executors = [...new Set([...merged.values()].flatMap((m) => m.executors))];
  const machineMap = new Map();
  for (const c of [...byId.values()].flat()) { const k = `${md(String(c.os ?? "").replace("-latest", ""))} · ${rt} ${md(c.version ?? "")} (${md(EXECUTOR.test(c.executor ?? "") ? c.executor : "unknown")})`; machineMap.set(k, new Set([...(machineMap.get(k) ?? []), `${md(c.runtime ?? "?")} on ${md(String(c.platform ?? "?").replace(/^(\S+) \S+ (\S+)$/, "$1 $2"))}`])); }
  const machines = [...machineMap].map(([k, set]) => `- ${k}: ${[...set].join("; ")}`);
  const rule = spec.aggregate === "exact" ? `A cell has a value only when all ${spec.repeats} runs printed the same line.` : spec.aggregate === "median" ? `Numbers are the median of ${spec.repeats} runs; a second field ending in _range gives the lowest and highest run.` : `Each cell is ${spec.repeats} runs, counted by outcome code; cost is the sum over those runs.`;
  const sum = summarize([...merged.values()]);
  const marks = [...merged.values()].some((m) => m.reproduced || m.reviewed) || executors.length > 1;
  const out = [
    `# ${md(spec.title)}`, "",
    `**Question:** ${md(spec.question)}`, "",
    spec.source === "own" ? "Source: our own measurement." : `Source: ${spec.source}`, "",
    `${done} of ${want.length} cells have a value. Measured ${now.toISOString().slice(0, 10)}; the machines are listed at the end. ${rule}`, "",
    `| | ${cols.map((c) => { const [o, v] = c.split("|"); return `${o.replace("-latest", "")} · ${rt} ${v}`; }).join(" | ")} |`, `|${" --- |".repeat(cols.length + 1)}`,
    ...rows.map((k) => `| ${label(k)} | ${cols.map((c) => { const [o, v] = c.split("|"); return merged.get(want.find((x) => x.os === o && x.version === v && rowKey(x) === k).id).text; }).join(" | ")} |`), "",
    ...(oneSet ? [`Installed in every cell: ${want[0].packages.split(",").map(md).join(", ")}.`, ""] : []),
    ...(marks ? ["**reproduced ✓n**: n different executors ran the cell and got the same result. **reviewed ✓n**: n reviewers who did not run the cell gave its result the same outcome code. The two are independent.", ""] : []),
    ...(sum ? ["## Totals", "",
      `| units of work | ${OUTCOMES.filter((c) => sum.outcomes[c]).join(" | ")} | pass rate |${"cost_usd" in sum ? " cost | cost per successful task |" : ""}`,
      `| --- |${" --- |".repeat(OUTCOMES.filter((c) => sum.outcomes[c]).length + 1)}${"cost_usd" in sum ? " --- | --- |" : ""}`,
      `| ${sum.units} | ${OUTCOMES.filter((c) => sum.outcomes[c]).map((c) => sum.outcomes[c]).join(" | ")} | ${Math.round(sum.pass_rate * 1000) / 10}% |${"cost_usd" in sum ? ` ${money(sum.cost_usd)} (${sum.cost_basis}) | ${sum.cost_per_successful_task === null ? "no successful task" : money(sum.cost_per_successful_task) + " (" + sum.cost_basis + ")"} |` : ""}`, "",
      ...("cost_usd" in sum ? [`Cost per successful task is the cost of every run, failed and refused ones included, divided by the number of PASS. "estimated" means computed from token counts and a price list; "billed" means taken from a usage or billing record.${sum.billed_on_refusal ? " At least one refused run was charged." : ""}`, ""] : [])] : []),
    "## Run one cell yourself", "",
    "    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros",
    `    node scripts/matrix.mjs cell ${path.relative(path.join(dir, "..", ".."), dir).split(path.sep).join("/").replace(/^(?!matrix\/)/, "matrix/")} ${want[0].id} cell.json && cat cell.json`, "",
    "The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.", "",
    "## Machines", "", ...machines, "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "RESULT.md"), out);
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ schema: "matrix-result/2", title: spec.title, kind: spec.kind, source: spec.source, measured: now.toISOString().slice(0, 10), aggregate: spec.aggregate, repeats: spec.repeats, summary: sum,
    cells: want.map((c) => { const m = merged.get(c.id); return { id: c.id, os: c.os, version: c.version, packages: c.packages, param: c.param, value: m.value, executors: m.executors, reproduced: m.reproduced, reviewed: m.reviewed }; }) }, null, 2) + "\n");
  return { done, total: want.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, dir, a, b] = process.argv.slice(2);
  if (!cmd || !dir || !fs.existsSync(dir)) { console.error("usage: node scripts/matrix.mjs validate|plan|cell|table <case dir> ..."); process.exit(2); }
  const { problems, spec } = validate(dir);
  if (problems.length) { for (const p of problems) console.error(`case.json: ${p}`); process.exit(1); }
  if (cmd === "validate") console.log(`ok: ${plan(spec).length} cells`);
  else if (cmd === "plan") console.log(JSON.stringify({ include: plan(spec) }));
  else if (cmd === "cell") {
    const cell = plan(spec).find((c) => c.id === a);
    if (!cell || !b) { console.error(`no cell "${a}" in this case; ids: ${plan(spec).map((c) => c.id).join(" ")}`); process.exit(2); }
    const r = runCell(dir, spec, cell); fs.writeFileSync(b, JSON.stringify(r, null, 2) + "\n");
    console.log(r.value ? `value: ${JSON.stringify(r.value)}` : `no value (${r.install.ok ? "runs differ, failed or printed no JSON line" : "install failed: " + r.install.note})`);
  } else if (cmd === "table") { const r = table(dir, spec, process.argv.slice(4)); console.log(`${r.done}/${r.total} cells have a value; wrote RESULT.md and result.json`); }
  else { console.error(`unknown command ${cmd}`); process.exit(2); }
}
