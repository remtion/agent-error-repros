#!/usr/bin/env node
// check-mcp-server.mjs [--timeout-ms 20000] -- <command> [args...]   exit 0 = pass, 1 = fail
// Starts a stdio MCP server the way a client would and checks, before it is wired into a client, that:
//   1. every line it writes on stdout is a JSON-RPC message (logs belong on stderr),
//   2. it answers initialize inside the time limit,
//   3. it answers tools/list, and each tool has a name and an input schema.
// It calls no tool, so nothing the server would do on a tool call happens.
import { spawn } from "node:child_process";
export function checkServer(command, args, { timeoutMs = 20_000, env = process.env } = {}) {
  return new Promise((resolve) => {
    const fail = [], noise = []; let init = null, tools = null, buf = "", stderr = "", done = false;
    const finish = (extra) => { if (done) return; done = true; clearTimeout(timer); try { child.kill(); } catch { /* already gone */ }
      if (extra) fail.push(extra);
      if (noise.length) fail.push(`${noise.length} stdout line(s) are not JSON-RPC, first: ${JSON.stringify(noise[0].slice(0, 60))}`);
      resolve({ ok: fail.length === 0, fail, server: init?.serverInfo ?? null, tools: (tools ?? []).map((t) => t.name), stderr_tail: (stderr.split("\n").find((l) => /Error|error:/.test(l)) ?? stderr.trim().split("\n").pop() ?? "").trim().slice(0, 200) }); };
    let child; try { child = spawn(command, args, { env, stdio: ["pipe", "pipe", "pipe"] }); } catch (e) { return resolve({ ok: false, fail: [`could not start: ${e.message}`], server: null, tools: [], stderr_tail: "" }); }
    const timer = setTimeout(() => finish(init ? "no answer to tools/list inside the time limit" : "no answer to initialize inside the time limit"), timeoutMs);
    child.on("error", (e) => finish(`could not start: ${e.message}`));
    child.on("close", (code) => finish(tools ? null : `the server exited (code ${code}) before answering`));
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000); });
    child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
      let m = null; try { m = JSON.parse(line); } catch { /* not JSON */ }
      if (!m || m.jsonrpc !== "2.0") { noise.push(line); continue; }
      if (m.id === 1) { if (m.error || !m.result) return finish(`initialize failed: ${JSON.stringify(m.error ?? m).slice(0, 120)}`); init = m.result; send({ jsonrpc: "2.0", method: "notifications/initialized" }); send({ jsonrpc: "2.0", id: 2, method: "tools/list" }); }
      if (m.id === 2) { if (m.error) return finish(`tools/list failed: ${JSON.stringify(m.error).slice(0, 120)}`); tools = m.result?.tools ?? [];
        for (const t of tools) if (typeof t?.name !== "string" || !t.inputSchema || typeof t.inputSchema !== "object") fail.push(`a tool has no name or no input schema: ${JSON.stringify(t).slice(0, 60)}`);
        finish(null); } } });
    const send = (o) => { try { child.stdin.write(JSON.stringify(o) + "\n"); } catch { /* closed */ } };
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "check-mcp-server", version: "1" } } });
  });
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf("--"), t = process.argv.indexOf("--timeout-ms");
  if (i < 0 || !process.argv[i + 1]) { console.error("usage: check-mcp-server.mjs [--timeout-ms N] -- <command> [args...]"); process.exit(2); }
  const r = await checkServer(process.argv[i + 1], process.argv.slice(i + 2), { timeoutMs: t > 0 && t < i ? Number(process.argv[t + 1]) : 20_000 });
  for (const f of r.fail) console.log(`FAIL  ${f}`);
  if (!r.ok && r.stderr_tail) console.log(`      server stderr: ${r.stderr_tail}`);
  console.log(r.ok ? `PASS  ${r.server?.name ?? "server"} ${r.server?.version ?? ""}: ${r.tools.length} tool(s) — ${r.tools.join(", ")}` : `${r.fail.length} problem(s)`); process.exit(r.ok ? 0 : 1);
}
