// mcplongcall.mjs — how does a long MCP tool call over Streamable HTTP end? One case per run. Node 20+. Only 127.0.0.1.
//
//   node mcplongcall.mjs <sdk version> <json|sse> <tool_s> <progress_every_s> <client_timeout_s> <reset 0|1>
//
//   sdk version         @modelcontextprotocol/sdk, installed next to this file as sdk-<version>
//                       (node setup.mjs, or: npm i sdk-1.32.3@npm:@modelcontextprotocol/sdk@1.32.3 zod@4.6.7); client and server are the same version
//   json|sse            the server answers the POST with one JSON document when the tool is done (enableJsonResponse),
//                       or opens an event stream at once and sends the result as an event
//   tool_s              how long the tool takes
//   progress_every_s    the tool sends a progress notification this often; 0 = never
//   client_timeout_s    the `timeout` request option of callTool; 0 = leave the SDK default (60 s)
//   reset               1 = pass resetTimeoutOnProgress: true
//
// Prints one JSON line:
//   ended_s       seconds until callTool returned or threw, to the nearest 5
//   outcome_code  0 the result arrived   1 the SDK's request timeout (-32001)   2 fetch's headers timeout
//                 3 fetch's body timeout or the stream ended   9 anything else
//   progress_seen how many progress notifications the client received
import { createServer } from "node:http";
const [version, mode, toolS, progressS, timeoutS, reset] = process.argv.slice(2);
if (!version || !["json", "sse"].includes(mode) || [toolS, progressS, timeoutS].some((x) => !/^\d+$/.test(x ?? "")) || !["0", "1"].includes(reset)) { console.error("usage: see the first lines of this file"); process.exit(2); }
const base = `sdk-${version}`;
const { McpServer } = await import(`${base}/server/mcp.js`);
const { StreamableHTTPServerTransport } = await import(`${base}/server/streamableHttp.js`);
const { Client } = await import(`${base}/client/index.js`);
const { StreamableHTTPClientTransport } = await import(`${base}/client/streamableHttp.js`);
const { z } = await import("zod");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a fresh server and transport per request (stateless), so nothing depends on session handling
const http = createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  if (req.method !== "POST") { res.writeHead(405).end(); return; }
  const server = new McpServer({ name: "slow", version: "0" });
  server.tool("slow", { seconds: z.number() }, async ({ seconds }, extra) => {
    const token = extra._meta?.progressToken;
    const every = Number(progressS);
    for (let t = 0; t < seconds; t++) {
      await sleep(1000);
      if (every && token !== undefined && (t + 1) % every === 0 && t + 1 < seconds) await extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: t + 1, total: seconds } });
    }
    return { content: [{ type: "text", text: "done" }] };
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: mode === "json" });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
});
http.requestTimeout = 0; http.headersTimeout = 0; http.keepAliveTimeout = 0; http.timeout = 0; // the server never gives up first
await new Promise((r) => http.listen(0, "127.0.0.1", r));

const client = new Client({ name: "probe", version: "0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${http.address().port}/mcp`)));
let seen = 0, code = 0, detail = "";
const options = { onprogress: () => { seen += 1; } };
if (Number(timeoutS)) options.timeout = Number(timeoutS) * 1000;
if (reset === "1") options.resetTimeoutOnProgress = true;
const t0 = Date.now();
try {
  const r = await client.callTool({ name: "slow", arguments: { seconds: Number(toolS) } }, undefined, options);
  if (r?.content?.[0]?.text !== "done") { code = 9; detail = JSON.stringify(r).slice(0, 200); }
} catch (e) {
  const cause = e?.cause?.code ?? e?.cause?.cause?.code ?? "";
  detail = `${e?.name}: ${String(e?.message).slice(0, 160)} | code ${e?.code ?? ""} | cause ${cause}`;
  code = e?.code === -32001 ? 1 : /HEADERS_TIMEOUT/.test(cause + detail) ? 2 : /BODY_TIMEOUT|terminated|SSE stream|disconnected/i.test(cause + detail) ? 3 : 9;
}
const ended = Math.round((Date.now() - t0) / 5000) * 5;
if (detail) console.error("detail:", detail);
console.log(JSON.stringify({ ended_s: ended, outcome_code: code, progress_seen: seen }));
try { await client.close(); } catch {}
http.close(); http.closeAllConnections?.();
process.exit(0);
