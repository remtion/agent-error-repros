#!/usr/bin/env node
// probe.mjs — one cell (Google GenAI SDK target × scenario) against the local 127.0.0.1 mock server,
// and prints exactly one JSON object as the last line of stdout (the matrix-engine cell contract).
//
// Environment:
//   MATRIX_PARAM  scenario name (one of SCENARIOS in mock_server.mjs)
//
// Target package: @google/genai installed into ./node_modules by the matrix engine; the installed
// version is read from ./node_modules/@google/genai/package.json.
//
// No credentials, no outbound network: apiKey is a local dummy and baseUrl is 127.0.0.1.

import fs from 'node:fs';
import path from 'node:path';
import { startMockServer, REQUESTED_MODEL, SERVED_MODEL, RETRY_AFTER_SECONDS } from './mock_server.mjs';

const outWrite = process.stdout.write.bind(process.stdout);
// Keep stdout clean for the single result line: send stray library logging to stderr.
console.log = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');
console.info = console.log;
console.warn = console.log;

const scenario = process.env.MATRIX_PARAM;
if (!scenario) {
  process.stderr.write('MATRIX_PARAM (scenario) is required\n');
  process.exit(2);
}

const { GoogleGenAI } = await import('@google/genai');

const readVersion = (pkg) =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'node_modules', pkg, 'package.json'), 'utf8')).version;
const sdkVersion = readVersion('@google/genai');
const sdkMajor = Number(sdkVersion.split('.')[0]);
// @google/genai 0.8.0 has no retryOptions in HttpOptions at all; 3.x has retryOptions.attempts.
const supportsRetryOptions = sdkMajor >= 1;

function errInfo(e) {
  if (!e) return { error: null, error_status: null, error_code: null, error_cause: null };
  return {
    error: e.name ?? e.constructor?.name ?? 'Error',
    error_status: e.status ?? e.statusCode ?? null,
    error_code: e.code ?? null,
    error_cause: e.cause?.code ?? e.cause?.name ?? null,
  };
}

function textOutcome(r) {
  try {
    const t = r.text;
    if (t === undefined) return { text_outcome: 'undefined', text: '' };
    if (t === null) return { text_outcome: 'null', text: '' };
    return { text_outcome: 'string', text: String(t) };
  } catch (e) {
    return { text_outcome: `threw:${e.name}`, text: '' };
  }
}

// Deterministic fingerprint of who sent each HTTP request, derived from the mock server's ledger.
// retry_count_header_seq: x-stainless-retry-count per request ("-" when absent), null when no request sent it.
// retry_groups: consecutive requests that share one SDK retry loop (a group starts at retry-count 0 and
//   counts up 0,1,2...; a fresh call resets to 0 and starts a new group), e.g. "3+1+1".
function retryLedger(stats) {
  const times = stats.times ?? [];
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const seq = (stats.headers ?? []).map((h) =>
    h && h['x-stainless-retry-count'] !== undefined ? String(h['x-stainless-retry-count']) : null,
  );
  const present = seq.some((s) => s !== null);
  let retry_count_header_seq = null;
  let retry_groups = null;
  if (present) {
    retry_count_header_seq = seq.map((s) => (s === null ? '-' : s)).join(',');
    const groups = [];
    let prev = null;
    for (const s of seq) {
      if (s === null) continue;
      const n = Number(s);
      if (n === 0 || prev === null || n !== prev + 1) groups.push(1);
      else groups[groups.length - 1] += 1;
      prev = n;
    }
    retry_groups = groups.join('+');
  }
  return {
    gaps_ge_900ms: gaps.map((g) => g >= 900),
    waited_ge_900ms: gaps.length ? gaps.every((g) => g >= 900) : null,
    retry_count_header_seq,
    retry_groups,
  };
}

const srv = await startMockServer(scenario);
const httpOptions = { baseUrl: srv.url };
if (supportsRetryOptions) httpOptions.retryOptions = { attempts: 3 }; // 1 initial + 2 retries = same budget as maxRetries: 2
const ai = new GoogleGenAI({ apiKey: 'dummy-key', httpOptions });

const REQUESTED_MODEL_ID = REQUESTED_MODEL.gemini;
const target = `@google/genai@${sdkVersion}`;
const result = {
  target,
  scenario,
  throws: false,
  error: null,
  error_status: null,
  error_code: null,
  silent_success: null,
  http: null,
  requests: 0,
  signal: {},
};

let thrown = null;
let signal = {};

try {
  if (scenario === 'stream_interrupted') {
    let partial = '';
    let chunks = 0;
    let terminal = false;
    try {
      const stream = await ai.models.generateContentStream({ model: REQUESTED_MODEL_ID, contents: 'hi' });
      for await (const ch of stream) {
        chunks += 1;
        try {
          const t = ch.text;
          if (t) partial += t;
        } catch {
          /* text getter can throw on empty/blocked chunks */
        }
        if (ch.candidates?.[0]?.finishReason) terminal = true;
      }
    } catch (e) {
      thrown = e;
    }
    signal = { partial_len: partial.length, chunks, terminal_event: terminal };
    if (thrown) signal.cause = errInfo(thrown).error_cause ?? null;
  } else {
    const r = await ai.models.generateContent({ model: REQUESTED_MODEL_ID, contents: 'hi' });
    const candidates = r.candidates ?? [];
    const c0 = candidates[0] ?? null;
    const to = textOutcome(r);
    const um = r.usageMetadata ?? {};
    if (scenario === 'http_200_refusal') {
      const blocked = (c0?.safetyRatings ?? []).filter((s) => s.blocked === true).map((s) => s.category);
      signal = {
        finish_reason: c0?.finishReason ?? null,
        candidates: candidates.length,
        safety_blocked: blocked.length > 0,
        blocked_categories: blocked.join(','),
        parts: c0?.content?.parts?.length ?? 0,
        text_outcome: to.text_outcome,
        usage_in: um.promptTokenCount ?? null,
      };
    } else if (scenario === 'empty_response') {
      signal = {
        finish_reason: c0?.finishReason ?? null,
        candidates: candidates.length,
        text_len: to.text.length,
        text_outcome: to.text_outcome,
        usage_in: um.promptTokenCount ?? null,
        usage_total: um.totalTokenCount ?? null,
      };
    } else if (scenario === 'official_fallback') {
      signal = {
        finish_reason: c0?.finishReason ?? null,
        candidates: candidates.length,
        model: r.modelVersion ?? null,
        served_model_preserved: r.modelVersion === SERVED_MODEL.gemini,
        response_id: r.responseId ?? null,
        text_len: to.text.length,
      };
    } else if (scenario === 'usage_billing_fields') {
      signal = {
        finish_reason: c0?.finishReason ?? null,
        candidates: candidates.length,
        model: r.modelVersion ?? null,
        usage_in: um.promptTokenCount ?? null,
        usage_out: um.candidatesTokenCount ?? null,
        usage_total: um.totalTokenCount ?? null,
        usage_cache_read: um.cachedContentTokenCount ?? null,
        usage_cache_write: null, // Gemini usageMetadata has no cache-write token counter
        usage_reasoning: um.thoughtsTokenCount ?? null,
      };
    }
  }
} catch (e) {
  thrown = e;
}

if (scenario === 'rate_limit_429') {
  const msgMatch =
    thrown && thrown.status == null && typeof thrown.message === 'string' ? thrown.message.match(/got status: (\d+)/) : null;
  signal = {
    retry_after_seconds: RETRY_AFTER_SECONDS,
    retry_supported: supportsRetryOptions,
    status_in_message: msgMatch ? Number(msgMatch[1]) : null,
    ...retryLedger(srv.stats),
  };
}

const ei = errInfo(thrown);
result.throws = Boolean(thrown);
result.error = thrown ? ei.error : null;
result.error_status = thrown ? ei.error_status : null;
result.error_code = thrown ? (thrown.code ?? null) : null;
result.silent_success = scenario === 'usage_billing_fields' ? null : !result.throws;
result.http = srv.stats.statuses.length ? [...new Set(srv.stats.statuses)].join('/') : null;
result.requests = srv.stats.requests;
result.signal = signal;

await srv.close();
await new Promise((resolve) => outWrite(JSON.stringify(result) + '\n', resolve));
process.exit(0);
