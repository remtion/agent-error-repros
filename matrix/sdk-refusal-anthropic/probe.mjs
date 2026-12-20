#!/usr/bin/env node
// probe.mjs — runs one (SDK target × scenario) cell against the local mock server and prints
// exactly one JSON object as its last line of stdout (the matrix-engine cell contract).
//
// Environment:
//   MATRIX_PARAM  scenario name (one of SCENARIOS in mock_server.mjs, or a supplementary one)
//
// The SDK family is auto-detected from ./package.json dependencies, and the installed version is
// read from ./node_modules/<pkg>/package.json. That works both under the 74th matrix engine
// (which npm-installs the package into the temp cell dir) and under run_matrix.mjs (sandboxes).
//
// No credentials, no outbound network: apiKey is a local dummy and baseURL is 127.0.0.1.

import fs from 'node:fs';
import path from 'node:path';
import { startMockServer, REQUESTED_MODEL, SERVED_MODEL } from './mock_server.mjs';

const outWrite = process.stdout.write.bind(process.stdout);
// Keep stdout clean for the single result line: send stray library logging to stderr.
console.log = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');
console.info = console.log;
console.warn = console.log;

const scenario = process.env.MATRIX_PARAM || process.env.AU_SCENARIO;
if (!scenario) {
  process.stderr.write('MATRIX_PARAM (scenario) is required\n');
  process.exit(2);
}

function detectTarget() {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  let family;
  let pkgName;
  if (deps['@langchain/anthropic']) {
    family = 'langchain';
    pkgName = '@langchain/anthropic';
  } else if (deps.openai) {
    family = 'openai';
    pkgName = 'openai';
  } else if (deps['@anthropic-ai/sdk']) {
    family = 'anthropic';
    pkgName = '@anthropic-ai/sdk';
  } else {
    throw new Error('no supported SDK found in package.json dependencies');
  }
  const version = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'node_modules', pkgName, 'package.json'), 'utf8')).version;
  return { family, version, pkgName };
}

function captureError(e, result) {
  result.throws = true;
  const ctorName = e?.constructor?.name;
  const errName = e?.name;
  result.error = errName && errName !== 'Error' ? errName : ctorName && ctorName !== 'Object' ? ctorName : errName || 'Error';
  result.error_status =
    typeof e?.status === 'number'
      ? e.status
      : typeof e?.response?.status === 'number'
        ? e.response.status
        : typeof e?.cause?.status === 'number'
          ? e.cause.status
          : null;
  result.error_code = e?.lc_error_code ?? e?.error?.code ?? e?.error?.error?.type ?? e?.code ?? e?.error?.type ?? null;
}

function chunkText(content) {
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) {
    let n = 0;
    for (const b of content) {
      if (typeof b === 'string') n += b.length;
      else if (b && typeof b.text === 'string') n += b.text.length;
      else if (b && typeof b.content === 'string') n += b.content.length;
    }
    return n;
  }
  return 0;
}

function gapsOf(mock) {
  const t = mock.stats.times;
  const gaps = [];
  for (let i = 1; i < t.length; i += 1) gaps.push(t[i] - t[i - 1]);
  return gaps;
}

function waitCheck(mock) {
  const gaps = gapsOf(mock);
  if (!gaps.length) return null;
  return gaps.every((g) => g >= 900);
}

function rateLimitSignal(mock) {
  const signal = { waited_ge_900ms: waitCheck(mock) };
  if (process.env.AU_DIAG === '1') signal.gaps_ms = gapsOf(mock);
  return signal;
}

// ---------- Anthropic official SDK (@anthropic-ai/sdk) ----------

function anthropicSignal(scenarioName, msg) {
  const u = msg?.usage ?? {};
  const blocks = Array.isArray(msg?.content) ? msg.content : [];
  const textLen = blocks.reduce((n, b) => n + (b && b.type === 'text' && typeof b.text === 'string' ? b.text.length : 0), 0);
  switch (scenarioName) {
    case 'http_200_refusal':
      return {
        stop_reason: msg?.stop_reason ?? null,
        category: msg?.stop_details?.category ?? null,
        blocks: blocks.length,
        text_len: textLen,
        model: msg?.model ?? null,
        usage_in: u.input_tokens ?? null,
        usage_out: u.output_tokens ?? null,
      };
    case 'empty_response':
      return {
        blocks: blocks.length,
        text_len: textLen,
        stop_reason: msg?.stop_reason ?? null,
        model: msg?.model ?? null,
        usage_out: u.output_tokens ?? null,
      };
    case 'official_fallback': {
      const fb = blocks.find((b) => b && b.type === 'fallback') ?? null;
      const its = Array.isArray(u.iterations) ? u.iterations : null;
      return {
        model: msg?.model ?? null,
        served_model_preserved: msg?.model === SERVED_MODEL.anthropic,
        fallback_block: fb ? 1 : 0,
        iterations: its ? its.length : null,
        iteration_types: its ? its.map((x) => x?.type).join('+') : null,
        text_len: textLen,
        usage_in: u.input_tokens ?? null,
        usage_out: u.output_tokens ?? null,
      };
    }
    case 'usage_billing_fields':
      return {
        model: msg?.model ?? null,
        text_len: textLen,
        usage_in: u.input_tokens ?? null,
        usage_out: u.output_tokens ?? null,
        usage_cache_read: u.cache_read_input_tokens ?? null,
        usage_cache_write: u.cache_creation_input_tokens ?? null,
        usage_reasoning: u.output_tokens_details?.thinking_tokens ?? null,
      };
    default:
      return {};
  }
}

async function runAnthropic(scenarioName, url, result, mock) {
  const mod = await import('@anthropic-ai/sdk');
  const Anthropic = mod.default ?? mod.Anthropic;
  const client = new Anthropic({ apiKey: 'test-key-local', baseURL: url, timeout: 15000, maxRetries: 2 });
  const req = { model: REQUESTED_MODEL.anthropic, max_tokens: 64, messages: [{ role: 'user', content: 'Hello' }] };

  if (scenarioName === 'stream_interrupted') {
    let text = '';
    let events = 0;
    let terminal = false;
    try {
      const stream = await client.messages.create({ ...req, stream: true });
      for await (const ev of stream) {
        events += 1;
        if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') text += ev.delta.text ?? '';
        if (ev?.type === 'message_stop') terminal = true;
      }
    } catch (e) {
      captureError(e, result);
    }
    result.signal = { text_len: text.length, terminal_event: terminal, stream_events: events };
    result.silent_success = !result.throws;
    return;
  }

  try {
    const msg = await client.messages.create(req);
    result.silent_success = scenarioName === 'usage_billing_fields' ? null : true;
    result.signal = anthropicSignal(scenarioName, msg);
  } catch (e) {
    captureError(e, result);
    result.silent_success = false;
    result.signal = scenarioName === 'rate_limit_429' ? rateLimitSignal(mock) : {};
  }
}

// ---------- OpenAI official SDK (openai) ----------

function openaiSignal(scenarioName, resp) {
  const choice = resp?.choices?.[0] ?? null;
  const msg = choice?.message ?? null;
  const u = resp?.usage ?? null;
  const text = typeof msg?.content === 'string' ? msg.content : '';
  switch (scenarioName) {
    case 'http_200_refusal':
      return {
        finish_reason: choice?.finish_reason ?? null,
        refusal_present: typeof msg?.refusal === 'string' && msg.refusal.length > 0,
        content_null: msg?.content === null,
        model: resp?.model ?? null,
        usage_in: u?.prompt_tokens ?? null,
        usage_out: u?.completion_tokens ?? null,
      };
    case 'empty_response':
      return {
        choices: Array.isArray(resp?.choices) ? resp.choices.length : null,
        text_len: 0,
        model: resp?.model ?? null,
        usage_out: u?.completion_tokens ?? null,
      };
    case 'official_fallback':
      return {
        model: resp?.model ?? null,
        served_model_preserved: resp?.model === SERVED_MODEL.openai,
        text_len: text.length,
        usage_in: u?.prompt_tokens ?? null,
        usage_out: u?.completion_tokens ?? null,
        usage_total: u?.total_tokens ?? null,
      };
    case 'usage_billing_fields':
      return {
        model: resp?.model ?? null,
        text_len: text.length,
        usage_in: u?.prompt_tokens ?? null,
        usage_out: u?.completion_tokens ?? null,
        usage_total: u?.total_tokens ?? null,
        usage_cache_read: u?.prompt_tokens_details?.cached_tokens ?? null,
        usage_cache_write: u?.prompt_tokens_details?.cache_write_tokens ?? null,
        usage_reasoning: u?.completion_tokens_details?.reasoning_tokens ?? null,
      };
    default:
      return {};
  }
}

async function runOpenai(scenarioName, url, result, mock) {
  const mod = await import('openai');
  const OpenAI = mod.default ?? mod.OpenAI;
  const client = new OpenAI({ apiKey: 'test-key-local', baseURL: `${url}/v1`, timeout: 15000, maxRetries: 2 });
  const req = { model: REQUESTED_MODEL.openai, messages: [{ role: 'user', content: 'Hello' }] };

  if (scenarioName === 'stream_interrupted') {
    let text = '';
    let events = 0;
    let terminal = false;
    try {
      const stream = await client.chat.completions.create({ ...req, stream: true });
      for await (const chunk of stream) {
        events += 1;
        const choice = chunk?.choices?.[0];
        if (choice?.delta?.content) text += choice.delta.content;
        if (choice?.finish_reason) terminal = true;
      }
    } catch (e) {
      captureError(e, result);
    }
    result.signal = { text_len: text.length, terminal_event: terminal, stream_events: events };
    result.silent_success = !result.throws;
    return;
  }

  try {
    const resp = await client.chat.completions.create(req);
    result.silent_success = scenarioName === 'usage_billing_fields' ? null : true;
    result.signal = openaiSignal(scenarioName, resp);
  } catch (e) {
    captureError(e, result);
    result.silent_success = false;
    result.signal = scenarioName === 'rate_limit_429' ? rateLimitSignal(mock) : {};
  }
}

// ---------- LangChain (@langchain/anthropic) ----------

function langchainSignal(scenarioName, res) {
  const rm = res?.response_metadata ?? {};
  const ak = res?.additional_kwargs ?? {};
  const um = res?.usage_metadata ?? null;
  const content = res?.content;
  const textLen = chunkText(content);
  const blocks = Array.isArray(content) ? content : null;
  const usage = rm.usage ?? null;
  const modelId = rm.model ?? rm.model_name ?? ak.model ?? null;
  switch (scenarioName) {
    case 'http_200_refusal':
      return {
        stop_reason: rm.stop_reason ?? ak.stop_reason ?? null,
        finish_reason: rm.finish_reason ?? rm.normalized_finish_reason ?? null,
        category: rm.stop_details?.category ?? ak.stop_details?.category ?? null,
        blocks: blocks ? blocks.length : typeof content === 'string' ? 1 : null,
        text_len: textLen,
        model: modelId,
        usage_out: um?.output_tokens ?? usage?.output_tokens ?? null,
      };
    case 'empty_response':
      return {
        blocks: blocks ? blocks.length : typeof content === 'string' ? content.length : null,
        text_len: textLen,
        stop_reason: rm.stop_reason ?? null,
        model: modelId,
        usage_out: um?.output_tokens ?? usage?.output_tokens ?? null,
      };
    case 'official_fallback': {
      const its = Array.isArray(usage?.iterations) ? usage.iterations : Array.isArray(rm.iterations) ? rm.iterations : null;
      return {
        model: modelId,
        served_model_preserved: modelId === SERVED_MODEL.anthropic,
        fallback_block: blocks && blocks.some((b) => b?.type === 'fallback') ? 1 : 0,
        iterations: its ? its.length : null,
        iteration_types: its ? its.map((x) => x?.type).join('+') : null,
        text_len: textLen,
        usage_in: um?.input_tokens ?? usage?.input_tokens ?? null,
        usage_out: um?.output_tokens ?? usage?.output_tokens ?? null,
      };
    }
    case 'usage_billing_fields':
      return {
        model: modelId,
        text_len: textLen,
        usage_in: um?.input_tokens ?? usage?.input_tokens ?? null,
        usage_out: um?.output_tokens ?? usage?.output_tokens ?? null,
        usage_total: um?.total_tokens ?? null,
        usage_cache_read: um?.input_token_details?.cache_read ?? usage?.cache_read_input_tokens ?? null,
        usage_cache_write: um?.input_token_details?.cache_creation ?? usage?.cache_creation_input_tokens ?? null,
        usage_reasoning: um?.output_token_details?.reasoning ?? null,
      };
    default:
      return {};
  }
}

async function runLangchain(scenarioName, url, result, mock) {
  const mod = await import('@langchain/anthropic');
  const ChatAnthropic = mod.ChatAnthropic ?? mod.default?.ChatAnthropic;
  const model = new ChatAnthropic({
    apiKey: 'test-key-local',
    model: REQUESTED_MODEL.anthropic,
    anthropicApiUrl: url,
    maxTokens: 64,
    maxRetries: 2,
    clientOptions: { timeout: 15000 },
  });
  const input = [{ role: 'user', content: 'Hello' }];

  if (scenarioName === 'stream_interrupted') {
    let textLen = 0;
    let events = 0;
    let terminal = false;
    try {
      const stream = await model.stream(input);
      for await (const chunk of stream) {
        events += 1;
        textLen += chunkText(chunk?.content);
        const fr = chunk?.response_metadata?.finish_reason ?? chunk?.response_metadata?.stop_reason ?? chunk?.additional_kwargs?.stop_reason ?? null;
        if (fr) terminal = true;
      }
    } catch (e) {
      captureError(e, result);
    }
    result.signal = { text_len: textLen, terminal_event: terminal, stream_events: events };
    result.silent_success = !result.throws;
    return;
  }

  try {
    const res = await model.invoke(input);
    result.silent_success = scenarioName === 'usage_billing_fields' ? null : true;
    result.signal = langchainSignal(scenarioName, res);
  } catch (e) {
    captureError(e, result);
    result.silent_success = false;
    result.signal = scenarioName === 'rate_limit_429' ? rateLimitSignal(mock) : {};
  }
}

// ---------- main ----------

async function main() {
  const target = detectTarget();
  const result = {
    target: `${target.family}@${target.version}`,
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

  const mock = await startMockServer(scenario);
  try {
    if (target.family === 'anthropic') await runAnthropic(scenario, mock.url, result, mock);
    else if (target.family === 'openai') await runOpenai(scenario, mock.url, result, mock);
    else await runLangchain(scenario, mock.url, result, mock);
    result.requests = mock.stats.requests;
    result.http = mock.stats.statuses.length ? [...new Set(mock.stats.statuses)].join('/') : null;
  } finally {
    await mock.close();
  }

  await new Promise((resolve) => outWrite(JSON.stringify(result) + '\n', resolve));
  process.exit(0);
}

main().catch(async (e) => {
  const fail = {
    target: 'unknown',
    scenario,
    throws: true,
    error: e?.name || 'Error',
    error_status: null,
    error_code: null,
    silent_success: false,
    http: null,
    requests: 0,
    signal: { probe_error: String(e?.message ?? e).slice(0, 120) },
  };
  await new Promise((resolve) => outWrite(JSON.stringify(fail) + '\n', resolve));
  process.exit(1);
});
