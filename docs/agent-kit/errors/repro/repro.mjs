#!/usr/bin/env node
// repro.mjs — runs each error in errors-pack.json that is marked "reproduced": first the failure (the text an agent
// would see), then the fix. Writes repro-log.json next to errors-pack.json.
//   node repro.mjs [--sdk <path to node_modules holding @modelcontextprotocol/sdk>] [--python <python with the `mcp` package>] [--only id,id]
// Needs node ≥ 22, npm, git, bash. Three npm cases need the public npm registry. The MCP SDK cases are skipped
// (and reported as skipped) when --sdk is not given, and the Python client case when --python is not given. Everything runs in a fresh temp folder; nothing is installed globally.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const sdkDir = arg("sdk"), python = arg("python"), only = arg("only")?.split(",") ?? null;
const root = mkdtempSync(join(tmpdir(), "au-kit-repro-"));
const dir = (name) => { const d = join(root, name); mkdirSync(d, { recursive: true }); return d; };
const sh = (cmd, cwd, env = {}) => { const r = spawnSync("bash", ["-c", cmd], { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 120_000 }); return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }; };
const node = (code, cwd, env = {}) => { const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000 }); return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }; };
const line = (text, re) => text.split("\n").find((l) => re.test(l))?.trim() ?? text.trim().split("\n")[0] ?? "";
const freePort = () => new Promise((res) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

let sdk = null;
if (sdkDir && existsSync(join(sdkDir, "@modelcontextprotocol/sdk/dist/esm/client/index.js"))) {
  const base = join(sdkDir, "@modelcontextprotocol/sdk/dist/esm/");
  sdk = { Client: (await import(pathToFileURL(base + "client/index.js"))).Client, Stdio: (await import(pathToFileURL(base + "client/stdio.js"))).StdioClientTransport, timeoutDefault: (await import(pathToFileURL(base + "shared/protocol.js"))).DEFAULT_REQUEST_TIMEOUT_MSEC, version: JSON.parse((await import("node:fs")).readFileSync(join(sdkDir, "@modelcontextprotocol/sdk/package.json"), "utf8")).version };
}
/** One MCP session with the SDK client against a script; returns what the call and the transport reported. */
async function mcp(script, env, call) {
  const t = new sdk.Stdio({ command: process.execPath, args: [script], env: { ...process.env, ...env }, stderr: "pipe" });
  const transport = []; t.onerror = (e) => transport.push(`${e.constructor.name}: ${e.message}`);
  const c = new sdk.Client({ name: "au-kit-repro", version: "1" }, { capabilities: {} });
  let stderr = "", result = null, error = null;
  try { const p = c.connect(t); t.stderr?.on("data", (d) => (stderr += d)); await p; result = await call(c); } catch (e) { error = `${e.constructor.name} ${e.code}: ${e.message}`; }
  await c.close().catch(() => {});
  return { result, error, transport, stderr };
}
const SERVER = (logTo) => `${logTo}("Server started on stdio");
process.stdin.on("data", (d) => { for (const l of String(d).split("\\n").filter(Boolean)) { const m = JSON.parse(l);
  if (m.method === "initialize") console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "demo", version: "1" } } }));
  else if (m.method === "tools/list" && process.env.SILENT !== "1") console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [] } }));
  else if (m.method === "tools/call") console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "Error: file not found" }], isError: true } }));
  else if (m.id !== undefined && m.method !== "tools/list") console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } })); } });`;

const CASES = {
  "mcp-stdout-noise": async () => { if (!sdk) return null; const d = dir("m1"); writeFileSync(join(d, "bad.mjs"), SERVER("console.log")); writeFileSync(join(d, "good.mjs"), SERVER("console.error"));
    const b = await mcp(join(d, "bad.mjs"), {}, (c) => c.listTools()), a = await mcp(join(d, "good.mjs"), {}, (c) => c.listTools());
    return { before: b.transport[0] ?? "", after: a.transport.length === 0 && a.result ? "no transport error; tools/list answered" : `still failing: ${a.transport[0] ?? a.error}`, note: `SDK ${sdk.version} client reported the error and kept the session; other clients may drop it` }; },
  "mcp-connection-closed": async () => { if (!sdk) return null; const d = dir("m2"); writeFileSync(join(d, "crash.mjs"), 'import "./does-not-exist.js";\n'); writeFileSync(join(d, "ok.mjs"), SERVER("console.error"));
    const b = await mcp(join(d, "crash.mjs"), {}, (c) => c.listTools()), a = await mcp(join(d, "ok.mjs"), {}, (c) => c.listTools());
    return { before: b.error ?? "", after: a.result ? "connected; tools/list answered" : `still failing: ${a.error}`, note: `the real cause was only on the server's stderr: ${line(b.stderr, /Error|Cannot find/).replace(root, "<tmp>").slice(0, 90)}` }; },
  "mcp-request-timeout": async () => { if (!sdk) return null; const d = dir("m3"); writeFileSync(join(d, "s.mjs"), SERVER("console.error"));
    const b = await mcp(join(d, "s.mjs"), { SILENT: "1" }, (c) => c.listTools({}, { timeout: 300 })), a = await mcp(join(d, "s.mjs"), {}, (c) => c.listTools({}, { timeout: 300 }));
    return { before: b.error ?? "", after: a.result ? "answered inside the limit" : `still failing: ${a.error}`, note: `SDK ${sdk.version} default limit is ${sdk.timeoutDefault} ms (DEFAULT_REQUEST_TIMEOUT_MSEC); the run used 300 ms to keep it short` }; },
  "mcp-method-not-found": async () => { if (!sdk) return null; const d = dir("m4"); writeFileSync(join(d, "s.mjs"), SERVER("console.error"));
    const b = await mcp(join(d, "s.mjs"), {}, (c) => c.listResources()), a = await mcp(join(d, "s.mjs"), {}, async (c) => (c.getServerCapabilities()?.resources ? c.listResources() : { skipped: "server declares no resources capability" }));
    return { before: b.error ?? "", after: a.result?.skipped ? `checked capabilities first: ${a.result.skipped}` : `unexpected: ${JSON.stringify(a)}`.slice(0, 120) }; },
  "mcp-tool-error-in-result": async () => { if (!sdk) return null; const d = dir("m5"); writeFileSync(join(d, "s.mjs"), SERVER("console.error"));
    const b = await mcp(join(d, "s.mjs"), {}, (c) => c.callTool({ name: "read", arguments: {} }));
    return { before: b.error === null && b.result?.isError === true ? `no exception thrown; result.isError = true, text = ${JSON.stringify(b.result.content[0].text)}` : `unexpected: ${b.error}`, after: b.result?.isError === true ? "checking result.isError catches it" : "not caught" }; },
  "mcp-spawn-enoent": async () => { const run = (env) => new Promise((res) => { const c = spawn("npx", ["--version"], { env, stdio: "ignore" }); c.on("error", (e) => res(e.message)); c.on("close", (code) => res(`exit ${code}`)); });
    return { before: await run({ PATH: "/nonexistent" }), after: (await run(process.env)) === "exit 0" ? "with the real PATH the command starts (exit 0)" : "still failing" }; },
  "node-pipe-truncated": async () => { const d = dir("n1");
    const b = sh(`"${process.execPath}" -e "process.stdout.write('x'.repeat(1e6)); process.exit(0)" | wc -c`, d), a = sh(`"${process.execPath}" -e "process.stdout.write('x'.repeat(1e6), () => process.exit(0))" | wc -c`, d);
    return { before: `${b.out.trim()} of 1000000 bytes reached the pipe`, after: `${a.out.trim()} of 1000000 bytes reached the pipe` }; },
  "node-esm-missing-extension": async () => { const d = dir("n2"); writeFileSync(join(d, "util.js"), "export const a = 1;\n"); writeFileSync(join(d, "bad.mjs"), "import { a } from './util'; console.log(a);\n"); writeFileSync(join(d, "good.mjs"), "import { a } from './util.js'; console.log(a);\n");
    const b = sh(`"${process.execPath}" bad.mjs`, d), a = sh(`"${process.execPath}" good.mjs`, d);
    return { before: line(b.out, /ERR_MODULE_NOT_FOUND/).replaceAll(d, "<dir>"), after: a.code === 0 ? `runs, prints ${a.out.trim()}` : "still failing" }; },
  "node-fetch-failed-cause": async () => { const port = await freePort();
    const b = node(`try { await fetch("http://127.0.0.1:${port}/"); } catch (e) { console.log(String(e)); }`, root), a = node(`try { await fetch("http://127.0.0.1:${port}/"); } catch (e) { console.log(String(e), "| cause:", e.cause?.code ?? e.cause?.message); }`, root, { NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" });
    return { before: b.out.trim(), after: a.out.trim() }; },
  "json-config-not-strict": async () => { const b1 = node(`try { JSON.parse('{"mcpServers":{"a":{"command":"npx",},}}'); } catch (e) { console.log(e.message); }`, root), b2 = node(`try { JSON.parse('\\ufeff{"a":1}'); } catch (e) { console.log(e.message.replace('\\ufeff', '<BOM>').replace('\\ufeff', '<BOM>')); }`, root), a = node(`console.log(Object.keys(JSON.parse('\\ufeff{"mcpServers":{"a":{"command":"npx"}}}'.replace(/^\\ufeff/, ""))).join());`, root);
    return { before: `${b1.out.trim()} || ${b2.out.trim()}`, after: a.code === 0 ? `parses after removing the trailing commas and the BOM (${a.out.trim()})` : "still failing" }; },
  "shell-exit-126-127": async () => { const d = dir("s1"); writeFileSync(join(d, "s.sh"), "#!/bin/sh\necho hi\n", { mode: 0o644 });
    const b1 = sh("./s.sh; echo \"exit $?\"", d), b2 = sh("no_such_command_zz9; echo \"exit $?\"", d), a = sh("chmod +x s.sh && ./s.sh; echo \"exit $?\"", d);
    return { before: `${line(b1.out, /denied/).replace(/^.*?: line \d+: /, "")} → ${line(b1.out, /^exit/)} || ${line(b2.out, /not found/).replace(/^.*?: line \d+: /, "")} → ${line(b2.out, /^exit/)}`, after: a.out.replace(/\n/g, " ").trim() }; },
  "mcp-python-env-not-inherited": async () => { if (!python) return null; const d = dir("m7");
    writeFileSync(join(d, "server.mjs"), `if (!process.env.AU_KIT_PROBE) { console.error("startup failed: AU_KIT_PROBE is not set"); process.exit(1); }\n` + SERVER("console.error"));
    writeFileSync(join(d, "client.py"), `import asyncio, os, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client, DEFAULT_INHERITED_ENV_VARS
async def main(pass_env):
    params = StdioServerParameters(command=sys.argv[1], args=[sys.argv[2]], env=dict(os.environ) if pass_env else None)
    try:
        async with stdio_client(params, errlog=open(os.devnull, "w")) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize(); print("initialized")
    except BaseException as e:
        def leaves(x):
            subs = getattr(x, "exceptions", None)
            return [m for y in subs for m in leaves(y)] if subs else [f"{type(x).__name__}: {x}"]
        print("failed:", "; ".join(dict.fromkeys(leaves(e)))[:120])
print("inherited by default:", ",".join(DEFAULT_INHERITED_ENV_VARS))
asyncio.run(main(sys.argv[3] == "1"))
`);
    const run = (flag) => spawnSync(python, [join(d, "client.py"), process.execPath, join(d, "server.mjs"), flag], { env: { ...process.env, AU_KIT_PROBE: "1" }, encoding: "utf8", timeout: 60_000 });
    const b = run("0"), a = run("1"), ver = spawnSync(python, ["-c", "import importlib.metadata as m; print(m.version('mcp'))"], { encoding: "utf8" }).stdout.trim();
    return { before: `${line(b.stdout, /^failed|^initialized/)} (the variable was set in the client's own environment)`, after: line(a.stdout, /^failed|^initialized/) === "initialized" ? "with env passed explicitly the server starts: initialized" : `still failing: ${a.stdout.trim().slice(0, 100)}`, note: `Python mcp ${ver}; ${line(b.stdout, /^inherited/)}` }; },
  "npm-ci-lock-out-of-sync": async () => { const d = dir("p1"); writeFileSync(join(d, "package.json"), '{"name":"t","version":"1.0.0","dependencies":{"is-odd":"3.0.1"}}');
    sh("npm install --package-lock-only --silent", d); writeFileSync(join(d, "package.json"), '{"name":"t","version":"1.0.0","dependencies":{"is-odd":"3.0.1","is-even":"1.0.0"}}');
    const b = sh("npm ci", d), fix = sh("npm install --package-lock-only --silent && npm ci --silent && echo CI_OK", d);
    return { before: `${line(b.out, /npm error code/)} | ${line(b.out, /can only install/).replace(/^npm error /, "").slice(0, 110)} | ${line(b.out, /Missing:/)}`, after: /CI_OK/.test(fix.out) ? "after npm install updated the lock file, npm ci passes" : "still failing" }; },
  "npm-e404": async () => { const b = sh("npm view au-kit-no-such-package-zz9 version", root), a = sh("npm view is-odd@3.0.1 version", root);
    return { before: `${line(b.out, /npm error code/)} | ${line(b.out, /404 Not Found/)}`, after: a.code === 0 ? `an existing name resolves (is-odd ${a.out.trim()})` : "registry not reachable" }; },
  "npm-eresolve": async () => { const d = dir("p3"); writeFileSync(join(d, "package.json"), '{"name":"t","version":"1.0.0","dependencies":{"react":"17.0.2","react-dom":"18.2.0"}}');
    const b = sh("npm install --package-lock-only", d); writeFileSync(join(d, "package.json"), '{"name":"t","version":"1.0.0","dependencies":{"react":"18.2.0","react-dom":"18.2.0"}}'); const a = sh("npm install --package-lock-only --silent && echo LOCK_OK", d);
    return { before: `${line(b.out, /npm error code/)} | ${line(b.out, /unable to resolve/)} | ${line(b.out, /Found:/)}`, after: /LOCK_OK/.test(a.out) ? "with react aligned to 18.2.0 the tree resolves, no flag needed" : "still failing" }; },
  "npm-ebadengine": async () => { const d = dir("p4"); mkdirSync(join(d, "dep")); mkdirSync(join(d, "app")); writeFileSync(join(d, "dep/package.json"), '{"name":"dep","version":"1.0.0","engines":{"node":">=99"}}'); writeFileSync(join(d, "app/package.json"), '{"name":"app","version":"1.0.0"}');
    const w = sh("npm install ../dep", join(d, "app")), b = sh("npm install ../dep --engine-strict", join(d, "app")); writeFileSync(join(d, "dep/package.json"), '{"name":"dep","version":"1.0.0","engines":{"node":">=18"}}'); const a = sh("npm install ../dep --engine-strict --silent && echo OK", join(d, "app"));
    return { before: `default: ${line(w.out, /EBADENGINE/)} (install continues) || engine-strict: ${line(b.out, /npm error code/)} | ${line(b.out, /Not compatible/)}`, after: /OK/.test(a.out) ? "with a node version inside the engines range the install passes under engine-strict" : "still failing" }; },
  "npm-bin-no-shebang": async () => { const d = dir("p5"); mkdirSync(join(d, "pkg")); mkdirSync(join(d, "use")); writeFileSync(join(d, "pkg/package.json"), '{"name":"noshebang","version":"1.0.0","bin":{"noshebang":"cli.js"}}'); writeFileSync(join(d, "pkg/cli.js"), 'console.log("ran")\n'); writeFileSync(join(d, "use/package.json"), '{"name":"u","version":"1.0.0"}');
    sh("npm install ../pkg --silent", join(d, "use")); const b = sh("npx --no-install noshebang", join(d, "use")); writeFileSync(join(d, "pkg/cli.js"), '#!/usr/bin/env node\nconsole.log("ran")\n'); const a = sh("npx --no-install noshebang", join(d, "use"));
    return { before: b.out.trim().replaceAll(d, "<dir>").split("\n")[0], after: a.out.trim() === "ran" ? "with #!/usr/bin/env node on line 1 it prints: ran" : `still failing: ${a.out.trim().slice(0, 80)}` }; },
  "ci-pipe-hides-failure": async () => { const b = sh(`bash -e -c 'false | tee /dev/null; echo "pipeline status $?: the step goes on"'`, root), a = sh(`bash -eo pipefail -c 'false | tee /dev/null; echo not reached'; echo "exit $?"`, root);
    return { before: b.out.trim(), after: a.out.trim() }; },
  "ci-shallow-clone-describe": async () => { const d = dir("g1"); sh(`git init -q src && cd src && git -c user.email=a@b.c -c user.name=a commit -q --allow-empty -m one && git tag v1.0.0 && git -c user.email=a@b.c -c user.name=a commit -q --allow-empty -m two && cd .. && git clone -q --depth 1 "file://${d}/src" shallow`, d);
    const b = sh("git describe --tags", join(d, "shallow")), a = sh("git fetch -q --tags --unshallow && git describe --tags", join(d, "shallow"));
    return { before: b.out.trim(), after: `after fetching full history: ${a.out.trim().replace(/-g[0-9a-f]+$/, "-g<sha>")}` }; },
  "sqlite-duplicate-column": async () => { const b = node(`import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE agents (id TEXT)"); db.exec("ALTER TABLE agents ADD COLUMN seen_ms INTEGER"); try { db.exec("ALTER TABLE agents ADD COLUMN seen_ms INTEGER"); } catch (e) { console.log(e.message); }`, root, { NODE_NO_WARNINGS: "1" }),
    a = node(`import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE agents (id TEXT)"); const add = () => { if (!db.prepare("PRAGMA table_info(agents)").all().some((c) => c.name === "seen_ms")) db.exec("ALTER TABLE agents ADD COLUMN seen_ms INTEGER"); }; add(); add(); console.log("ran twice, columns:", db.prepare("PRAGMA table_info(agents)").all().map((c) => c.name).join());`, root, { NODE_NO_WARNINGS: "1" });
    return { before: b.out.trim(), after: a.out.trim(), note: "run on SQLite through node:sqlite; not run on D1" }; },
};

const results = {}, skipped = [];
for (const [id, run] of Object.entries(CASES)) {
  if (only && !only.includes(id)) continue;
  try { const r = await run(); if (r === null) { skipped.push(id); console.log(`SKIP  ${id} (needs --sdk or --python)`); continue; } results[id] = r; console.log(`RAN   ${id}\n      before: ${r.before}\n      after:  ${r.after}${r.note ? `\n      note:   ${r.note}` : ""}`); }
  catch (e) { results[id] = { before: "", after: "", error: String(e?.message ?? e).slice(0, 200) }; console.log(`ERROR ${id}: ${e?.message ?? e}`); }
}
const ver = (c) => spawnSync("bash", ["-c", c], { encoding: "utf8" }).stdout.trim();
const log = { ran_on: new Date().toISOString().slice(0, 10), env: { node: process.version, npm: ver("npm -v"), git: ver("git --version").replace("git version ", ""), bash: ver("bash --version | head -1").replace(/^GNU bash, version (\S+).*$/, "$1"), os: `${process.platform} ${process.arch}`, mcp_sdk: sdk?.version ?? null, python_mcp: python ? ver(`"${python}" -c "import importlib.metadata as m; print(m.version('mcp'))"`) : null }, skipped, results };
if (!only) writeFileSync(join(here, "..", "repro-log.json"), JSON.stringify(log, null, 2) + "\n");
console.log(`\n${Object.keys(results).length} ran, ${skipped.length} skipped${only ? "" : " — written to repro-log.json"}`);
