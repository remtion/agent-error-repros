#!/usr/bin/env node
// matrix.test.mjs — node scripts/matrix.test.mjs   (no network: the one cell that is really run installs nothing)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { validate, plan, fold, merge, table, runCell, summarize, LIMITS, OUTCOMES } from "./matrix.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)); let n = 0, bad = 0;
const ok = (label, cond, extra) => { n++; if (!cond) { bad++; console.log(`FAIL ${label}${extra !== undefined ? " — " + JSON.stringify(extra).slice(0, 300) : ""}`); } };
const base = { title: "t", question: "q", source: "own", runtime: "node", versions: ["22"], os: ["ubuntu-latest"], script: "r.mjs", reviewed_by: "someone" };
const mk = (over = {}, files = { "r.mjs": 'console.log(JSON.stringify({ a: 1 }))\n' }) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "case-")); for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(d, f), t); const c = { ...base, ...over }; for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k]; fs.writeFileSync(path.join(d, "case.json"), JSON.stringify(c)); return d; };
const why = (over, files) => validate(mk(over, files)).problems.join(" | ");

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
  fs.writeFileSync(path.join(cd, "a.json"), JSON.stringify({ ...cf("github-actions", { note: "x | y\n## Heading [link](http://evil) <script>alert(1)</script> `code`", big: "z".repeat(5000) }), id: c1.id, os: c1.os, version: c1.version, platform: "linux | 1\n# H", runtime: "v22 <b>" }));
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
  m = merge([...f, tf("codex-machine", [{ outcome: "PASS" }])], "tally"); ok("tally: runs of two executors are pooled", m.value.runs === 4 && m.value.outcomes.PASS === 3 && /2 executors/.test(m.text));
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
  const file = (c, executor, lines, platform) => ({ id: c.id, executor, os: c.os, version: c.version, packages: c.packages, param: c.param, platform, runtime: "v22.24.0", install: { ok: true }, runs: lines.map((l) => ({ exit: 0, line: l })), value: fold(lines, "tally") });
  fs.writeFileSync(path.join(cd, "1.json"), JSON.stringify(file(c1, "github-actions", [{ outcome: "PASS", cost_usd: 0.002 }, { outcome: "REFUSAL_TEXT", cost_usd: 0.001 }], "linux 7.0.0-1024-azure x64")));
  fs.writeFileSync(path.join(cd, "2.json"), JSON.stringify(file(c2, "github-actions", [{ outcome: "PASS", cost_usd: 0.002 }, { outcome: "PASS", cost_usd: 0.002 }], "linux 7.0.0-1021-aws x64")));
  fs.writeFileSync(path.join(cd, "r1.json"), JSON.stringify(rv("dot", "INCORRECT", { id: c1.id, executor: "github-actions", run: 0 }))); fs.writeFileSync(path.join(cd, "r2.json"), JSON.stringify(rv("keyring", "INCORRECT", { id: c1.id, executor: "github-actions", run: 0 })));
  table(d, s, cd, new Date("2026-12-21T00:00:00Z")); const text = fs.readFileSync(path.join(d, "RESULT.md"), "utf8"), j = JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8"));
  ok("table: totals row", /\| 4 \| 2 \| 1 \| 1 \| 50% \| \$0\.007 \(estimated\) \| \$0\.0035 \(estimated\) \|/.test(text), text.split("\n").filter((l) => l.startsWith("| 4")));
  ok("table: charged refusal is stated", text.includes("At least one refused run was charged."));
  ok("table: the two marks are explained", text.includes("**reproduced ✓n**") && text.includes("**reviewed ✓n**"));
  ok("table: one machine line although the kernels differ", text.split("\n").filter((l) => l.startsWith("- ubuntu · Node 22")).length === 1 && !/azure|aws/.test(text), text.split("\n").filter((l) => l.startsWith("- ")));
  ok("result.json: schema, summary and per-cell marks", j.schema === "matrix-result/2" && j.summary.cost_per_successful_task === 0.0035 && j.summary.outcomes.INCORRECT === 1 && j.cells[0].reviewed === 1 && j.cells[0].reproduced === 0 && j.summary.reviewed_cells === 1); }
{ const d = mk({ aggregate: "tally", repeats: 3 }, { "r.mjs": 'console.log(JSON.stringify({ outcome: "PASS", cost_usd: 0.001, cost_basis: "billed" }))\n' }), r = runCell(d, validate(d).spec, plan(validate(d).spec)[0]);
  ok("cell: a real tally cell", r.value?.outcomes.PASS === 3 && r.value.cost_usd === 0.003 && r.value.cost_basis === "billed" && r.platform.split(" ").length === 2 && typeof r.os_release === "string", r.value); }
{ const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`@scope/some-long-package-name-${i}`, ["1.2.3"]])), s = validate(mk({ packages: many, params: ["a", "b"] })).spec, c = plan(s);
  ok("plan: a long package list gives a short id", c.length === 2 && /^ubuntu_22_pk[0-9a-f]{8}_p0$/.test(c[0].id) && c[0].id.length < 40, c[0].id);
  const d = mk({ packages: many, params: ["a", "b"] }), cd = fs.mkdtempSync(path.join(os.tmpdir(), "cells-")); table(d, validate(d).spec, cd); const text = fs.readFileSync(path.join(d, "RESULT.md"), "utf8");
  ok("table: one package set is named once, rows carry the param only", text.includes("| 'a' |") && text.split("some-long-package-name-0").length === 2 && text.includes("Installed in every cell:")); }
{ const d = mk(), s = validate(d).spec, c = plan(s)[0], a = fs.mkdtempSync(path.join(os.tmpdir(), "a-")), b = fs.mkdtempSync(path.join(os.tmpdir(), "b-"));
  fs.writeFileSync(path.join(a, "x.json"), JSON.stringify({ ...cf("github-actions", { outcome: "PASS" }), id: c.id })); fs.writeFileSync(path.join(b, "y.json"), JSON.stringify({ ...cf("codex-machine", { outcome: "PASS" }), id: c.id }));
  fs.writeFileSync(path.join(b, "r1.json"), JSON.stringify(rv("dot", "PASS", { id: c.id }))); fs.writeFileSync(path.join(b, "r2.json"), JSON.stringify(rv("keyring", "PASS", { id: c.id })));
  table(d, s, [a, b, path.join(b, "missing")]); const j = JSON.parse(fs.readFileSync(path.join(d, "result.json"), "utf8"));
  ok("table: cells from the runners and handed-in files are folded together", j.cells[0].reproduced === 2 && j.cells[0].reviewed === 2 && j.summary.pass === 1); }
console.log(bad ? `${bad} of ${n} checks failed` : `all ${n} checks passed`); process.exit(bad ? 1 : 0);
