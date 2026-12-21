#!/usr/bin/env node
// probe.mjs — one cell (Vercel AI SDK target × scenario) against the local 127.0.0.1 mock server,
// and prints exactly one JSON object as the last line of stdout (the matrix-engine cell contract).
//
// Environment:
//   MATRIX_PARAM  scenario name (one of SCENARIOS in mock_server.mjs)
//
// Target packages are the ones the matrix engine installed into ./node_modules: ai + @ai-sdk/anthropic.
// The installed versions are read from ./node_modules/<pkg>/package.json, so the same probe serves
// both the ai 5 and the ai 7 case folders.
//
// No credentials, no outbound network: apiKey is a local dummy and baseURL is 127.0.0.1.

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

globalThis.AI_SDK_LOG_WARNINGS = false;

const { generateText, streamText } = await import('ai');
const { createAnthropic } = await import('@ai-sdk/anthropic');

const readVersion = (pkg) =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'node_modules', pkg, 'package.json'), 'utf8')).version;
const aiVersion = readVersion('ai');
const providerVersion = readVersion('@ai-sdk/anthropic');
const aiMajor = Number(aiVersion.split('.')[0]);
const isV7 = aiMajor >= 7;

function errInfo(e) {
  if (!e) return { error: null, error_status: null, error_code: null, error_cause: null };
  const last = e.lastError;
  const cause = e.cause;
  return {
    error: e.name ?? e.constructor?.name ?? 'Error',
    error_status: e.statusCode ?? last?.statusCode ?? null,
    error_code: e.code ?? last?.code ?? cause?.code ?? cause?.name ?? null,
    error_cause: cause?.code ?? cause?.name ?? null,
  };
}

function usageFields(u, providerMeta) {
  const rawUsage = providerMeta?.anthropic?.usage;
  const base = {
    usage_in: null,
    usage_out: null,
    usage_total: null,
    usage_cache_read: null,
    usage_cache_write: null,
    usage_reasoning: null,
    raw_cache_write: rawUsage?.cache_creation_input_tokens ?? null,
    raw_thinking: rawUsage?.output_tokens_details?.thinking_tokens ?? null,
  };
  if (!u) return base;
  if (isV7) {
    return {
      ...base,
      usage_in: u.inputTokens ?? null,
      usage_out: u.outputTokens ?? null,
      usage_total: u.totalTokens ?? null,
      usage_cache_read: u.inputTokenDetails?.cacheReadTokens ?? null,
      usage_cache_write: u.inputTokenDetails?.cacheWriteTokens ?? null,
      usage_reasoning: u.outputTokenDetails?.reasoningTokens ?? null,
    };
  }
  return {
    ...base,
    usage_in: u.inputTokens ?? null,
    usage_out: u.outputTokens ?? null,
    usage_total: u.totalTokens ?? null,
    usage_cache_read: u.cachedInputTokens ?? null,
    usage_reasoning: u.reasoningTokens ?? null,
  };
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
const anthropic = createAnthropic({ apiKey: 'dummy-key', baseURL: srv.url });
const model = anthropic(REQUESTED_MODEL.anthropic);

const target = `ai@${aiVersion} + @ai-sdk/anthropic@${providerVersion}`;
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
let silentSuccess = null;

try {
  if (scenario === 'stream_interrupted') {
    let partial = '';
    let chunks = 0;
    let terminal = false;
    let streamError = null;
    try {
      const streamed = streamText({ model, prompt: 'hi', maxRetries: 2 });
      for await (const part of streamed.fullStream) {
        chunks += 1;
        if (part.type === 'text-delta') partial += part.text ?? part.textDelta ?? part.delta ?? '';
        if (part.type === 'finish') terminal = true;
        if (part.type === 'error') streamError = part.error;
      }
    } catch (e) {
      thrown = e;
    }
    if (!thrown && streamError) thrown = streamError;
    signal = { partial_len: partial.length, chunks, terminal_event: terminal };
    if (thrown) signal.cause = errInfo(thrown).error_cause ?? errInfo(thrown).error_code ?? null;
    silentSuccess = !thrown;
  } else {
    const r = await generateText({ model, prompt: 'hi', maxRetries: 2 });
    const providerMeta = r.providerMetadata;
    const usage = usageFields(r.usage, providerMeta);
    if (scenario === 'http_200_refusal') {
      signal = {
        finish_reason: r.finishReason ?? null,
        raw_stop_reason: providerMeta?.anthropic?.stopDetails?.type ?? null,
        category: providerMeta?.anthropic?.stopDetails?.category ?? null,
        refusal_signal: r.finishReason === 'content-filter' || providerMeta?.anthropic?.stopDetails?.type === 'refusal',
        text_len: (r.text ?? '').length,
        usage_in: usage.usage_in,
        usage_out: usage.usage_out,
      };
    } else if (scenario === 'empty_response') {
      signal = {
        finish_reason: r.finishReason ?? null,
        text_len: (r.text ?? '').length,
        usage_in: usage.usage_in,
        usage_out: usage.usage_out,
        usage_total: usage.usage_total,
      };
    } else if (scenario === 'official_fallback') {
      const iterations = providerMeta?.anthropic?.iterations ?? null;
      signal = {
        model: r.response?.modelId ?? null,
        served_model_preserved: r.response?.modelId === SERVED_MODEL.anthropic,
        iterations: Array.isArray(iterations) ? iterations.length : null,
        iteration_types: Array.isArray(iterations) ? iterations.map((i) => i.type).join('+') : null,
        text_len: (r.text ?? '').length,
      };
    } else if (scenario === 'usage_billing_fields') {
      signal = {
        model: r.response?.modelId ?? null,
        ...usage,
      };
    }
    silentSuccess = scenario === 'usage_billing_fields' ? null : true;
  }
} catch (e) {
  thrown = e;
  silentSuccess = false;
}

if (scenario === 'rate_limit_429') {
  signal = { retry_after_seconds: RETRY_AFTER_SECONDS, ...retryLedger(srv.stats) };
}

const ei = errInfo(thrown);
result.throws = Boolean(thrown);
result.error = thrown ? ei.error : null;
result.error_status = thrown ? ei.error_status : null;
result.error_code = thrown ? (thrown.code ?? thrown.lastError?.code ?? null) : null;
result.silent_success = silentSuccess;
result.http = srv.stats.statuses.length ? [...new Set(srv.stats.statuses)].join('/') : null;
result.requests = srv.stats.requests;
result.signal = signal;

await srv.close();
await new Promise((resolve) => outWrite(JSON.stringify(result) + '\n', resolve));
process.exit(0);
