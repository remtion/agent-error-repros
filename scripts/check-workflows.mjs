#!/usr/bin/env node
// check-workflows.mjs — fails when a workflow breaks one of the rules that keep outside code from running unreviewed.
// ci-verify-kit.yml is the one exception to the dispatch-only rule: it runs only this repository's own
// scripts on push/pull_request, uses no secret and keeps a read-only token. Every other rule still applies to it.
import fs from "node:fs";
import path from "node:path";
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", ".github", "workflows");
const CI_ONLY = new Set(["ci-verify-kit.yml"]);
const problems = [];
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  const text = fs.readFileSync(path.join(dir, f), "utf8"), code = text.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  const bad = (why) => problems.push(`${f}: ${why}`);
  const ciOnly = CI_ONLY.has(f);
  if (/\bsecrets\./.test(code)) bad("uses a secret");
  if (!ciOnly) {
    for (const t of ["pull_request_target", "pull_request", "issue_comment", "issues", "discussion", "workflow_run", "push", "schedule", "repository_dispatch"]) if (new RegExp(`^\\s{0,4}${t}:|^on:\\s*\\[?[^\\n]*\\b${t}\\b`, "m").test(code)) bad(`starts on ${t}; only workflow_dispatch is allowed`);
    if (!/^on:\s*\n\s+workflow_dispatch:/m.test(code)) bad("does not start on workflow_dispatch");
  }
  if (!/^permissions:\s*\n\s+contents: read\s*$/m.test(code)) bad("top-level permissions are not contents: read");
  const writers = [...code.matchAll(/^  ([a-z_]+):\n(?:(?!^  [a-z_]+:\n)[\s\S])*?contents: write/gm)].map((m) => m[1]);
  if (writers.some((j) => j !== "table")) bad(`job ${writers.join(", ")} can write; only the table job may`);
  const cellJob = code.split(/^  table:\n/m)[0];
  if (/\$\{\{\s*inputs\.[a-z_]+\s*\}\}/.test(cellJob.split("\n").filter((l) => /^\s+run:|^\s{10,}\S/.test(l) && !/^\s+(CASE|CELL|MATRIX_EXECUTOR):/.test(l)).join("\n"))) bad("an input is pasted into a shell command; pass it through env");
  if (/persist-credentials: false/.test(cellJob) === false) bad("the jobs that run case code keep the checkout token");
}
if (problems.length) { for (const p of problems) console.error(p); process.exit(1); }
console.log("workflows keep the safety rules");
