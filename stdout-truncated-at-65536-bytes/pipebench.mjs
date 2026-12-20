// pipebench.mjs — one measured case per run. Linux, Node 18+, python3 for the python cases, sh and cat.
//
//   node pipebench.mjs node   <bytes> 0       <exit_now|exit_after_flush|exit_code> exit
//   node pipebench.mjs python <lines> <width> <default|flush_each|dash_u>           <TERM|INT>
//
// Prints one JSON line: {"written_bytes":…,"received_bytes":…,"lost_bytes":…}
// No network, no files written. The child is a copy of this script (node) or an inline program (python).
// Node cases measure the pipe itself: the reader starts one second later, so the result depends on the pipe's capacity
// (65,536 bytes by default on Linux). Python cases do not: the parent reads the whole time.
import { spawnSync } from "node:child_process";

const [writer, sizeArg, widthArg, how, stop] = process.argv.slice(2);
const size = Number(sizeArg), width = Number(widthArg);

if (writer === "__child") {
  // node child: write <bytes> to stdout, then leave in the requested way
  const n = Number(sizeArg), style = widthArg;
  const data = Buffer.alloc(n, 0x61);
  if (style === "exit_now") { process.stdout.write(data); process.exit(0); }
  else if (style === "exit_after_flush") process.stdout.write(data, () => process.exit(0));
  else { process.stdout.write(data); process.exitCode = 0; }
} else if (writer === "node") {
  // A real shell pipe whose reader starts one second later, so nothing is drained while the child is alive.
  const r = spawnSync("sh", ["-c", '"$0" "$1" __child "$2" "$3" | (sleep 1; cat)', process.execPath, process.argv[1], String(size), how], { maxBuffer: 1 << 26 });
  const got = r.stdout.length;
  console.log(JSON.stringify({ written_bytes: size, received_bytes: got, lost_bytes: size - got }));
} else if (writer === "python") {
  const CHILD = [
    "import sys, time",
    "n, width, flush = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3] == 'flush_each'",
    "for i in range(n):",
    "    print(f'{i:06d} ' + 'x' * (width + i % 7), flush=flush)",
    "time.sleep(30)",
  ].join("\n");
  const DRIVER = [
    "import json, os, signal, subprocess, sys, threading, time",
    "child, n, width, how, stop = sys.argv[1:6]",
    "env = {k: v for k, v in os.environ.items() if k != 'PYTHONUNBUFFERED'}",
    "cmd = [sys.executable] + (['-u'] if how == 'dash_u' else []) + ['-c', child, n, width, how]",
    "p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env)",
    "chunks = []",
    "reader = threading.Thread(target=lambda: chunks.append(p.stdout.read()))",
    "reader.start()  # the parent reads while the child prints, so the capacity of the pipe does not change the result",
    "time.sleep(1)",
    "p.send_signal(signal.SIGTERM if stop == 'TERM' else signal.SIGINT)",
    "reader.join()",
    "p.wait()",
    "got = len(chunks[0])",
    "written = sum(7 + int(width) + i % 7 + 1 for i in range(int(n)))",
    "print(json.dumps({'written_bytes': written, 'received_bytes': got, 'lost_bytes': written - got}))",
  ].join("\n");
  const r = spawnSync("python3", ["-c", DRIVER, CHILD, String(size), String(width), how, stop], { encoding: "utf8" });
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  process.stdout.write(r.stdout);
} else {
  console.error("usage: see the first lines of this file");
  process.exit(2);
}
