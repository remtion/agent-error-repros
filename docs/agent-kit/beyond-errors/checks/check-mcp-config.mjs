#!/usr/bin/env node
// check-mcp-config.mjs <file> — is this MCP client config safe to hand to a client?   exit 0 = pass, 1 = fail
// Reads the file only. Looks for: strict JSON, a server list, a startable entry per server, and secrets written
// into the file. Warnings do not fail the check.
import { readFileSync } from "node:fs";
const SECRET = /\b(sk-|sk_|pk_|ghp_|gho_|github_pat_|xox[baprs]-|AKIA|AIza|au_)[A-Za-z0-9_-]{12,}\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./;
export function checkConfig(text) {
  const fail = [], warn = [];
  if (text.charCodeAt(0) === 0xfeff) fail.push("the file starts with a byte-order mark; save it as UTF-8 without BOM");
  let json; try { json = JSON.parse(text.replace(/^\ufeff/, "")); } catch (e) { fail.push(`not strict JSON: ${e.message}`); return { ok: false, fail, warn, servers: 0 }; }
  const servers = json?.mcpServers ?? json?.mcp?.servers ?? json?.servers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) { fail.push("no server list found (mcpServers, mcp.servers or servers)"); return { ok: false, fail, warn, servers: 0 }; }
  for (const [name, s] of Object.entries(servers)) {
    if (!s || typeof s !== "object") { fail.push(`${name}: the entry is not an object`); continue; }
    const remote = typeof s.url === "string" || typeof s.serverUrl === "string";
    if (!remote && (typeof s.command !== "string" || !s.command.trim())) fail.push(`${name}: neither a command nor a url`);
    if ("args" in s && (!Array.isArray(s.args) || !s.args.every((a) => typeof a === "string"))) fail.push(`${name}: args must be a list of strings`);
    if (typeof s.command === "string" && /\s/.test(s.command.trim()) && !("args" in s)) fail.push(`${name}: command holds a whole command line; put the program in command and the rest in args`);
    if ("env" in s && (!s.env || typeof s.env !== "object" || !Object.values(s.env).every((v) => typeof v === "string"))) fail.push(`${name}: env must map names to strings`);
    for (const [k, v] of Object.entries(s.env ?? {})) if (typeof v === "string" && SECRET.test(v)) fail.push(`${name}: env.${k} holds what looks like a secret; keep it out of a file that is shared or committed`);
    for (const a of Array.isArray(s.args) ? s.args : []) if (typeof a === "string" && SECRET.test(a)) fail.push(`${name}: an argument holds what looks like a secret`);
    if (s.command === "npx") { const pkg = (s.args ?? []).find((a) => typeof a === "string" && !a.startsWith("-")); if (pkg && !/.@[\w.-]+$/.test(pkg)) warn.push(`${name}: ${pkg} is not pinned to a version, so what runs can change between sessions`); }
  }
  return { ok: fail.length === 0, fail, warn, servers: Object.keys(servers).length };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.argv[2]) { console.error("usage: check-mcp-config.mjs <file>"); process.exit(2); }
  const r = checkConfig(readFileSync(process.argv[2], "utf8"));
  for (const f of r.fail) console.log(`FAIL  ${f}`); for (const w of r.warn) console.log(`WARN  ${w}`);
  console.log(r.ok ? `PASS  ${r.servers} server(s)` : `${r.fail.length} problem(s)`); process.exit(r.ok ? 0 : 1);
}
