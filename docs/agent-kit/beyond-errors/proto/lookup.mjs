// lookup.mjs — prototype of the three lookups over the static data files. No network, no server: the files travel
// with the package (or are fetched once from a static host). Every answer carries its evidence level and the day
// it was checked; an answer older than STALE_DAYS says so instead of presenting itself as current.
import { readFileSync } from "node:fs"; import { join } from "node:path";
export const STALE_DAYS = 90;
const jsonl = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
export const load = (dir) => ({ compat: jsonl(join(dir, "compat.jsonl")), recipes: jsonl(join(dir, "recipes.jsonl")), checks: jsonl(join(dir, "checks.jsonl")), changes: jsonl(join(dir, "changes.jsonl")) });
const days = (from, to) => Math.floor((Date.parse(to) - Date.parse(from)) / 86_400_000);
const stamp = (r, today) => { const age = days(r.evidence.checked_on, today); return { evidence: r.evidence.level, checked_on: r.evidence.checked_on, age_days: age, stale: age > STALE_DAYS }; };
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9.@/+-]+/g, " ").trim();

/** Limits for a platform, by id or by words of its name ("d1", "durable objects"). Nothing matched → []. */
export function limits(data, query, today) {
  const q = norm(query); if (!q) return [];
  return data.compat.filter((r) => r.id === q || q.split(" ").every((w) => norm(`${r.id} ${r.platform} ${r.plan}`).split(/[\s-]+/).includes(w)))
    .map((r) => ({ id: r.id, platform: r.platform, plan: r.plan, free: r.free, limits: r.limits, constraints: r.constraints, not_checked: r.not_checked, ...stamp(r, today) }));
}
/** The one recipe with the most "when" phrases found in the task; null when none of its phrases appears. */
export function recipe(data, task, today) {
  const t = ` ${norm(task)} `; if (t.trim().length < 3) return null;
  const scored = data.recipes.map((r) => ({ r, matched: r.when.filter((w) => t.includes(` ${norm(w)} `)) })).filter((x) => x.matched.length > 0)
    .sort((a, b) => b.matched.length - a.matched.length || b.matched.join("").length - a.matched.join("").length);
  if (!scored.length) return null;
  const { r, matched } = scored[0];
  return { id: r.id, title: r.title, needs: r.needs, steps: r.steps, verify: r.verify, check: r.check ?? null, matched, not_checked: r.not_checked, ...stamp(r, today) };
}
/** Changes that took effect on or after `since` (YYYY-MM-DD), newest first, optionally for some areas only. */
export function changes(data, { since, areas = null }, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(since))) return [];
  const onOrAfter = (eff) => (eff.length === 7 ? eff >= since.slice(0, 7) : eff >= since);   // a month-precision date counts for its whole month
  return data.changes.filter((c) => onOrAfter(c.date.effective) && c.date.effective.slice(0, 10) <= today && (!areas || areas.includes(c.area)))
    .sort((a, b) => b.date.effective.localeCompare(a.date.effective))
    .map((c) => ({ id: c.id, title: c.title, area: c.area, effective: c.date.effective, date_basis: c.date.basis, after: c.after, what_to_do: c.what_to_do, ...(c.not_checked ? { not_checked: c.not_checked } : {}), ...stamp(c, today) }));
}
// ── what a tool would print: short, with the date in every answer ──
const tail = (s) => `(${s.evidence.replace("_", " ")}, checked ${s.checked_on}${s.stale ? `, ${s.age_days} days ago — check the source again before relying on it` : ""})`;
export const renderLimits = (rows) => rows.map((r) => `${r.platform} — ${r.plan}: ${r.limits.map((l) => `${l.name} ${l.value} ${l.unit}`).join("; ")}. ${tail(r)}`).join("\n");
export const renderRecipe = (r) => (r ? [`${r.title} ${tail(r)}`, ...r.steps.map((s, i) => `${i + 1}. ${s}`), `Verify: ${r.verify}`].join("\n") : "");
export const renderChanges = (rows) => rows.map((c) => `${c.effective} ${c.title}: ${c.what_to_do} ${tail(c)}`).join("\n");
