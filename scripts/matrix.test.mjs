#!/usr/bin/env node
// matrix.test.mjs — node scripts/matrix.test.mjs   (no network: the one cell that is really run installs nothing)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { validate, plan, fold, merge, table, runCell, summarize, admit, caseHash, resultHash, envProblem, makeReview, runOk, LIMITS, OUTCOMES } from "./matrix.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)); let n = 0, bad = 0;
const ok = (label, cond, extra) => { n++; if (!cond) { bad++; console.log(`FAIL ${label}${extra !== undefined ? " — " + JSON.stringify(extra).slice(0, 300) : ""}`); } };
const base = { title: "t", question: "q", source: "own", runtime: "node", versions: ["22"], os: ["ubuntu-latest"], script: "r.mjs", reviewed_by: "someone" };
const mk = (over = {}, files = { "r.mjs": 'console.log(JSON.stringify({ a: 1 }))\n' }) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "case-")); for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(d, f), t); const c = { ...base, ...over }; for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k]; fs.writeFileSync(path.join(d, "case.json"), JSON.stringify(c)); return d; };
const why = (over, files) => validate(mk(over, files)).problems.join(" | ");

// a complete, valid cell file for cell c of the case in folder d
const full = (d, s, c, executor, lines, extra = {}) => ({ id: c.id, case_sha256: caseHash(d), executor, os: c.os, version: c.version, packages: c.packages, param: c.param, platform: "linux x64", runtime: `v${c.version}.24.0`, install: { ok: true }, runs: lines.map((l) => ({ exit: 0, timed_out: false, line: l })), ...extra });
const same = (line, n) => Array.from({ length: n }, () => line);

// validate: what is accepted
ok("minimal case", validate(mk()).spec?.repeats === 3 && validate(mk()).spec.aggregate === "exact" && validate(mk()).spec.kind === "repro");
for (const d of fs.readdirSync(path.join(HERE, "..", "matrix", "_examples"))) ok(`example ${d} is valid`, validate(path.join(HERE, "..", "matrix", "_examples", d)).problems.length === 0, validate(path.join(HERE, "..", "matrix", "_examples", d)).problems);
ok("issue URL as source", validate(mk({ source: "https://github.com/a-b/c.d/issues/12" })).spec !== null);
ok("scoped package, two packages", validate(mk({ packages: { "@scope/pkg": ["1.0.0"], zod: ["4.6.7", "3.25.0"] } })).spec !== null);
ok("python case", validate(mk({ runtime: "python", versions: ["3.13"], script: "r.py" }, { "r.py": "print('{}')\n" })).spec !== null);
// validate: what is refused
ok("version range refused", /exact versions/.test(why({ packages: { execa: ["^10.0.0"] } })));
ok("tag refused", /exact versions/.test(why({ packages: { execa: ["latest"] } })));
ok("git URL as a package name refused", /not a registry package name/.test(why({ packages: { "git+https://evil/x.git": ["1.0.0"] } })));
ok("thirteen packages refused", /at most 12/.test(why({ packages: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`p${i}`, ["1.0.0"]])) })));
ok("script outside the folder refused", /script/.test(why({ script: "../x.mjs" })) && /script/.test(why({ script: "sub/x.mjs" })));
ok("script with shell characters refused", /script/.test(why({ script: "r.mjs;curl x" })) && /script/.test(why({ script: "r.sh" })));
ok("missing script refused", /script/.test(why({ script: "nope.mjs" })));
ok("python script for node refused", /script/.test(why({ script: "r.py" }, { "r.py": "" })));
ok("unknown OS refused", /os:/.test(why({ os: ["self-hosted"] })));
ok("runtime version with spaces refused", /versions/.test(why({ versions: ["22; rm -rf /"] })));
ok("non-GitHub source refused", /source/.test(why({ source: "https://example.com/issues/1" })));
ok("no reviewer refused", /reviewed_by/.test(why({ reviewed_by: undefined })));
ok("timeout over the limit refused", /timeout_s/.test(why({ timeout_s: 601 })));
ok("repeats over the limit refused", /repeats/.test(why({ repeats: 11 })));
ok("exact with one run refused", /at least 2/.test(why({ repeats: 1 })));
ok("median with one run allowed", validate(mk({ repeats: 1, aggregate: "median" })).spec !== null);
ok("params: newline refused", /params/.test(why({ params: ["a\nb"] })));
ok("params: duplicates refused", /params/.test(why({ params: ["a", "a"] })));
ok("params: too many refused", /params/.test(why({ params: Array.from({ length: 31 }, (_, i) => `p${i}`) })));
ok("too many cells refused", /cells; the limit/.test(why({ versions: ["18", "20", "22", "24"], os: LIMITS.osList, packages: { a: ["1.0.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5"] } })));
{ const d = mk(); fs.symlinkSync("/etc/hostname", path.join(d, "link")); ok("symlink in the folder refused", /only plain files/.test(validate(d).problems.join())); }
{ const d = mk(); fs.mkdirSync(path.join(d, "sub")); ok("sub-folder refused", /only plain files/.test(validate(d).problems.join())); }
{ const d = mk({}, { "r.mjs": "x".repeat(LIMITS.fileBytes + 1) }); ok("oversized file refused", /larger than/.test(validate(d).problems.join())); }
ok("broken JSON reported", validate(mk({}, { "r.mjs": "" })).problems.length === 0 && (() => { const d = mk(); fs.writeFileSync(path.join(d, "case.json"), "{"); return validate(d).problems[0].startsWith("case.json:"); })());

// plan
const spec = validate(mk({ versions: ["20", "22"], os: ["ubuntu-latest", "windows-latest"], packages: { execa: ["9.6.0", "10.0.0"], zod: ["4.6.7"] }, params: ["a b", "c"] })).spec, cells = plan(spec);
ok("plan: 2 os x 2 versions x 2 package rows x 2 params", cells.length === 16);
ok("plan: ids are unique and shell-safe", new Set(cells.map((c) => c.id)).size === 16 && cells.every((c) => /^[A-Za-z0-9._-]+$/.test(c.id)), cells[0].id);
ok("plan: first id", cells[0].id === "ubuntu_20_execa-9.6.0_zod-4.6.7_p0" && cells[0].param === "a b" && cells[0].packages === "execa@9.6.0,zod@4.6.7");
ok("plan: no packages, no params", plan(validate(mk()).spec)[0].id === "ubuntu_22_none" && plan(validate(mk()).spec)[0].packages === "-");

// fold
ok("exact: same lines", JSON.stringify(fold([{ a: 1 }, { a: 1 }, { a: 1 }], "exact")) === '{"a":1}');
ok("exact: one differs", fold([{ a: 1 }, { a: 2 }, { a: 1 }], "exact") === null);
ok("exact: a run without a line", fold([{ a: 1 }, null, { a: 1 }], "exact") === null && fold([], "exact") === null);
ok("median: numbers", JSON.stringify(fold([{ ms: 5, bytes: 10 }, { ms: 9, bytes: 10 }, { ms: 6, bytes: 10 }], "median")) === '{"ms":6,"ms_range":"5–9","bytes":10}');
ok("median: even count", fold([{ ms: 1 }, { ms: 2 }, { ms: 3 }, { ms: 10 }], "median").ms === 2.5);
ok("median: text field that differs -> no value", fold([{ ms: 1, v: "a" }, { ms: 2, v: "b" }], "median") === null);
ok("median: text field that agrees is kept", fold([{ ms: 1, v: "a" }, { ms: 3, v: "a" }], "median").v === "a");

// merge: one cell handed in by one or several executors
const cf = (executor, value, extra = {}) => ({ id: "x", executor, install: { ok: true }, runs: [{ exit: 0, line: value }], value, ...extra });
ok("merge: nothing handed in", merge([], "exact").text === "not run");
ok("merge: one executor", merge([cf("github-actions", { a: 1 })], "exact").text === "`a=1`");
ok("merge: two executors agree", merge([cf("github-actions", { a: 1 }), cf("codex-mac", { a: 1 })], "exact").text === "`a=1` · reproduced ✓2" && merge([cf("a", { a: 1 }), cf("b", { a: 1 })], "exact").value.a === 1);
ok("merge: two executors disagree -> no value", merge([cf("github-actions", { a: 1 }), cf("codex-mac", { a: 2 })], "exact").value === null && /executors disagree/.test(merge([cf("a", { a: 1 }), cf("b", { a: 2 })], "exact").text));
ok("merge: one executor has no value -> no value", merge([cf("a", { a: 1 }), cf("b", null)], "exact").value === null);
ok("merge: median across executors", merge([cf("a", { ms: 4, ms_range: "3–5" }), cf("b", { ms: 8 })], "median").value.ms === 6);
ok("merge: install failed", merge([{ id: "x", executor: "a", install: { ok: false, note: "E404" }, runs: [], value: null }], "exact").text === "install failed");
ok("merge: timed out", merge([cf("a", null, { runs: [{ exit: null, timed_out: true, line: null }] })], "exact").text === "timed out");
ok("merge: no result line", /no result line \(exit 3\)/.test(merge([cf("a", null, { runs: [{ exit: 3, line: null }] })], "exact").text));
ok("merge: bad executor name is shown as unknown", merge([cf("<img src=x>", { a: 1 })], "exact").executors[0] === "unknown");
ok("merge: a value that is not an object is not a value", merge([cf("a", "text")], "exact").value === null && merge([cf("a", [1])], "exact").value === null);

// table: hostile cell files are data
{ const d = mk({ packages: { execa: ["9.6.0", "10.0.0"] } }), cd = fs.mkdtempSync(path.join(os.tmpdir(), "cells-")), s = validate(d).spec, [c1, c2] = plan(s);
  fs.writeFileSync(path.join(cd, "a.json"), JSON.stringify(full(d, s, c1, "github-actions", same({ note: "x | y\n## Heading [link](http://evil) <script>alert(1)</script> `code`", big: "z".repeat(5000) }, 3), { platform: "linux | 1\n# H", runtime: "v22.<b>" })));
  fs.writeFileSync(path.join(cd, "b.json"), JSON.stringify({ ...cf("github-actions", { ok: true }), id: "not-a-cell-of-this-case" }));
  fs.writeFileSync(path.join(cd, "c.json"), "{ not json"); fs.writeFileSync(path.join(cd, "huge.json"), "x".repeat(LIMITS.fileBytes + 1));
  const r = table(d, s, cd, new Date("2026-12-21T00:00:00Z")), text = fs.readFileSync(path.join(d, "RESULT.md"), "utf8"), rowsOf = text.split("\n").filter((l) => l.startsWith("| "));
  ok("table: 1 of 2 cells has a value", r.done === 1 && r.total === 2);
  ok("table: every row has the same number of columns", new Set(rowsOf.map((l) => l.replace(/\\\|/g, "").split("|").length)).size === 1, rowsOf.map((l) => l.replace(/\\\|/g, "").split("|").length));
  ok("table: no raw HTML, heading, link or newline from a cell", !/<script|<b>|\n## Heading|[^\\]\]\(http|\n# H/.test(text));
  ok("table: long values are cut", !text.includes("z".repeat(500)));
  ok("table: a file for another case is ignored, second cell is not run", rowsOf.some((l) => l.includes("execa@10.0.0") && l.includes("not run")) && !text.includes("ok=true"));
  ok("table: date and reproduce line", text.includes("Measured 2026-12-21") && text.includes(`node scripts/matrix.mjs cell matrix/`) && text.includes(c1.id));
  const j = JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8")); ok("result.json: one entry per planned cell", j.cells.length === 2 && j.cells[1].value === null && j.kind === "repro"); }

// one real cell, nothing installed: param reaches the script, three runs, exact agreement, then a script that differs per run
{ const d = mk({ params: ["hello world"] }, { "r.mjs": 'console.log("noise"); console.log(JSON.stringify({ param: process.env.MATRIX_PARAM, cell: process.env.MATRIX_CELL_ID }))\n' }), s = validate(d).spec, c = plan(s)[0];
  const r = runCell(d, s, c, { ...process.env, MATRIX_EXECUTOR: "team-test" });
  ok("cell: value, param and id passed, three runs", r.value?.param === "hello world" && r.value.cell === c.id && r.runs.length === 3 && r.executor === "team-test", r);
  const d2 = mk({}, { "r.mjs": "console.log(JSON.stringify({ t: process.hrtime.bigint().toString() }))\n" }); ok("cell: runs that differ give no value", runCell(d2, validate(d2).spec, plan(validate(d2).spec)[0]).value === null);
  const d3 = mk({ aggregate: "median", repeats: 4 }, { "r.mjs": "console.log(JSON.stringify({ n: 7, pid: process.pid % 2 === 0 ? 1 : 1 }))\n" }); ok("cell: median over 4 runs", runCell(d3, validate(d3).spec, plan(validate(d3).spec)[0]).value?.n === 7);
  const d4 = mk({ timeout_s: 1 }, { "r.mjs": "setTimeout(() => {}, 60000)\n" }); const r4 = runCell(d4, validate(d4).spec, plan(validate(d4).spec)[0]); ok("cell: a hang is cut at the timeout", r4.value === null && r4.runs.every((x) => x.timed_out) && merge([r4], "exact").text === "timed out");
  const cli = spawnSync(process.execPath, [path.join(HERE, "matrix.mjs"), "cell", d, "no-such-cell", "/tmp/x.json"], { encoding: "utf8" }); ok("cli: unknown cell id is refused", cli.status === 2 && /no cell/.test(cli.stderr)); }

// ── outcome codes, cost, tally ──
ok("eight outcome codes", OUTCOMES.length === 8 && OUTCOMES.includes("REFUSAL_API") && OUTCOMES.includes("TRUNCATED"));
ok("tally is a valid aggregate, also with one run", validate(mk({ aggregate: "tally", repeats: 1 })).spec?.aggregate === "tally");
{ const v = fold([{ outcome: "PASS", cost_usd: 0.01, cost_basis: "billed" }, { outcome: "REFUSAL_TEXT", cost_usd: 0.004, cost_basis: "billed" }, { outcome: "INCORRECT", cost_usd: 0.01, cost_basis: "billed" }], "tally");
  ok("tally: counts and summed cost", v.outcomes.PASS === 1 && v.outcomes.REFUSAL_TEXT === 1 && v.outcomes.INCORRECT === 1 && v.runs === 3 && v.cost_usd === 0.024 && v.cost_basis === "billed", v);
  ok("tally: a charged refusal is flagged", v.billed_on_refusal === true); }
ok("tally: one estimated run makes the total estimated", fold([{ outcome: "PASS", cost_usd: 1, cost_basis: "billed" }, { outcome: "PASS", cost_usd: 1 }], "tally").cost_basis === "estimated");
ok("tally: free refusal is not flagged", !("billed_on_refusal" in fold([{ outcome: "REFUSAL_API", cost_usd: 0 }], "tally")));
ok("tally: refusal flagged by the script", fold([{ outcome: "REFUSAL_API", billed_on_refusal: true }], "tally").billed_on_refusal === true);
ok("tally: no line is ERROR, a timeout is INCOMPLETE", JSON.stringify(fold([null, null], "tally", [{ timed_out: false }, { timed_out: true }]).outcomes) === '{"ERROR":1,"INCOMPLETE":1}');
ok("tally: a line without a known code is UNCERTAIN, never PASS", fold([{ outcome: "OK" }, { text: "done" }], "tally").outcomes.UNCERTAIN === 2);
ok("tally: no cost fields -> no cost in the value", !("cost_usd" in fold([{ outcome: "PASS" }], "tally")));
ok("exact: an unknown outcome code gives no value", fold([{ outcome: "SUCCESS" }, { outcome: "SUCCESS" }], "exact") === null && fold([{ outcome: "PASS" }, { outcome: "PASS" }], "exact").outcome === "PASS");

// ── the two check marks are separate ──
const rv = (reviewer, outcome, extra = {}) => ({ kind: "review", id: "x", reviewer, outcome, ...extra });
{ const one = [cf("github-actions", { outcome: "PASS" })], two = [cf("github-actions", { outcome: "PASS" }), cf("codex-machine", { outcome: "PASS" })];
  let m = merge(two, "exact"); ok("reproduced only", m.reproduced === 2 && m.reviewed === 0 && / · reproduced ✓2$/.test(m.text), m.text);
  m = merge(one, "exact", [rv("dot", "PASS"), rv("keyring", "PASS")]); ok("reviewed only", m.reproduced === 0 && m.reviewed === 2 && / · reviewed ✓2$/.test(m.text) && !/reproduced/.test(m.text), m.text);
  m = merge(two, "exact", [rv("dot", "PASS"), rv("keyring", "PASS")]); ok("both marks", m.reproduced === 2 && m.reviewed === 2 && m.text.endsWith(" · reproduced ✓2 · reviewed ✓2"), m.text);
  m = merge(one, "exact", [rv("dot", "PASS")]); ok("one review is not a check mark", m.reviewed === 0 && /1 review \(needs a second\)/.test(m.text));
  m = merge(one, "exact", [rv("github-actions", "PASS"), rv("dot", "PASS")]); ok("the executor's own review does not count", m.reviewed === 0 && /1 review/.test(m.text), m.text);
  m = merge(one, "exact", [rv("dot", "PASS"), rv("keyring", "INCORRECT")]); ok("reviewers disagree -> UNCERTAIN, no mark", m.reviewed === 0 && m.value.outcome === "UNCERTAIN" && /reviewers disagree \(2\)/.test(m.text), m.text);
  m = merge(one, "exact", [rv("dot", "INCORRECT"), rv("keyring", "INCORRECT")]); ok("agreeing reviewers replace the script's code and say so", m.value.outcome === "INCORRECT" && /reviewed ✓2: was PASS/.test(m.text), m.text);
  m = merge(one, "exact", [rv("dot", "MAYBE"), rv("<b>", "PASS"), rv("keyring", "PASS", { run: 0 })]); ok("bad code, bad name and run-level reviews are ignored for a whole-cell review", m.reviewed === 0 && !/review/.test(m.text), m.text);
  m = merge([cf("a", { a: 1 }), cf("b", { a: 1 })], "exact", [rv("c", "PASS"), rv("d", "PASS")]); ok("reviews can give a code to a result that had none", m.value.outcome === "PASS" && m.reviewed === 2); }
{ const tf = (executor, lines) => ({ id: "x", executor, install: { ok: true }, runs: lines.map((l) => ({ exit: 0, line: l })), value: fold(lines, "tally") });
  const f = [tf("github-actions", [{ outcome: "PASS", cost_usd: 0.01 }, { outcome: "UNCERTAIN", cost_usd: 0.01 }, { outcome: "PASS", cost_usd: 0.01 }])];
  let m = merge(f, "tally"); ok("tally cell text", m.text === "PASS 2/3 · UNCERTAIN 1 · $0.03 est." && m.value.outcomes.PASS === 2, m.text);
  m = merge(f, "tally", [rv("dot", "INCORRECT", { executor: "github-actions", run: 1 }), rv("keyring", "INCORRECT", { executor: "github-actions", run: 1 })]);
  ok("tally: two reviewers settle one run", m.value.outcomes.INCORRECT === 1 && !m.value.outcomes.UNCERTAIN && m.reviewed === 1 && /1 run reviewed ✓/.test(m.text), m.text);
  m = merge(f, "tally", [rv("dot", "INCORRECT", { executor: "github-actions", run: 0 }), rv("keyring", "PASS", { executor: "github-actions", run: 0 })]);
  ok("tally: reviewers who disagree make that run UNCERTAIN", m.value.outcomes.PASS === 1 && m.value.outcomes.UNCERTAIN === 2 && /1 disputed/.test(m.text), m.text);
  m = merge([...f, tf("codex-machine", [{ outcome: "PASS" }])], "tally"); ok("tally: runs of two executors are pooled, with no reproduced mark", m.value.runs === 4 && m.value.outcomes.PASS === 3 && /2 executors/.test(m.text) && m.reproduced === 0 && !/reproduced/.test(m.text));
  ok("tally: no pass at all still shows PASS 0", merge([tf("a", [{ outcome: "REFUSAL_API" }])], "tally").text === "REFUSAL_API 1 · PASS 0/1"); }

// ── totals ──
{ const s = summarize([{ value: { outcome: "PASS", cost_usd: 0.02, cost_basis: "billed" }, reproduced: 2, reviewed: 0 }, { value: { outcome: "REFUSAL_API", cost_usd: 0.01, cost_basis: "billed", billed_on_refusal: true }, reproduced: 0, reviewed: 2 }, { value: { outcomes: { PASS: 1, INCORRECT: 2 }, runs: 3, cost_usd: 0.03, cost_basis: "billed" }, reproduced: 0, reviewed: 0 }, { value: null }, { value: { a: 1 } }]);
  ok("summary: units and outcomes", s.units === 5 && s.pass === 2 && s.outcomes.INCORRECT === 2 && s.outcomes.REFUSAL_API === 1 && s.pass_rate === 0.4, s);
  ok("summary: cost per successful task counts failed and refused runs", s.cost_usd === 0.06 && s.cost_per_successful_task === 0.03 && s.cost_basis === "billed" && s.billed_on_refusal === true);
  ok("summary: marks counted separately", s.reproduced_cells === 1 && s.reviewed_cells === 1);
  ok("summary: no pass -> no cost per success", summarize([{ value: { outcome: "INCORRECT", cost_usd: 1 } }]).cost_per_successful_task === null && summarize([{ value: { outcome: "INCORRECT", cost_usd: 1 } }]).cost_basis === "estimated");
  ok("summary: nothing with a code -> null", summarize([{ value: { a: 1 } }, { value: null }]) === null); }

// ── table: totals section, review files in the same folder, machines listed once ──
{ const d = mk({ aggregate: "tally", repeats: 2, params: ["task-a", "task-b"] }), s = validate(d).spec, [c1, c2] = plan(s), cd = fs.mkdtempSync(path.join(os.tmpdir(), "cells-"));
  const file = (c, executor, lines, platform) => full(d, s, c, executor, lines, { platform });
  fs.writeFileSync(path.join(cd, "1.json"), JSON.stringify(file(c1, "github-actions", [{ outcome: "PASS", cost_usd: 0.002 }, { outcome: "REFUSAL_TEXT", cost_usd: 0.001 }], "linux 7.0.0-1024-azure x64")));
  fs.writeFileSync(path.join(cd, "2.json"), JSON.stringify(file(c2, "github-actions", [{ outcome: "PASS", cost_usd: 0.002 }, { outcome: "PASS", cost_usd: 0.002 }], "linux 7.0.0-1021-aws x64")));
  for (const who of ["dot", "keyring"]) fs.writeFileSync(path.join(cd, `r-${who}.json`), JSON.stringify(makeReview(d, s, file(c1, "github-actions", [{ outcome: "PASS", cost_usd: 0.002 }, { outcome: "REFUSAL_TEXT", cost_usd: 0.001 }], "linux x64"), who, "INCORRECT", 0)));
  table(d, s, cd, new Date("2026-12-21T00:00:00Z")); const text = fs.readFileSync(path.join(d, "RESULT.md"), "utf8"), j = JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8"));
  ok("table: totals row", /\| 4 \| 2 \| 1 \| 1 \| 50% \| \$0\.007 \(estimated\) \| \$0\.0035 \(estimated\) \|/.test(text), text.split("\n").filter((l) => l.startsWith("| 4")));
  ok("table: charged refusal is stated", text.includes("At least one refused run was charged."));
  ok("table: the two marks are explained", text.includes("**reproduced ✓n**") && text.includes("**reviewed ✓n**"));
  ok("table: one machine line although the kernels differ", text.split("\n").filter((l) => l.startsWith("- ubuntu · Node 22")).length === 1 && !/azure|aws/.test(text), text.split("\n").filter((l) => l.startsWith("- ")));
  ok("result.json: schema, summary and per-cell marks", j.schema === "matrix-result/3" && j.summary.cost_per_successful_task === 0.0035 && j.summary.outcomes.INCORRECT === 1 && j.cells[0].reviewed === 1 && j.cells[0].reproduced === 0 && j.summary.reviewed_cells === 1); }
{ const d = mk({ aggregate: "tally", repeats: 3 }, { "r.mjs": 'console.log(JSON.stringify({ outcome: "PASS", cost_usd: 0.001, cost_basis: "billed" }))\n' }), r = runCell(d, validate(d).spec, plan(validate(d).spec)[0]);
  ok("cell: a real tally cell", r.value?.outcomes.PASS === 3 && r.value.cost_usd === 0.003 && r.value.cost_basis === "billed" && r.platform.split(" ").length === 2 && typeof r.os_release === "string", r.value); }
{ const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`@scope/some-long-package-name-${i}`, ["1.2.3"]])), s = validate(mk({ packages: many, params: ["a", "b"] })).spec, c = plan(s);
  ok("plan: a long package list gives a short id", c.length === 2 && /^ubuntu_22_pk[0-9a-f]{8}_p0$/.test(c[0].id) && c[0].id.length < 40, c[0].id);
  const d = mk({ packages: many, params: ["a", "b"] }), cd = fs.mkdtempSync(path.join(os.tmpdir(), "cells-")); table(d, validate(d).spec, cd); const text = fs.readFileSync(path.join(d, "RESULT.md"), "utf8");
  ok("table: one package set is named once, rows carry the param only", text.includes("| 'a' |") && text.split("some-long-package-name-0").length === 2 && text.includes("Installed in every cell:")); }
{ const d = mk(), s = validate(d).spec, c = plan(s)[0], a = fs.mkdtempSync(path.join(os.tmpdir(), "a-")), b = fs.mkdtempSync(path.join(os.tmpdir(), "b-"));
  const fa = full(d, s, c, "github-actions", same({ outcome: "PASS" }, 3)), fb = full(d, s, c, "codex-machine", same({ outcome: "PASS" }, 3));
  fs.writeFileSync(path.join(a, "x.json"), JSON.stringify(fa)); fs.writeFileSync(path.join(b, "y.json"), JSON.stringify(fb));
  for (const who of ["dot", "keyring"]) fs.writeFileSync(path.join(b, `r-${who}.json`), JSON.stringify(makeReview(d, s, fa, who, "PASS")));
  table(d, s, [a, b, path.join(b, "missing")]); const j = JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8"));
  ok("table: cells from the runners and handed-in files are folded together", j.cells[0].reproduced === 2 && j.cells[0].reviewed === 2 && j.summary.pass === 1); }

// ══ 77차: the four ways a wrong table could be produced (found by an independent QA pass) ══
const tableOf = (d, dirs) => { const s = validate(d).spec, r = table(d, s, dirs, new Date("2026-12-21T00:00:00Z")); return { r, j: JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8")), text: fs.readFileSync(path.join(d, "RESULT.md"), "utf8"), s }; };
const put = (dir, name, obj) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "h-"));

// 1. a result line followed by a failing exit or a timeout is not a result
ok("runOk: only a clean exit", runOk({ exit: 0 }) && !runOk({ exit: 7 }) && !runOk({ exit: 0, timed_out: true }) && !runOk({ exit: null }) && !runOk(null));
ok("fold exact: PASS printed, exit 7 -> no value", fold(same({ outcome: "PASS" }, 3), "exact", [{ exit: 0 }, { exit: 7 }, { exit: 0 }]) === null);
ok("fold median: a timed-out run -> no value", fold(same({ ms: 5 }, 3), "median", [{ exit: 0 }, { exit: 0 }, { exit: null, timed_out: true }]) === null);
ok("fold tally: PASS printed then exit 7 is ERROR, then timeout is INCOMPLETE", JSON.stringify(fold(same({ outcome: "PASS", cost_usd: 0.01 }, 3), "tally", [{ exit: 0 }, { exit: 7 }, { exit: null, timed_out: true }]).outcomes) === '{"PASS":1,"ERROR":1,"INCOMPLETE":1}');
ok("fold tally: the cost of a failed run still counts", fold(same({ outcome: "PASS", cost_usd: 0.01 }, 2), "tally", [{ exit: 0 }, { exit: 7 }]).cost_usd === 0.02);
{ const exit7 = 'console.log(JSON.stringify({ outcome: "PASS" })); process.exit(7)\n', hang = 'console.log(JSON.stringify({ outcome: "PASS" })); setTimeout(() => {}, 60000)\n';
  for (const [agg, rep] of [["exact", 2], ["median", 2], ["tally", 2]]) { const d = mk({ aggregate: agg, repeats: rep }, { "r.mjs": exit7 }), s = validate(d).spec, r = runCell(d, s, plan(s)[0]);
    ok(`real cell, ${agg}: PASS then exit 7 is not a success`, agg === "tally" ? r.value.outcomes.ERROR === 2 && !r.value.outcomes.PASS : r.value === null, r.value); }
  const d = mk({ aggregate: "tally", repeats: 1, timeout_s: 1 }, { "r.mjs": hang }), s = validate(d).spec, r = runCell(d, s, plan(s)[0]); ok("real cell, tally: PASS then a hang is INCOMPLETE", r.value.outcomes.INCOMPLETE === 1 && !r.value.outcomes.PASS, r.value);
  const d2 = mk({}, { "r.mjs": exit7 }), s2 = validate(d2).spec, c2 = plan(s2)[0], cd = tmp(); put(cd, "c.json", runCell(d2, s2, c2, { ...process.env, MATRIX_EXECUTOR: "github-actions" }));
  const t2 = tableOf(d2, [cd]); ok("table: the cell reads 'run failed (exit 7)' and has no value", t2.j.cells[0].value === null && t2.text.includes("run failed (exit 7)") && t2.j.summary === null, t2.text.split("\n").filter((l) => l.startsWith("| (")));
  const lie = full(d2, s2, c2, "codex-machine", same({ outcome: "PASS" }, 3), { runs: same({ outcome: "PASS" }, 3).map((l) => ({ exit: 7, line: l })), value: { outcome: "PASS" } }), cd2 = tmp(); put(cd2, "lie.json", lie);
  ok("table: a 'value' written into a handed-in file is not taken on trust", tableOf(d2, [cd2]).j.cells[0].value === null); }
{ const d = mk({ aggregate: "tally", repeats: 2 }), s = validate(d).spec, c = plan(s)[0], f = full(d, s, c, "github-actions", same({ outcome: "PASS" }, 2), { runs: [{ exit: 0, line: { outcome: "PASS" } }, { exit: 7, line: { outcome: "PASS" } }] });
  ok("review: a failed run cannot be reviewed at all", (() => { try { makeReview(d, s, f, "dot", "PASS", 1); return false; } catch (e) { return /did not end cleanly/.test(e.message); } })());
  const forged = ["dot", "keyring"].map((w) => ({ kind: "review", id: c.id, reviewer: w, outcome: "PASS", executor: "github-actions", run: 1, case_sha256: caseHash(d), result_sha256: resultHash({ outcome: "PASS" }) }));
  const m = merge([f], "tally", forged, { bind: true, caseHash: caseHash(d) }); ok("review: two reviewers saying PASS do not cover a run that exited 7", m.value.outcomes.ERROR === 1 && m.value.outcomes.PASS === 1 && m.reviewed === 0, m.value);
  const d3 = mk(), s3 = validate(d3).spec, c3 = plan(s3)[0], f3 = full(d3, s3, c3, "github-actions", same({ outcome: "ERROR" }, 3));
  const m3 = merge([f3], "exact", ["dot", "keyring"].map((w) => makeReview(d3, s3, f3, w, "PASS")), { bind: true, caseHash: caseHash(d3) }); ok("review: a script-reported ERROR cannot be reviewed into PASS", m3.value.outcome === "ERROR" && m3.reviewed === 0 && /cannot be reviewed into PASS/.test(m3.text), m3.text);
  const m4 = merge([f3], "exact", ["dot", "keyring"].map((w) => makeReview(d3, s3, f3, w, "INCORRECT")), { bind: true, caseHash: caseHash(d3) }); ok("review: reviewers may still reclassify a failure as another failure", m4.value.outcome === "INCORRECT" && m4.reviewed === 2); }

// 2. the same files handed in twice
{ const d = mk({ aggregate: "tally", repeats: 2 }), s = validate(d).spec, c = plan(s)[0], cd = tmp(); put(cd, "c.json", full(d, s, c, "github-actions", same({ outcome: "PASS", cost_usd: 0.01 }, 2)));
  const once = tableOf(d, [cd]).j, twice = tableOf(d, [cd, cd]);
  ok("table: the same folder given twice does not double a tally", once.cells[0].value.runs === 2 && twice.j.cells[0].value.runs === 2 && twice.j.cells[0].value.cost_usd === 0.02 && twice.j.ignored.duplicate === 1, twice.j.cells[0].value);
  put(cd, "copy-under-another-name.json", full(d, s, c, "github-actions", same({ outcome: "PASS", cost_usd: 0.01 }, 2))); ok("table: a copy under another name is counted once", tableOf(d, [cd]).j.cells[0].value.runs === 2);
  put(cd, "second-try.json", full(d, s, c, "github-actions", same({ outcome: "INCORRECT", cost_usd: 0.01 }, 2))); const conf = tableOf(d, [cd]);
  ok("table: two different results from one executor for one cell: neither is used", conf.j.cells[0].value === null && conf.j.ignored.conflicting === 2 && conf.text.includes("not run") && /2 conflicting/.test(conf.text), conf.j.ignored);
  const d2 = mk(), s2 = validate(d2).spec, c2 = plan(s2)[0], cd2 = tmp(), fa = full(d2, s2, c2, "github-actions", same({ outcome: "PASS" }, 3)); put(cd2, "a.json", fa); put(cd2, "a-again.json", fa);
  ok("table: one executor handing the same file twice is not a reproduction", tableOf(d2, [cd2, cd2]).j.cells[0].reproduced === 0);
  const rvw = makeReview(d2, s2, fa, "dot", "PASS"); put(cd2, "r1.json", rvw); put(cd2, "r1-copy.json", rvw); ok("table: one reviewer's review handed in twice is still one review", tableOf(d2, [cd2]).j.cells[0].reviewed === 0 && /1 review \(needs a second\)/.test(tableOf(d2, [cd2]).text)); }

// 3. files made from other inputs
{ const d = mk({}, { "r.mjs": 'console.log(JSON.stringify({ outcome: "PASS" }))\n', "fixture.txt": "one\n" }), s = validate(d).spec, c = plan(s)[0], cd = tmp(), f = full(d, s, c, "github-actions", same({ outcome: "PASS" }, 3)); put(cd, "c.json", f);
  for (const who of ["dot", "keyring"]) put(cd, `r-${who}.json`, makeReview(d, s, f, who, "PASS"));
  const before = caseHash(d), base = tableOf(d, [cd]); ok("baseline: used, reviewed ✓2", base.j.cells[0].value?.outcome === "PASS" && base.j.cells[0].reviewed === 2 && base.j.case_sha256 === before);
  ok("the hash ignores the generated RESULT.md and result.json", caseHash(d) === before);
  for (const [what, change] of [["the script", () => fs.appendFileSync(path.join(d, "r.mjs"), "// changed\n")], ["a fixture", () => fs.writeFileSync(path.join(d, "fixture.txt"), "two\n")], ["case.json (the question)", () => { const j = JSON.parse(fs.readFileSync(path.join(d, "case.json"), "utf8")); j.question = "another question"; fs.writeFileSync(path.join(d, "case.json"), JSON.stringify(j)); }]]) {
    change(); const after = tableOf(d, [cd]); ok(`after ${what} changes, the old cell file and its reviews are not used`, caseHash(d) !== before && after.j.cells[0].value === null && after.j.ignored.stale_inputs === 3 && /3 stale inputs/.test(after.text), after.j.ignored); }
  const other = mk({}, { "r.mjs": 'console.log(JSON.stringify({ outcome: "INCORRECT" }))\n' }), so = validate(other).spec, co = plan(so)[0];
  ok("two cases can have the same cell id", co.id === c.id);
  const cdo = tmp(); put(cdo, "from-the-other-task.json", full(other, so, co, "github-actions", same({ outcome: "PASS" }, 3)));
  const cross = tableOf(d, [cdo]); ok("a cell file of another case with the same cell id is refused", cross.j.cells[0].value === null && cross.j.ignored.stale_inputs === 1);
  // an old review must not attach itself to a new result of the same case
  const d2 = mk(), s2 = validate(d2).spec, c2 = plan(s2)[0], oldF = full(d2, s2, c2, "github-actions", same({ outcome: "PASS", answer: 41 }, 3)), newF = full(d2, s2, c2, "github-actions", same({ outcome: "PASS", answer: 42 }, 3)), cd2 = tmp();
  for (const who of ["dot", "keyring"]) put(cd2, `r-${who}.json`, makeReview(d2, s2, oldF, who, "PASS")); put(cd2, "c.json", newF);
  const re = tableOf(d2, [cd2]); ok("reviews of an earlier result do not count for a new one", re.j.cells[0].value.answer === 42 && re.j.cells[0].reviewed === 0 && !/review/.test(re.text.split("\n").find((l) => l.startsWith("| (")) ?? ""));
  ok("review: refused for a cell file made from other inputs", (() => { try { makeReview(d, s, f, "dot", "PASS"); return false; } catch (e) { return /other inputs/.test(e.message); } })());
  ok("review: the executor cannot review its own cell; bad names and codes refused", [() => makeReview(d2, s2, newF, "github-actions", "PASS"), () => makeReview(d2, s2, newF, "Bad Name", "PASS"), () => makeReview(d2, s2, newF, "dot", "FINE")].every((fn) => { try { fn(); return false; } catch { return true; } }));
  const twoMinds = merge([newF], "exact", [makeReview(d2, s2, newF, "dot", "PASS"), makeReview(d2, s2, newF, "dot", "INCORRECT"), makeReview(d2, s2, newF, "keyring", "PASS")], { bind: true, caseHash: caseHash(d2) });
  ok("a reviewer who hands in two different codes has not reviewed", twoMinds.reviewed === 0 && /1 review \(needs a second\)/.test(twoMinds.text), twoMinds.text); }

// 4. the wrong machine
{ const d = mk({ os: ["ubuntu-latest", "macos-latest", "windows-latest"], versions: ["20", "22"] }, { "r.mjs": 'import fs from "node:fs"; fs.writeFileSync(process.env.MARK, "started"); console.log(JSON.stringify({ outcome: "PASS" }))\n' }), s = validate(d).spec, cells = plan(s);
  const cellOf = (o, v) => cells.find((c) => c.os === o && c.version === v), linux22 = { platform: "linux x64", runtime: "v22.24.0" };
  ok("envProblem: matching machine", envProblem(cellOf("ubuntu-latest", "22"), s, "linux x64", "v22.24.0") === null && envProblem(cellOf("windows-latest", "20"), s, "win32 x64", "v20.1.0") === null);
  ok("envProblem: other OS, other major, a major that only shares a prefix", /macos-latest/.test(envProblem(cellOf("macos-latest", "22"), s, "linux x64", "v22.24.0")) && /node 20/.test(envProblem(cellOf("ubuntu-latest", "20"), s, "linux x64", "v22.24.0")) && envProblem({ ...cellOf("ubuntu-latest", "22"), version: "2" }, s, "linux x64", "v22.24.0") !== null);
  ok("envProblem: python", envProblem({ os: "ubuntu-latest", version: "3.13" }, { runtime: "python" }, "linux x64", "Python 3.13.18") === null && envProblem({ os: "ubuntu-latest", version: "3.1" }, { runtime: "python" }, "linux x64", "Python 3.13.18") !== null && envProblem({ os: "ubuntu-latest", version: "3.12" }, { runtime: "python" }, "linux x64", "") !== null);
  const mark = path.join(tmp(), "mark");
  for (const [o, v] of [["macos-latest", "22"], ["windows-latest", "22"], ["ubuntu-latest", "20"]]) { const r = runCell(d, s, cellOf(o, v), { ...process.env, MARK: mark }, linux22); ok(`cell ${o}/${v} on linux/22: refused, nothing started`, typeof r.refused === "string" && !("runs" in r) && !fs.existsSync(mark), r); }
  const good = runCell(d, s, cellOf("ubuntu-latest", "22"), { ...process.env, MARK: mark }, linux22); ok("the matching cell does run", !good.refused && fs.existsSync(mark) && good.case_sha256 === caseHash(d));
  const out = path.join(tmp(), "cell.json"), cli = spawnSync(process.execPath, [path.join(HERE, "matrix.mjs"), "cell", d, cellOf("windows-latest", "22").id, out], { encoding: "utf8", env: { ...process.env, MARK: mark + "2" } });
  ok("cli: exit 3, no cell file, child never started", cli.status === 3 && /not run: cell is for windows-latest/.test(cli.stderr) && !fs.existsSync(out) && !fs.existsSync(mark + "2"), cli.stderr);
  const cd = tmp(), cu = cellOf("ubuntu-latest", "22");
  put(cd, "wrong-os.json", full(d, s, cu, "a", same({ outcome: "PASS" }, 3), { platform: "win32 x64" }));
  put(cd, "wrong-runtime.json", full(d, s, cu, "b", same({ outcome: "PASS" }, 3), { runtime: "v20.11.0" }));
  put(cd, "wrong-coords.json", full(d, s, cu, "c", same({ outcome: "PASS" }, 3), { version: "20" }));
  put(cd, "too-few-runs.json", full(d, s, cu, "d", same({ outcome: "PASS" }, 1)));
  const t4 = tableOf(d, [cd]); ok("table: files from the wrong OS, runtime or coordinates, or with too few runs, are not used", t4.j.cells.every((c) => c.value === null) && t4.j.ignored.wrong_environment === 3 && t4.j.ignored.malformed === 1, t4.j.ignored);
  ok("admit: counts are per reason", JSON.stringify(admit(cu, s, caseHash(d), [full(d, s, cu, "a", same({ outcome: "PASS" }, 3))], []).ignored) === '{"stale_inputs":0,"wrong_environment":0,"malformed":0,"duplicate":0,"conflicting":0}'); }
console.log(bad ? `${bad} of ${n} checks failed` : `all ${n} checks passed`); process.exit(bad ? 1 : 0);
