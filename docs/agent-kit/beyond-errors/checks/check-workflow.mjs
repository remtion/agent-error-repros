#!/usr/bin/env node
// check-workflow.mjs <workflow.yml> — a GitHub Actions workflow, read as text, against four known traps.
// exit 0 = pass, 1 = fail. Line-based on purpose (no YAML library): it reports what it saw and on which line,
// and it can miss a trap written in an unusual way. A pass means "none of these four were found", nothing more.
import { readFileSync } from "node:fs";
export function checkWorkflow(text) {
  const lines = text.split(/\r?\n/), fail = [], warn = [];
  const at = (re) => lines.findIndex((l) => re.test(l) && !/^\s*#/.test(l)) + 1, has = (re) => at(re) > 0;
  const publish = at(/\bnpm publish\b/), token = has(/NODE_AUTH_TOKEN\s*:|NPM_TOKEN/);
  if (publish && !token) {   // publishing with no token = trusted publishing (OIDC)
    if (!has(/id-token:\s*write/)) fail.push(`line ${publish}: npm publish without a token needs permissions "id-token: write"`);
    const nodeLine = lines.find((l) => /node-version:\s*['"]?\d+/.test(l)), major = nodeLine ? Number(/node-version:\s*['"]?(\d+)/.exec(nodeLine)[1]) : null;
    if (major !== null && major < 24 && !has(/npm (install|i) (-g|--global) npm@/)) fail.push(`line ${publish}: Node ${major} bundles npm 10; trusted publishing needs npm 11.5.1 or later — add "npm install -g npm@11" before publishing or use a newer Node`);
  }
  // a pipe in a run step: the step fails only on the last command unless bash with pipefail is used
  const pipefail = has(/shell:\s*bash\b/) || has(/set -[a-z]*o pipefail|set -o pipefail/);
  let inRun = false, runIndent = 0;
  lines.forEach((l, i) => {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(l);
    if (m) { inRun = /^[|>]/.test(m[2]) ; runIndent = m[1].length; if (!inRun && /[^|]\|[^|]/.test(m[2]) && !pipefail) fail.push(`line ${i + 1}: a pipe in a run step without "shell: bash" or "set -o pipefail" hides a failing first command`); return; }
    if (inRun) { if (l.trim() && l.search(/\S/) <= runIndent) { inRun = false; return; } if (/[^|]\|[^|]/.test(l) && !/^\s*#/.test(l) && !pipefail) fail.push(`line ${i + 1}: a pipe in a run step without "shell: bash" or "set -o pipefail" hides a failing first command`); }
  });
  const history = at(/git describe|git log\b|git diff\s+\S*origin\/|git rev-list|git merge-base/);
  if (history && has(/uses:\s*actions\/checkout@/) && !has(/fetch-depth:\s*0/)) fail.push(`line ${history}: this needs history or tags, but actions/checkout fetches one commit unless "fetch-depth: 0" is set`);
  if (!has(/^\s*permissions:/)) warn.push("no permissions block: the token's rights are whatever the repository default is");
  return { ok: fail.length === 0, fail: [...new Set(fail)], warn };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.argv[2]) { console.error("usage: check-workflow.mjs <workflow.yml>"); process.exit(2); }
  const r = checkWorkflow(readFileSync(process.argv[2], "utf8"));
  for (const f of r.fail) console.log(`FAIL  ${f}`); for (const w of r.warn) console.log(`WARN  ${w}`);
  console.log(r.ok ? "PASS  none of the four traps found" : `${r.fail.length} problem(s)`); process.exit(r.ok ? 0 : 1);
}
