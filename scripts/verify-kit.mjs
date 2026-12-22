#!/usr/bin/env node
// verify-kit.mjs — static checks for the files an agent reads under docs/agent-kit/.
// Covers the 25-entry error pack (docs/agent-kit/errors/) and the au-90 data, schemas and
// check scripts (docs/agent-kit/beyond-errors/). Node 22 or later, nothing installed, no network.
// exit 0 = every check passed, 1 = at least one failed.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { load, limits, recipe, changes, renderLimits, renderRecipe, renderChanges } from "../docs/agent-kit/beyond-errors/proto/lookup.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const TODAY = new Date().toISOString().slice(0, 10);
let n = 0;
let bad = 0;
const ok = (label, cond, extra) => {
  n += 1;
  if (!cond) {
    bad += 1;
    console.log(`  FAIL  ${label}${extra !== undefined ? " — " + String(typeof extra === "string" ? extra : JSON.stringify(extra)).slice(0, 400) : ""}`);
  } else {
    console.log(`  PASS  ${label}`);
  }
};

// A small JSON Schema checker: only the keywords the kit's schemas use.
function validate(v, s, path = "$", errs = []) {
  if ("const" in s && v !== s.const) errs.push(`${path}: must be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: not one of ${s.enum.join("|")}`);
  if (s.type) {
    const t = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
    if (t !== s.type) { errs.push(`${path}: expected ${s.type}, got ${t}`); return errs; }
  }
  if (typeof v === "string") {
    if (s.minLength && v.length < s.minLength) errs.push(`${path}: shorter than ${s.minLength}`);
    if (s.maxLength && v.length > s.maxLength) errs.push(`${path}: longer than ${s.maxLength} (${v.length})`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${path}: does not match ${s.pattern}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems && v.length < s.minItems) errs.push(`${path}: fewer than ${s.minItems} items`);
    if (s.maxItems && v.length > s.maxItems) errs.push(`${path}: more than ${s.maxItems} items`);
    if (s.items) v.forEach((x, i) => validate(x, s.items, `${path}[${i}]`, errs));
  }
  if (s.type === "object" && v && typeof v === "object") {
    for (const k of s.required ?? []) if (!(k in v)) errs.push(`${path}: missing ${k}`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties?.[k]) validate(x, s.properties[k], `${path}.${k}`, errs);
      else if (s.additionalProperties === false) errs.push(`${path}: unexpected key ${k}`);
    }
  }
  return errs;
}

const HYPE = /\b(best|fastest|revolutionary|guarantee[sd]?|proven|10x|state.of.the.art|world.class|blazing|seamless(ly)?|effortless(ly)?|supercharge[sd]?|game.chang\w+|magic(al)?|instantly|never fails?|always works|most common|most popular|cutting.edge|powerful|must.have)\b|100\s?%/i;
const PROMISE = /\bnotif(?!ications\/)\w*|\balert(s|ed)? you\b|\bwe('| wi)ll (tell|let|email|message|ping)\b|\byou('| wi)ll be (told|alerted|emailed|pinged)\b/i;
const GUESS = /\b(probably|maybe|perhaps|might|presumably|reportedly|apparently|supposedly|i think|we think|it seems|seems to|likely|unlikely|should work|as far as (i|we) know|rumou?r|unconfirmed|tbd|todo)\b/i;

const errorsRoot = "docs/agent-kit/errors";
const beyondRoot = "docs/agent-kit/beyond-errors";

console.log("errors pack");
{
  const pack = JSON.parse(read(`${errorsRoot}/errors-pack.json`));
  const schema = JSON.parse(read(`${errorsRoot}/errors-pack.schema.json`));
  const log = JSON.parse(read(`${errorsRoot}/repro-log.json`));
  const errs = validate(pack, schema);
  ok("errors-pack.json is valid against errors-pack.schema.json", errs.length === 0, errs.slice(0, 4));
  ok("the checker rejects a broken pack (wrong area, extra key, 24 entries)", (() => {
    const b = structuredClone(pack);
    b.errors[0].area = "other";
    b.errors[1].score = 9;
    b.errors.pop();
    const e = validate(b, schema);
    return e.some((x) => /not one of/.test(x)) && e.some((x) => /unexpected key score/.test(x)) && e.some((x) => /fewer than 25/.test(x));
  })());
  ok("25 entries with unique ids, every area present", pack.errors.length === 25
    && new Set(pack.errors.map((e) => e.id)).size === 25
    && ["mcp", "cli", "npm", "github-actions", "cloudflare"].every((a) => pack.errors.some((e) => e.area === a)));
  const rep = pack.errors.filter((e) => e.evidence.level === "reproduced");
  const doc = pack.errors.filter((e) => e.evidence.level === "documented");
  ok("20 reproduced and 5 documented entries", rep.length === 20 && doc.length === 5, { reproduced: rep.length, documented: doc.length });
  ok("every reproduced entry is in the run log with the failure and the fix observed, word for word", rep.every((e) => {
    const r = log.results[e.id];
    return r && !r.error && r.before === e.evidence.observed_before && r.after === e.evidence.observed_after && e.evidence.repro === `repro/repro.mjs#${e.id}`;
  }), rep.filter((e) => !log.results[e.id]).map((e) => e.id));
  ok("the run log has no skipped or failed case", log.skipped.length === 0 && Object.values(log.results).every((r) => !r.error && r.before && r.after && !/still failing|unexpected|not caught|not reachable/.test(r.after)));
  ok("every documented entry names at least one source and says nothing was observed", doc.every((e) => e.evidence.sources?.length >= 1 && !("observed_before" in e.evidence)));
  ok("each entry's match patterns compile and one of them finds its own symptom or observed failure", pack.errors.every((e) => e.match.some((m) => {
    try { return new RegExp(m, "i").test(e.symptom) || new RegExp(m, "i").test(e.evidence.observed_before ?? ""); } catch { return false; }
  })));
  ok("no match pattern is so loose that it matches unrelated text", pack.errors.every((e) => e.match.every((m) => {
    try { return !new RegExp(m, "i").test("The build finished and all tests passed."); } catch { return false; }
  })));
  ok("no entry carries a temp folder, home path or user name from the machine it ran on", !/\/tmp\/|\/home\/|\/root\/|au-kit-repro-|\/Users\//.test(JSON.stringify(pack.errors.map((e) => [e.evidence, e.cause, e.fix, e.diagnose]))));
  const md = read(`${errorsRoot}/errors-pack.md`);
  const jsonl = read(`${errorsRoot}/errors-pack.jsonl`).trim().split("\n").map((l) => JSON.parse(l));
  ok("errors-pack.md has every entry: id, symptom, cause, diagnose and fix, the same words as the JSON", pack.errors.every((e) => md.includes(`- id: \`${e.id}\``) && md.includes(e.symptom) && md.includes(e.cause) && md.includes(e.diagnose) && md.includes(e.fix)) && (md.match(/^### /gm) ?? []).length === 25);
  ok("errors-pack.jsonl has one line per entry with the same words, each under 1 KB", jsonl.length === 25 && jsonl.every((l, i) => l.id === pack.errors[i].id && l.fix === pack.errors[i].fix && l.cause === pack.errors[i].cause && l.evidence === pack.errors[i].evidence.level && JSON.stringify(l).length < 1024));
  ok("the Markdown says which entries were run and which were not", (md.match(/evidence: reproduced/g) ?? []).length === rep.length && (md.match(/evidence: documented, not run/g) ?? []).length === doc.length);
  ok("every source cited by the error pack is on a vendor's own documentation host", pack.errors.flatMap((e) => e.evidence.sources ?? []).every((u) => {
    try { return ["docs.github.com", "github.com", "docs.npmjs.com", "developers.cloudflare.com"].includes(new URL(u).host); } catch { return false; }
  }));
}

console.log("\nbeyond-errors: schema and evidence");
const data = load(join(root, beyondRoot, "data"));
for (const [name, rows] of Object.entries(data)) {
  const schema = JSON.parse(read(`${beyondRoot}/schema/${name}.schema.json`));
  const errs = rows.flatMap((r, i) => validate(r, schema, `${name}[${i}]`));
  ok(`${name}: ${rows.length} records (3 to 5), all valid against schema/${name}.schema.json, ids unique`, rows.length >= 3 && rows.length <= 5 && errs.length === 0 && new Set(rows.map((r) => r.id)).size === rows.length, errs.slice(0, 3));
}
{
  const all = Object.entries(data).flatMap(([set, rows]) => rows.map((r) => ({ set, ...r })));
  const VENDOR = ["developers.cloudflare.com", "workers.cloudflare.com", "docs.npmjs.com", "github.blog", "docs.github.com", "github.com", "news.ycombinator.com"];
  ok(`every record (${all.length}) has evidence with a level, the day it was checked and how`, all.every((r) => r.evidence?.level && /^\d{4}-\d{2}-\d{2}$/.test(r.evidence.checked_on) && r.evidence.how.length >= 20));
  ok("a record with no evidence, or evidence with no date, is rejected by the schema", ["compat", "changes"].every((s) => {
    const a = structuredClone(data[s][0]); delete a.evidence;
    const b = structuredClone(data[s][0]); delete b.evidence.checked_on;
    const sch = JSON.parse(read(`${beyondRoot}/schema/${s}.schema.json`));
    return validate(a, sch).some((e) => /missing evidence/.test(e)) && validate(b, sch).some((e) => /missing checked_on/.test(e));
  }));
  ok("measured evidence names the environment it ran on; vendor evidence links the vendor's own site", all.every((r) => (r.evidence.level === "measured" ? typeof r.evidence.env === "string" && /node v\d+/.test(r.evidence.env) : r.evidence.sources?.length >= 1) && (r.evidence.sources ?? []).every((u) => { try { return VENDOR.includes(new URL(u).host); } catch { return false; } })));
  ok("no date is in the future, and no record was checked before the thing it describes took effect", all.every((r) => r.evidence.checked_on <= TODAY && (!r.as_of || r.as_of <= TODAY) && (!r.date || (r.date.effective.slice(0, 10) <= TODAY && r.date.effective <= r.evidence.checked_on))));
  ok("compat: every limit has a name, a value and a unit; every record says what was not checked", data.compat.every((r) => r.limits.every((l) => l.name && l.value !== undefined && l.value !== null && l.value !== "" && l.unit) && r.not_checked.length >= 10));
  ok("recipes: 2 to 7 steps, a way to verify, and any script or file they point to exists", data.recipes.every((r) => r.steps.length >= 2 && r.steps.length <= 7 && r.verify && (!r.check || existsSync(join(root, beyondRoot, r.check))) && (r.files ?? []).every((f) => existsSync(join(root, beyondRoot, f)))));
  ok("checks: each record's script exists and its run line names that script", data.checks.every((c) => existsSync(join(root, beyondRoot, c.script)) && c.run.includes(c.script)));
  ok("changes: each has a date, a source on the vendor's site, who is affected and what to do; a date not from the vendor is marked", data.changes.every((c) => c.date.effective && c.evidence.sources.length >= 1 && c.who_is_affected && c.what_to_do && (c.date.basis === "official" || (c.date.basis === "secondary" && c.not_checked))));
  ok("cross-references resolve (a recipe named in a change or a compat record exists)", (() => {
    const ids = new Set(data.recipes.map((r) => r.id));
    return [...JSON.stringify([data.changes, data.compat]).matchAll(/recipe ([a-z0-9-]+)/g)].every((m) => ids.has(m[1]));
  })());
  ok("no statement is hedged as a guess: what is not known sits in not_checked, not in the claim", all.every((r) => !GUESS.test(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !["evidence", "set"].includes(k)))).replace(/"not_checked":"[^"]*"/g, ""))));
}

console.log("\nbeyond-errors: wording and links");
{
  const shipped = [];
  (function walk(d) {
    for (const f of readdirSync(join(root, d))) {
      const p = join(root, d, f);
      if (statSync(p).isDirectory()) {
        if (!["logs", "node_modules", "test", ".wrangler"].includes(f)) walk(relative(root, p));
      } else if (/\.(jsonl|json|md|mjs|js|jsonc|yml)$/.test(f)) shipped.push(relative(root, p));
    }
  })(beyondRoot);
  const english = shipped.filter((f) => !/\/design\//.test(f) && !/fixtures\//.test(f));
  ok(`no hype word and no promise of messages in the ${english.length} English files`, english.every((f) => !HYPE.test(read(f)) && !PROMISE.test(read(f))), english.filter((f) => HYPE.test(read(f)) || PROMISE.test(read(f))).map((f) => `${f}: ${(HYPE.exec(read(f)) ?? PROMISE.exec(read(f)))[0]}`));
  const urls = [...new Set(shipped.flatMap((f) => [...read(f).matchAll(/https:\/\/[^\s"'`)<>\\]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ""))))];
  const HOSTS = ["developers.cloudflare.com", "workers.cloudflare.com", "docs.npmjs.com", "github.blog", "docs.github.com", "github.com", "news.ycombinator.com", "json-schema.org", "registry.npmjs.org", "agent-universe.makearich.workers.dev", "remtion.github.io"];
  const badUrls = urls.filter((u) => { try { const x = new URL(u); return !HOSTS.includes(x.host) || /[?&](utm_|ref=|fbclid)/.test(x.search) || /%3C|\{\{/.test(u); } catch { return true; } });
  ok(`all ${urls.length} links are https, on a known host, with no tracking parameter`, badUrls.length === 0, badUrls);
}

console.log("\nbeyond-errors: check scripts");
{
  const cr = beyondRoot;
  const fx = (f) => join(root, cr, "checks/fixtures", f);
  const cli = (script, args, input) => spawnSync(process.execPath, [join(root, cr, "checks", script), ...args], { encoding: "utf8", input, timeout: 60_000 });
  ok("exit codes: 0 on pass, 1 on fail, 2 with no argument — for every script", cli("check-mcp-config.mjs", [fx("mcp-good.json")]).status === 0
    && cli("check-mcp-config.mjs", [fx("mcp-bad-entries.json")]).status === 1
    && cli("check-mcp-config.mjs", [fx("mcp-bad-syntax.json")]).status === 1
    && cli("check-workflow.mjs", [fx("workflow-good.yml")]).status === 0
    && cli("check-workflow.mjs", [fx("workflow-bad.yml")]).status === 1
    && ["check-mcp-config.mjs", "check-mcp-server.mjs", "check-workflow.mjs", "check-secrets.mjs"].every((s) => cli(s, []).status === 2));
  const config = cli("check-mcp-config.mjs", [fx("mcp-bad-entries.json")]);
  ok("mcp-config: the bad fixture reports its three findings and does not print the fake key", config.status === 1 && /3 problem\(s\)/.test(config.stdout) && !config.stdout.includes("sk-live_abcdefghijklmnop1234"), config.stdout);
  const quiet = cli("check-mcp-server.mjs", ["--", process.execPath, join(root, cr, "checks/fixtures/quiet-server.mjs")]);
  const noisy = cli("check-mcp-server.mjs", ["--", process.execPath, join(root, cr, "checks/fixtures/noisy-server.mjs")]);
  const crash = cli("check-mcp-server.mjs", ["--", process.execPath, join(root, cr, "checks/fixtures/crash-server.mjs")]);
  ok("mcp-server: passes a server that logs on stderr and lists its tool", quiet.status === 0 && /1 tool\(s\)/.test(quiet.stdout), quiet.stdout);
  ok("mcp-server: fails a server that logs on stdout, quoting the line", noisy.status === 1 && /not JSON-RPC/.test(noisy.stdout), noisy.stdout);
  ok("mcp-server: fails a server that exits at start and shows the reason from its stderr", crash.status === 1 && /exited/.test(crash.stdout) && /ERR_MODULE_NOT_FOUND/.test(crash.stdout), crash.stdout);
  const hang = cli("check-mcp-server.mjs", ["--timeout-ms", "500", "--", process.execPath, "-e", "setInterval(() => {}, 1000)"]);
  ok("mcp-server: a server that never answers fails at the time limit instead of hanging", hang.status === 1 && /no answer to initialize/.test(hang.stdout), hang.stdout);
  const wf = cli("check-workflow.mjs", [fx("workflow-bad.yml")]);
  ok("workflow: reports all four traps in the bad fixture with their lines", wf.status === 1 && /4 problem\(s\)/.test(wf.stdout) && ["id-token", "npm 11.5.1", "pipe", "fetch-depth"].every((w) => wf.stdout.includes(w)) && /line \d+:/.test(wf.stdout), wf.stdout);
  const secOk = cli("check-secrets.mjs", ["-"], "ok line\n\njust text\n");
  const secBad = cli("check-secrets.mjs", ["-"], "line one\nAuthorization: Bearer abcdefghijklmnopqrstuvwxyz0123\n");
  ok("secrets: exit 0 on clean text, 1 on a credential shape, and the value is not printed", secOk.status === 0 && secBad.status === 1 && /bearer or basic credential/.test(secBad.stdout) && !secBad.stdout.includes("abcdefghijklmnopqrstuvwxyz0123"), secBad.stdout);
}

console.log("\nbeyond-errors: local lookup prototype");
{
  const d1 = limits(data, "d1", TODAY);
  ok('limits: "d1" finds the D1 record with its numbers and its date', d1.length === 1 && d1[0].limits.find((l) => l.name === "rows_read").value === 5000000 && typeof d1[0].checked_on === "string" && d1[0].stale === false);
  ok("limits: unknown platforms give nothing rather than a near miss", limits(data, "durable objects", TODAY).length === 1 && limits(data, "vercel", TODAY).length === 0 && limits(data, "", TODAY).length === 0);
  const r1 = recipe(data, "Set up npm publish with OIDC trusted publishing in our release workflow", TODAY);
  ok("recipe: a publishing task gets the npm OIDC recipe, with steps and a verify line", r1?.id === "npm-oidc-publish" && r1.matched.length >= 3 && renderRecipe(r1).includes("Verify:") && renderRecipe(r1).includes(`checked ${TODAY}`), r1);
  ok("recipe: a task nothing covers gets no recipe (no forced match)", recipe(data, "write a poem about autumn", TODAY) === null && recipe(data, "", TODAY) === null && renderRecipe(null) === "");
  const ch = changes(data, { since: "2026-01-01" }, TODAY);
  ok("changes: since 2026-01-01 returns the three 2026 entries, newest first, each with what to do", JSON.stringify(ch.map((c) => c.id)) === '["d1-query-result-50mb","hn-show-hn-new-accounts","workers-subrequest-limit"]' && ch.every((c) => c.what_to_do), ch.map((c) => c.id));
  ok("every rendered answer carries its date", [renderLimits(d1), renderRecipe(r1), renderChanges(ch)].every((t) => t.includes(`checked ${TODAY}`)));
}

console.log(bad ? `\n${bad} of ${n} checks FAILED` : `\nall ${n} checks passed`);
process.exit(bad ? 1 : 0);
