#!/usr/bin/env node
// matrix.test.mjs — node scripts/matrix.test.mjs   (no network: the one cell that is really run installs nothing)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { validate, plan, fold, merge, table, runCell, LIMITS } from "./matrix.mjs";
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
ok("three packages refused", /at most two/.test(why({ packages: { a: ["1.0.0"], b: ["1.0.0"], c: ["1.0.0"] } })));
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
ok("params: too many refused", /params/.test(why({ params: Array.from({ length: 21 }, (_, i) => `p${i}`) })));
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
ok("merge: two executors agree", merge([cf("github-actions", { a: 1 }), cf("codex-mac", { a: 1 })], "exact").text === "`a=1` ✓2" && merge([cf("a", { a: 1 }), cf("b", { a: 1 })], "exact").value.a === 1);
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
console.log(bad ? `${bad} of ${n} checks failed` : `all ${n} checks passed`); process.exit(bad ? 1 : 0);
