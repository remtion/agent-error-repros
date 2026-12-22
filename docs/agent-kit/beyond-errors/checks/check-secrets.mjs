#!/usr/bin/env node
// check-secrets.mjs <file | ->  — before text leaves the machine (a log pasted into a tool call, a file about to be
// committed): does it hold something shaped like a credential?   exit 0 = none found, 1 = found
// Prints the kind and the line number, never the value. Pattern-based: it finds known shapes, not every secret.
import { readFileSync } from "node:fs";
export const PATTERNS = [
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["JSON web token", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  ["bearer or basic credential", /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/i],
  ["API key by prefix", /\b(?:sk-|sk_|pk_|rk_|ghp_|gho_|ghu_|ghs_|github_pat_|xox[baprs]-|AKIA|AIza|au_|npm_)[A-Za-z0-9_-]{12,}\b/],
  ["secret in a URL", /[?&](?:token|key|api_key|apikey|access_token|secret|sig|signature|password|pwd)=[^&\s"']{6,}/i],
  ["password assignment", /\b(?:password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*["']?[^\s"'<>{}$]{8,}/i],
];
const PLACEHOLDER = /<[^>]+>|\$\{?[A-Z_]+\}?|\*{3,}|x{6,}|your[_-]|example|changeme|redacted|\[(?:token|jwt|email|ip|secret)\]/i;
export function findSecrets(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => { for (const [kind, re] of PATTERNS) { const m = re.exec(line); if (m && !PLACEHOLDER.test(m[0])) { hits.push({ line: i + 1, kind }); break; } } });
  return hits;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.argv[2]) { console.error("usage: check-secrets.mjs <file | ->"); process.exit(2); }
  const hits = findSecrets(readFileSync(process.argv[2] === "-" ? 0 : process.argv[2], "utf8"));
  for (const h of hits) console.log(`FOUND line ${h.line}: ${h.kind}`);
  console.log(hits.length ? `${hits.length} line(s) to remove or mask before sending` : "PASS  nothing shaped like a credential"); process.exit(hits.length ? 1 : 0);
}
