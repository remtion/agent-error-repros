// retrybench.mjs — one measured case per run. Node 18+, python3, curl. No network beyond 127.0.0.1.
//
//   node retrybench.mjs <client> <status> <method> <header> [cap seconds, default 8]
//
//   client: curl | curl_retry | py_urllib | py_requests | py_requests_retry | py_urllib3 | py_httpx
//           | node_fetch | node_undici_retry | node_axios | node_axios_retry | node_got
//   status: 429 | 503          method: GET | POST
//   header: none | sec3 | date3 | sec60     (Retry-After absent, "3", an HTTP-date 3 seconds ahead, "60")
//
// A local server refuses the first request with <status> (and the Retry-After header, if any) and answers
// every later request with 200. The client is started once, in its own process, with its default settings
// or with the one retry switch named in its label. Prints one JSON line:
//   requests_sent  how many requests reached the server
//   wait_s         seconds between the refusal and the second request, to the nearest half second (0 when there was none);
//                  8 when no second request had come 8 seconds after the refusal and the client was still running
//   final_status   the status the client ended with: 200, 429 or 503 (an error object that carries the status counts as that status);
//                  0 when it was still waiting at the 8 s cap
//
// Setup (same versions as the table):
//   npm i axios@1.22.0 axios-retry@4.5.0 got@16.3.2 undici@8.14.1
//   pip install requests==2.34.2 urllib3==2.8.0 httpx==0.29.0
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const CAP_S = Number(process.argv[6] ?? 8); // optional 5th argument: another cap in seconds, for looking past 8 s (the table uses 8)
const HERE = dirname(fileURLToPath(import.meta.url));
const PY = {
  py_urllib: `
import sys, urllib.request, urllib.error
url, method = sys.argv[1], sys.argv[2]
req = urllib.request.Request(url, data=(b"x=1" if method == "POST" else None), method=method)
try:
    print(urllib.request.urlopen(req).status)
except urllib.error.HTTPError as e:
    print(e.code)`,
  py_requests: `
import sys, requests
url, method = sys.argv[1], sys.argv[2]
print(requests.request(method, url, data=("x=1" if method == "POST" else None)).status_code)`,
  py_requests_retry: `
import sys, requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
url, method = sys.argv[1], sys.argv[2]
s = requests.Session()
s.mount("http://", HTTPAdapter(max_retries=Retry(total=3)))
print(s.request(method, url, data=("x=1" if method == "POST" else None)).status_code)`,
  py_urllib3: `
import sys, urllib3
url, method = sys.argv[1], sys.argv[2]
print(urllib3.PoolManager().request(method, url, body=(b"x=1" if method == "POST" else None)).status)`,
  py_httpx: `
import sys, httpx
url, method = sys.argv[1], sys.argv[2]
print(httpx.request(method, url, content=(b"x=1" if method == "POST" else None)).status_code)`,
};
const body = `(method === "POST" ? "x=1" : undefined)`;
const NODE = {
  node_fetch: `const [url, method] = process.argv.slice(1);
const r = await fetch(url, { method, body: ${body} }); console.log(r.status);`,
  node_undici_retry: `import { RetryAgent, Agent, request } from "undici";
const [url, method] = process.argv.slice(1);
try { const r = await request(url, { method, body: ${body}, dispatcher: new RetryAgent(new Agent()) }); await r.body.dump(); console.log(r.statusCode); }
catch (e) { console.log(e.statusCode ?? "ERR " + e.code); }`,
  node_axios: `import axios from "axios";
const [url, method] = process.argv.slice(1);
try { const r = await axios({ url, method, data: ${body} }); console.log(r.status); } catch (e) { console.log(e.response ? e.response.status : "ERR " + e.code); }`,
  node_axios_retry: `import axios from "axios"; import axiosRetry from "axios-retry";
const [url, method] = process.argv.slice(1);
const c = axios.create(); (axiosRetry.default ?? axiosRetry)(c);
try { const r = await c({ url, method, data: ${body} }); console.log(r.status); } catch (e) { console.log(e.response ? e.response.status : "ERR " + e.code); }`,
  node_got: `import got from "got";
const [url, method] = process.argv.slice(1);
try { const r = await got(url, { method, body: ${body} }); console.log(r.statusCode); } catch (e) { console.log(e.response ? e.response.statusCode : "ERR " + e.code); }`,
};

const [client, statusArg, method, header] = process.argv.slice(2);
const status = Number(statusArg);
if (!(client === "curl" || client === "curl_retry" || PY[client] || NODE[client]) || ![429, 503].includes(status) || !["GET", "POST"].includes(method) || !["none", "sec3", "date3", "sec60"].includes(header)) {
  console.error("usage: see the first lines of this file"); process.exit(2);
}

let count = 0, refusedAt = 0, secondAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer(async (req, res) => {
  req.resume();
  count += 1;
  if (count === 2) secondAt = Date.now();
  if (count > 1) { res.writeHead(200, { "content-type": "text/plain", "content-length": 2 }); res.end("ok"); return; }
  const h = { "content-type": "text/plain", "content-length": 4 };
  if (header === "sec3") h["retry-after"] = "3";
  if (header === "sec60") h["retry-after"] = "60";
  if (header === "date3") {
    // An HTTP-date has whole seconds only. Answer 200 ms past a second boundary so that "3 seconds ahead"
    // leaves 2.8 s to wait on every run instead of anything between 2 and 3.
    const now = Date.now();
    await sleep((1000 - (now % 1000) + 200) % 1000);
    h["retry-after"] = new Date(Math.floor(Date.now() / 1000) * 1000 + 3000).toUTCString();
  }
  res.writeHead(status, h); res.end("wait");
  refusedAt = Date.now();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/item`;

// The client must talk to the local server directly: no proxy settings from the surrounding shell.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PYTHONUNBUFFERED"));
let cmd, args;
if (client === "curl" || client === "curl_retry") {
  cmd = "curl"; // the body goes to stdout and the status is the last line: with -o /dev/null, curl 8.5.0 --retry stopped with exit code 23 instead of retrying
  args = ["-s", "-w", "\n%{http_code}\n", "--noproxy", "*", ...(client === "curl_retry" ? ["--retry", "3"] : []), ...(method === "POST" ? ["-d", "x=1"] : []), url];
} else if (PY[client]) { cmd = "python3"; args = ["-c", PY[client], url, method]; }
else { cmd = process.execPath; args = ["--input-type=module", "-e", NODE[client], url, method]; }

const child = spawn(cmd, args, { env, cwd: HERE, stdio: ["ignore", "pipe", "pipe"] });
let out = "", err = "", done = false;
child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
const exited = new Promise((r) => child.on("close", () => { done = true; r(); }));

// wait until the client ends, or until 8 s after the refusal with no second request
let capped = false;
for (;;) {
  if (done) break;
  if (refusedAt && !secondAt && Date.now() - refusedAt >= CAP_S * 1000) { capped = true; child.kill("SIGKILL"); break; }
  await sleep(25);
}
await exited;
server.close(); server.closeAllConnections?.();
const final = capped ? 0 : Number(out.trim().split("\n").pop());
if (!capped && ![200, 429, 503].includes(final)) { console.error(`client did not report a status: ${out.trim()} ${err.trim().split("\n").pop() ?? ""}`); process.exit(1); }
const wait = capped ? CAP_S : secondAt ? Math.round((secondAt - refusedAt) / 500) / 2 : 0; // nearest half second
if (secondAt) console.error(`exact wait: ${secondAt - refusedAt} ms`); // stderr only; the JSON line carries half seconds
console.log(JSON.stringify({ requests_sent: count, wait_s: wait, final_status: final }));
