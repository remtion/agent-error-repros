// mcpbench.mjs — one measured case per run. Node 20+, python3. Nothing leaves 127.0.0.1; the filesystem case works in a fresh temp directory and removes it.
//
//   node mcpbench.mjs ts_register     <sdk|client>       <version> <with_redirect|no_redirect>
//   node mcpbench.mjs py_list_tools   mcp                <version> <0|1|2>
//   node mcpbench.mjs fs_move_symlink server-filesystem  <version> <file_link|dir_link>
//
// ts_register      registerClient() of @modelcontextprotocol/sdk (1.x) or @modelcontextprotocol/client (2.x) against a local
//                  registration endpoint whose answer carries registration_access_token and registration_client_uri
//                  (RFC 7592) and, in the no_redirect variant, no redirect_uris (a client_credentials-only client).
// py_list_tools    ClientSession.list_tools() of the Python package mcp against a raw JSON-RPC stdio server with 3 tools,
//                  of which <0|1|2> carry an inputSchema the spec does not allow.
// fs_move_symlink  the move_file tool of @modelcontextprotocol/server-filesystem asked to move a symlink named "link"
//                  (to a file, or to a directory) to "renamed", inside its only allowed directory.
//
// Prints one JSON line with three numbers:
//   call_failed   1 when the call raised or the tool returned an error, else 0
//   kept          ts_register: how many of the two management fields are in the returned object (0, 1 or 2)
//                 py_list_tools: how many tools came back (0 to 3)
//                 fs_move_symlink: 1 when "renamed" is the symlink itself, else 0
//   target_moved  fs_move_symlink: 1 when the link's target is gone from its place (it was moved instead of the link), else 0;
//                 always 0 in the other two cases
//
// Each version is installed side by side, next to this file, under a name that carries the version:
//   npm i sdk-1.32.2@npm:@modelcontextprotocol/sdk@1.32.2        (sdk-<version>)
//   npm i client-2.5.0@npm:@modelcontextprotocol/client@2.5.0    (client-<version>)
//   npm i fs-2.5.0@npm:@modelcontextprotocol/server-filesystem@2.5.0   (fs-<version>)
//   python3 -m pip install --target py/mcp-2.3.0 mcp==2.3.0      (py/mcp-<version>)
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const [kind, pkg, version, variant] = process.argv.slice(2);
const out = (o) => console.log(JSON.stringify(o));

if (kind === "ts_register" && (pkg === "sdk" || pkg === "client") && ["with_redirect", "no_redirect"].includes(variant)) {
  const alias = `${pkg}-${version}`;
  const mod = pkg === "sdk" ? await import(`${alias}/client/auth.js`) : await import(alias);
  const server = createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const sent = raw ? JSON.parse(raw) : {};
    const body = { client_id: "c-123", client_secret: "s-456", client_id_issued_at: 1766188800, client_secret_expires_at: 0, client_name: sent.client_name, grant_types: sent.grant_types, token_endpoint_auth_method: "client_secret_basic",
      registration_access_token: "rat-789", registration_client_uri: `http://127.0.0.1:${server.address().port}/register/c-123` };
    if (variant === "with_redirect") body.redirect_uris = sent.redirect_uris;
    const text = JSON.stringify(body);
    res.writeHead(201, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }); res.end(text);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const clientMetadata = variant === "with_redirect"
    ? { client_name: "probe", redirect_uris: ["http://127.0.0.1:9/cb"], grant_types: ["authorization_code"] }
    : { client_name: "probe", redirect_uris: [], grant_types: ["client_credentials"] };
  let failed = 0, kept = 0;
  try {
    const info = await mod.registerClient(`http://127.0.0.1:${server.address().port}`, { clientMetadata });
    kept = ("registration_access_token" in info ? 1 : 0) + ("registration_client_uri" in info ? 1 : 0);
  } catch (e) { failed = 1; console.error("error:", String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 200)); }
  server.close();
  out({ call_failed: failed, kept, target_moved: 0 });
} else if (kind === "py_list_tools" && pkg === "mcp" && ["0", "1", "2"].includes(variant)) {
  const SERVER = `import json, sys
bad = int(sys.argv[1])
ok = {"type": "object", "properties": {"q": {"type": "string"}}}
tools = [
    {"name": "lookup", "description": "look something up", "inputSchema": {"type": "string"} if bad >= 1 else ok},
    {"name": "search", "description": "search", "inputSchema": {"type": "object", "properties": ["q"]} if bad >= 2 else ok},
    {"name": "healthy", "description": "always fine", "inputSchema": ok},
]
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    if "id" not in msg:
        continue
    m = msg.get("method")
    if m == "initialize":
        result = {"protocolVersion": msg["params"].get("protocolVersion", "2025-06-18"), "capabilities": {"tools": {}}, "serverInfo": {"name": "raw", "version": "0"}}
    elif m == "tools/list":
        result = {"tools": tools}
    elif m == "ping":
        result = {}
    else:
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32601, "message": "Method not found"}}) + "\\n"); sys.stdout.flush(); continue
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result}) + "\\n"); sys.stdout.flush()
`;
  const PROBE = `import asyncio, json, os, sys
import mcp
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
bad = sys.argv[1]
server_src = sys.argv[2]
async def main():
    params = StdioServerParameters(command=sys.executable, args=["-c", server_src, bad], env={"PATH": os.environ.get("PATH", "")})
    raised, names, err = 0, [], ""
    async with stdio_client(params) as streams:
        async with ClientSession(streams[0], streams[1]) as session:
            await session.initialize()
            try:
                names = [t.name for t in (await session.list_tools()).tools]
            except Exception as e:
                raised, err = 1, f"{type(e).__name__}: {str(e).splitlines()[0][:160]}"
    if err: print("error:", err, file=sys.stderr)
    print(json.dumps({"call_failed": raised, "kept": len(names), "target_moved": 0}))
asyncio.run(main())
`;
  const env = { PATH: process.env.PATH ?? "", PYTHONPATH: path.join(HERE, "py", `mcp-${version}`) };
  const r = spawnSync("python3", ["-c", PROBE, variant, SERVER], { encoding: "utf8", env, timeout: 60000 });
  const line = (r.stdout ?? "").trim().split("\n").pop();
  if (!line || !line.startsWith("{")) { console.error((r.stderr ?? "").trim().split("\n").slice(-3).join("\n")); process.exit(1); }
  const err = (r.stderr ?? "").split("\n").find((l) => l.startsWith("error:")); if (err) console.error(err);
  console.log(line.replace(/": /g, '":').replace(/, "/g, ',"'));
} else if (kind === "fs_move_symlink" && pkg === "server-filesystem" && ["file_link", "dir_link"].includes(variant)) {
  const require = createRequire(import.meta.url);
  const pkgDir = path.dirname(require.resolve(`fs-${version}/package.json`));
  const meta = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
  const bin = path.join(pkgDir, typeof meta.bin === "string" ? meta.bin : Object.values(meta.bin)[0]);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "au-fs-")));
  const targetName = variant === "file_link" ? "target.txt" : "target.d";
  if (variant === "file_link") fs.writeFileSync(path.join(root, targetName), "real content\n");
  else { fs.mkdirSync(path.join(root, targetName)); fs.writeFileSync(path.join(root, targetName, "inside.txt"), "x\n"); }
  fs.symlinkSync(targetName, path.join(root, "link"));
  const child = spawn(process.execPath, [bin, root], { stdio: ["pipe", "pipe", "ignore"] });
  let buf = ""; const waiting = new Map();
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    else if (m.id !== undefined && m.method) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "roots/list" ? { roots: [] } : {} }) + "\n"); } });
  let id = 0;
  const rpc = (method, params) => new Promise((res, rej) => { const n = ++id; const t = setTimeout(() => rej(new Error("timeout " + method)), 15000); waiting.set(n, (m) => { clearTimeout(t); res(m); }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  let failed = 0;
  try {
    await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "probe", version: "0" } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const r = await rpc("tools/call", { name: "move_file", arguments: { source: path.join(root, "link"), destination: path.join(root, "renamed") } });
    if (r.error || r.result?.isError) { failed = 1; console.error("tool said:", JSON.stringify(r.error ?? r.result?.content ?? "").slice(0, 200)); }
  } catch (e) { failed = 1; console.error("error:", String(e.message)); }
  child.kill();
  const lst = (p) => { try { return fs.lstatSync(path.join(root, p)); } catch { return null; } };
  const moved = lst("renamed"), target = lst(targetName);
  fs.rmSync(root, { recursive: true, force: true });
  out({ call_failed: failed, kept: moved?.isSymbolicLink() ? 1 : 0, target_moved: target ? 0 : 1 });
} else {
  console.error("usage: see the first lines of this file"); process.exit(2);
}
