// timeoutbench.mjs — how long does an HTTP client wait for a server that stops talking? One case per run.
// Needs Node 18+; python3 for the urllib cases, curl for the curl cases. Talks only to 127.0.0.1.
//
//   node timeoutbench.mjs <client> <headers_after_s> <chunk_every_s> <guard_s>
//
//   client           fetch | http_get | http_get_listen | urllib | curl
//                    http_get_listen = http_get that always has a 'timeout' listener which destroys the request
//   headers_after_s  seconds before the server sends the status line, headers and one body byte; -1 = never
//   chunk_every_s    after that, one more body byte every this many seconds, forever; 0 = nothing more
//   guard_s          the caller's own limit; 0 = none.
//                    fetch: AbortSignal.timeout   http_get*: the `timeout` option + destroy on 'timeout'
//                    urllib: urlopen(timeout=)    curl: --max-time
//
// Prints one JSON line: {"waited_s":…,"outcome_code":…}
//   waited_s      seconds until the call ended, to the nearest 5; watching stops at 330
//   outcome_code  0 finished normally   1 the caller's guard ended it   2 the client's own headers timeout
//                 3 the client's own body timeout   4 still waiting when watching stopped at 330 s   9 anything else
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const CAP_S = 330;

export async function runCase(client, headersAfter, chunkEvery, guard) {
  const timers = [];
  const server = http.createServer((req, res) => {
    if (headersAfter < 0) return; // accepted, never answered
    timers.push(setTimeout(() => {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.write("x");
      if (chunkEvery > 0) timers.push(setInterval(() => res.write("x"), chunkEvery * 1000));
    }, headersAfter * 1000));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  let kill = () => {};
  // Since Node 19 the default agent sets a 5 s socket timeout. It only emits 'timeout' on the request;
  // nothing ends unless a listener destroys it. So the listener is attached only when asked for.
  const httpGet = (alwaysListen) => new Promise((resolve) => {
    const done = (e) => resolve(e && e.message === "guard" ? 1 : e ? 9 : 0);
    const req = http.get(url, guard ? { timeout: guard * 1000 } : {}, (res) => { res.on("data", () => {}); res.on("end", () => done()); res.on("error", done); });
    if (guard || alwaysListen) req.on("timeout", () => req.destroy(new Error("guard")));
    req.on("error", done);
    kill = () => req.destroy();
  });
  const call = {
    fetch: async () => {
      try { const res = await fetch(url, guard ? { signal: AbortSignal.timeout(guard * 1000) } : {}); await res.arrayBuffer(); return 0; }
      catch (e) {
        if (e.name === "TimeoutError" || e.name === "AbortError") return 1;
        const code = e.cause?.code ?? e.code;
        return code === "UND_ERR_HEADERS_TIMEOUT" ? 2 : code === "UND_ERR_BODY_TIMEOUT" ? 3 : 9;
      }
    },
    http_get: () => httpGet(false),
    http_get_listen: () => httpGet(true),
    urllib: () => new Promise((resolve) => {
      const py = "import sys, urllib.request\ng = float(sys.argv[2])\ntry:\n    urllib.request.urlopen(sys.argv[1], timeout=g if g else None).read()\n    print(0)\nexcept Exception as e:\n    print(1 if 'timed out' in str(e) else 9)\n";
      const p = spawn("python3", ["-c", py, url, String(guard)], { stdio: ["ignore", "pipe", "ignore"] });
      let out = ""; p.stdout.on("data", (d) => (out += d));
      p.on("close", () => resolve(Number(out.trim() || 9)));
      kill = () => p.kill("SIGKILL");
    }),
    curl: () => new Promise((resolve) => {
      const p = spawn("curl", ["-s", "-o", "/dev/null", ...(guard ? ["--max-time", String(guard)] : []), url], { stdio: "ignore" });
      p.on("close", (code) => resolve(code === 0 ? 0 : code === 28 ? 1 : 9));
      kill = () => p.kill("SIGKILL");
    }),
  }[client];
  if (!call) throw new Error(`unknown client ${client}`);
  const t0 = Date.now();
  let capTimer;
  const cap = new Promise((r) => { capTimer = setTimeout(() => r(4), CAP_S * 1000); });
  const outcome = await Promise.race([call(), cap]);
  const waited = outcome === 4 ? CAP_S : Math.round((Date.now() - t0) / 5000) * 5;
  clearTimeout(capTimer);
  kill();
  for (const t of timers) { clearTimeout(t); clearInterval(t); }
  server.closeAllConnections?.();
  server.close();
  return { waited_s: waited, outcome_code: outcome };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [client, h, c, g] = process.argv.slice(2);
  if (!client) { console.error("usage: node timeoutbench.mjs <client> <headers_after_s> <chunk_every_s> <guard_s>"); process.exit(2); }
  console.log(JSON.stringify(await runCase(client, Number(h), Number(c), Number(g))));
  process.exit(0);
}
