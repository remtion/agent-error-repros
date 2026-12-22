import { DurableObject } from "cloudflare:workers";
const EVERY_MS = 1000; // demo interval; use minutes in production
export class Runner extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ticks (n INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL)");
  }
  async start() { if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + EVERY_MS); return this.status(); }
  async stop() { await this.ctx.storage.deleteAlarm(); return this.status(); }
  async status() { const row = this.ctx.storage.sql.exec("SELECT COUNT(*) AS ticks, MAX(at_ms) AS last_ms FROM ticks").one(); return { ...row, next_alarm_ms: await this.ctx.storage.getAlarm() }; }
  async alarm() {
    this.ctx.storage.sql.exec("INSERT INTO ticks (at_ms) VALUES (?)", Date.now());            // the work
    this.ctx.storage.sql.exec("DELETE FROM ticks WHERE n <= (SELECT MAX(n) FROM ticks) - 1000"); // keep the table small
    await this.ctx.storage.setAlarm(Date.now() + EVERY_MS);                                    // re-arm: this is the loop
  }
}
export default {
  async fetch(request, env) {
    const stub = env.RUNNER.get(env.RUNNER.idFromName("main")), path = new URL(request.url).pathname;
    if (path === "/start") return Response.json(await stub.start());
    if (path === "/stop") return Response.json(await stub.stop());
    return Response.json(await stub.status());
  },
};
