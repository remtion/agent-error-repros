#!/usr/bin/env node
// add-mcp-server.mjs <npm-package>[@version] [server arguments] ... — queues MCP servers for the context-cost table.
//   node scripts/add-mcp-server.mjs @modelcontextprotocol/server-everything "some-mcp@1.2.3 --stdio"
// Each server is pinned to an exact version (the latest on npm when none is given) and added to the batch case
// matrix/mcp-server-context-cost-more, which runs on Linux only: in the first table 11 of 12 servers sent the same
// tool list on all three operating systems, so one OS per new server triples what a run can cover.
// Nothing runs here. Review the diff, commit, then start the matrix workflow with case=mcp-server-context-cost-more.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), BASE = path.join(ROOT, "matrix", "mcp-server-context-cost"), DIR = `${BASE}-more`;
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const args = process.argv.slice(2);
if (!args.length) { console.error("usage: node scripts/add-mcp-server.mjs <npm-package>[@version] [\"<package> <server arguments>\"] ..."); process.exit(1); }
const first = JSON.parse(fs.readFileSync(path.join(BASE, "case.json"), "utf8"));
const spec = fs.existsSync(path.join(DIR, "case.json")) ? JSON.parse(fs.readFileSync(path.join(DIR, "case.json"), "utf8"))
  : { ...first, title: `${first.title} — more servers (Linux only)`, os: ["ubuntu-latest"], packages: {}, params: [] };
let added = 0;
for (const arg of args) {
  const [pkgSpec, ...serverArgs] = arg.split(" ").filter(Boolean), at = pkgSpec.lastIndexOf("@");
  const name = at > 0 ? pkgSpec.slice(0, at) : pkgSpec; let version = at > 0 ? pkgSpec.slice(at + 1) : "";
  if (!NAME.test(name)) { console.error(`skipped "${arg}": not an npm package name`); continue; }
  if (first.packages[name] || spec.packages[name]) { console.log(`skipped ${name}: already in ${first.packages[name] ? "the first table" : "the batch"}`); continue; }
  if (!/^\d+\.\d+\.\d+/.test(version)) {
    try { version = execFileSync("npm", ["view", `${name}@${version || "latest"}`, "version"], { encoding: "utf8" }).trim().split("\n").pop().replace(/^.*'(.+)'$/, "$1"); }
    catch { console.error(`skipped ${name}: npm does not know it`); continue; }
  }
  spec.packages[name] = [version]; spec.params.push([name, ...serverArgs].join(" ")); added++;
  console.log(`queued ${name}@${version}${serverArgs.length ? ` (arguments: ${serverArgs.join(" ")})` : ""}`);
}
if (!added) process.exit(0);
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, "case.json"), JSON.stringify(spec, null, 2) + "\n");
fs.copyFileSync(path.join(BASE, "bench.mjs"), path.join(DIR, "bench.mjs"));
const cells = Object.keys(spec.packages).length;
console.log(`\nmatrix/mcp-server-context-cost-more: ${cells} server(s) = ${cells} cells x ${spec.repeats} runs on ${spec.os.join(", ")}.`);
console.log("Next: node scripts/matrix.mjs validate matrix/mcp-server-context-cost-more && git add matrix/mcp-server-context-cost-more && git commit, then run the matrix workflow with that case.");
