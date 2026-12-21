// bench.mjs — starts one MCP server over stdio, asks for its tool list, and reports what that costs.
// MATRIX_PARAM is "<package> [arguments]". No credentials are given and no tool is called: this measures the part
// every session pays before the first tool call — start-up time and the size of the tool definitions.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const [pkg, ...args] = (process.env.MATRIX_PARAM ?? "").split(" ").filter(Boolean);
const meta = JSON.parse(fs.readFileSync(path.join("node_modules", pkg, "package.json"), "utf8"));
const bin = typeof meta.bin === "string" ? meta.bin : meta.bin?.[pkg.split("/").pop()] ?? Object.values(meta.bin ?? {})[0];
const t0 = performance.now();
const child = spawn(process.execPath, [path.join("node_modules", pkg, bin), ...args], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, NO_COLOR: "1" } });
const waiting = new Map(); let buf = "";
child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); waiting.get(m.id)?.(m); } catch {} } });
const rpc = (id, method, params) => new Promise((resolve, reject) => { waiting.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); setTimeout(() => reject(new Error("no answer")), 30000); });
const out = { package: `${pkg}@${meta.version}`, answered: false };
try {
  const init = await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "context-cost-bench", version: "1" } });
  out.ready_ms = Math.round(performance.now() - t0);
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const list = await rpc(2, "tools/list", {});
  const tools = list.result?.tools ?? [], text = JSON.stringify(tools);
  out.answered = Array.isArray(list.result?.tools);
  out.tools = tools.length;
  out.tool_definition_chars = text.length;
  out.instructions_chars = (init.result?.instructions ?? "").length;
  out.approx_tokens = Math.round((text.length + out.instructions_chars) / 4); // an estimate: 4 characters per token
} catch (e) { out.error = String(e.message).slice(0, 60); }
child.kill();
console.log(JSON.stringify(out));
process.exit(0);
