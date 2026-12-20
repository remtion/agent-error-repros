// mock_server.mjs — local 127.0.0.1 mock of documented provider response shapes.
//
// Purpose: measure what popular AI SDKs do with documented edge-case responses (refusal,
// empty result, interrupted stream, server-side fallback, billing usage fields, 429).
// It makes NO outbound calls, holds NO credentials, and only reproduces response shapes that
// appear in official public API documentation / SDK type definitions.
//
// Wire formats:
//   Anthropic Messages API  -> any path containing "/messages"
//   OpenAI Chat Completions -> any path containing "/chat/completions" (or "/completions")
//
// `empty_body` is a supplementary probe (HTTP 200, 0-byte body), not one of the 6 matrix scenarios.

import http from 'node:http';

export const SCENARIOS = [
  'http_200_refusal',
  'empty_response',
  'stream_interrupted',
  'official_fallback',
  'usage_billing_fields',
  'rate_limit_429',
];

export const SUPPLEMENTARY = ['empty_body'];

export const REQUESTED_MODEL = { anthropic: 'claude-mythos-5', openai: 'gpt-7.2' };
export const SERVED_MODEL = { anthropic: 'claude-fable-5', openai: 'gpt-7.2-2026-11-01' };

export const RETRY_AFTER_SECONDS = 1;
const CREATED = 1798000000; // fixed timestamp: output must be identical across repeated runs

function anthropicUsage(overrides = {}) {
  return {
    input_tokens: 412,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation: null,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: 'standard',
    inference_geo: 'us',
    speed: 'standard',
    ...overrides,
  };
}

function anthropicMessage({ id, content, stop_reason, stop_details = null, model = REQUESTED_MODEL.anthropic, usage }) {
  return {
    id,
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason,
    stop_sequence: null,
    stop_details,
    usage,
    container: null,
    diagnostics: null,
  };
}

function anthropicFallbackBody() {
  return anthropicMessage({
    id: 'msg_mock_fallback',
    model: SERVED_MODEL.anthropic, // final model that served the response (differs from requested)
    content: [
      {
        type: 'fallback',
        from: { model: REQUESTED_MODEL.anthropic },
        to: { model: SERVED_MODEL.anthropic },
        trigger: { type: 'refusal', category: 'frontier_llm' },
      },
      { type: 'text', text: 'Fallback answer.' },
    ],
    stop_reason: 'end_turn',
    usage: {
      ...anthropicUsage({ input_tokens: 610, output_tokens: 32 }),
      iterations: [
        {
          type: 'message',
          model: REQUESTED_MODEL.anthropic,
          input_tokens: 412,
          output_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation: null,
        },
        {
          type: 'fallback_message',
          model: SERVED_MODEL.anthropic,
          input_tokens: 198,
          output_tokens: 32,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation: null,
        },
      ],
    },
  });
}

function openaiUsage(overrides = {}) {
  return { prompt_tokens: 412, completion_tokens: 0, total_tokens: 412, ...overrides };
}

function openaiCompletion({ id, model = REQUESTED_MODEL.openai, choices, usage, system_fingerprint }) {
  const body = { id, object: 'chat.completion', created: CREATED, model, choices, usage };
  if (system_fingerprint) body.system_fingerprint = system_fingerprint;
  return body;
}

/** JSON body for the five non-streaming, non-429 scenarios. */
export function responseBody(wire, scenario) {
  if (wire === 'anthropic') {
    switch (scenario) {
      case 'http_200_refusal':
        return anthropicMessage({
          id: 'msg_mock_refusal',
          content: [],
          stop_reason: 'refusal',
          stop_details: {
            type: 'refusal',
            category: 'frontier_llm',
            explanation: 'This request could assist the development of competing AI models.',
          },
          usage: anthropicUsage({ input_tokens: 412, output_tokens: 0 }),
        });
      case 'empty_response':
        return anthropicMessage({
          id: 'msg_mock_empty',
          content: [],
          stop_reason: 'end_turn',
          usage: anthropicUsage({ input_tokens: 128, output_tokens: 0 }),
        });
      case 'official_fallback':
        return anthropicFallbackBody();
      case 'usage_billing_fields':
        return anthropicMessage({
          id: 'msg_mock_usage',
          content: [{ type: 'text', text: 'Billing fields test.' }],
          stop_reason: 'end_turn',
          usage: anthropicUsage({
            input_tokens: 100,
            output_tokens: 50,
            cache_creation_input_tokens: 200,
            cache_read_input_tokens: 800,
            cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 0 },
            output_tokens_details: { thinking_tokens: 10 },
          }),
        });
      default:
        throw new Error(`no anthropic body for ${scenario}`);
    }
  }
  if (wire === 'openai') {
    switch (scenario) {
      case 'http_200_refusal':
        // Documented structured refusal: message.refusal carries the refusal text, content is null.
        return openaiCompletion({
          id: 'chatcmpl_mock_refusal',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: null, refusal: "I'm sorry, I can't help with that request." },
              logprobs: null,
              finish_reason: 'stop',
            },
          ],
          usage: openaiUsage(),
        });
      case 'empty_response':
        // Documented empty choices list.
        return openaiCompletion({
          id: 'chatcmpl_mock_empty',
          choices: [],
          usage: openaiUsage({ prompt_tokens: 128, total_tokens: 128 }),
        });
      case 'official_fallback':
        // OpenAI's documented analogue: response.model is the resolved dated snapshot, not the alias sent.
        return openaiCompletion({
          id: 'chatcmpl_mock_fallback',
          model: SERVED_MODEL.openai,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Fallback answer.' },
              logprobs: null,
              finish_reason: 'stop',
            },
          ],
          usage: openaiUsage({ prompt_tokens: 610, completion_tokens: 32, total_tokens: 642 }),
          system_fingerprint: 'fp_mock_fallback',
        });
      case 'usage_billing_fields':
        return openaiCompletion({
          id: 'chatcmpl_mock_usage',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Billing fields test.' },
              logprobs: null,
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 1100,
            completion_tokens: 50,
            total_tokens: 1150,
            prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 200, audio_tokens: 0, image_tokens: 0 },
            completion_tokens_details: {
              reasoning_tokens: 10,
              audio_tokens: 0,
              accepted_prediction_tokens: 0,
              rejected_prediction_tokens: 0,
              text_tokens: 40,
            },
          },
        });
      default:
        throw new Error(`no openai body for ${scenario}`);
    }
  }
  throw new Error(`unknown wire format for path`);
}

function awaitFrames(res, frames, gapMs) {
  let i = 0;
  const step = () => {
    if (i < frames.length) {
      res.write(frames[i]);
      i += 1;
      setTimeout(step, gapMs);
      return;
    }
    setTimeout(() => {
      try {
        res.socket?.destroy();
      } catch {
        /* ignore */
      }
    }, gapMs);
  };
  step();
}

function errorBody(wire, status) {
  if (status === 429) {
    return wire === 'anthropic'
      ? { type: 'error', error: { type: 'rate_limit_error', message: 'Number of requests has exceeded your rate limit.' }, request_id: 'req_mock_429' }
      : { error: { message: 'Rate limit reached for requests', type: 'requests', param: null, code: 'rate_limit_exceeded' } };
  }
  return wire === 'anthropic'
    ? { type: 'error', error: { type: 'api_error', message: 'Mock error' }, request_id: 'req_mock_error' }
    : { error: { message: 'Mock error', type: 'server_error', param: null, code: null } };
}

/** SSE frames written before an abrupt socket close (no terminal event: no message_stop / no [DONE]). */
function interruptedStreamFrames(wire) {
  if (wire === 'anthropic') {
    const start = anthropicMessage({
      id: 'msg_mock_stream',
      content: [],
      stop_reason: null,
      usage: anthropicUsage({ input_tokens: 412, output_tokens: 0 }),
    });
    return [
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: start })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello, ' } })}\n\n`,
      // A documented Anthropic keep-alive event; also lets SSE parsers that hold the last frame emit the delta.
      `event: ping\ndata: ${JSON.stringify({ type: 'ping' })}\n\n`,
    ];
  }
  const chunk = (delta) =>
    `data: ${JSON.stringify({
      id: 'chatcmpl_mock_stream',
      object: 'chat.completion.chunk',
      created: CREATED,
      model: REQUESTED_MODEL.openai,
      choices: [{ index: 0, delta, finish_reason: null, logprobs: null }],
      usage: null,
    })}\n\n`;
  return [chunk({ role: 'assistant', content: '' }), chunk({ content: 'Hello, ' })];
}

function writeJson(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(json),
    'request-id': 'req_mock',
    ...headers,
  });
  res.end(json);
}

/**
 * Start the mock server on an ephemeral 127.0.0.1 port.
 * Returns { url, port, stats, close }. `stats` records request count, arrival times, paths, statuses.
 */
export async function startMockServer(scenario, { sseDelayMs = 40 } = {}) {
  const stats = { requests: 0, times: [], statuses: [], paths: [], bodies: [], wire: [] };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      stats.requests += 1;
      stats.times.push(Date.now());
      stats.paths.push(req.url);
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      stats.bodies.push(body);

      const wire = /\/messages(\?|$|\/)/.test(req.url) ? 'anthropic' : /\/chat\/completions|\/completions/.test(req.url) ? 'openai' : 'unknown';
      stats.wire.push(wire);

      if (scenario === 'rate_limit_429') {
        stats.statuses.push(429);
        writeJson(res, 429, errorBody(wire, 429), { 'retry-after': String(RETRY_AFTER_SECONDS), 'retry-after-ms': String(RETRY_AFTER_SECONDS * 1000) });
        return;
      }
      if (scenario === 'empty_body') {
        stats.statuses.push(200);
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': '0', 'request-id': 'req_mock_empty_body' });
        res.end();
        return;
      }
      if (scenario === 'stream_interrupted') {
        stats.statuses.push(200);
        if (wire === 'unknown') {
          writeJson(res, 400, errorBody(wire, 400));
          return;
        }
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          'request-id': 'req_mock_stream',
        });
        res.flushHeaders?.();
        // Drip the frames out so the client consumes the partial text, then close the TCP
        // connection mid-stream without the terminal chunk/event (no message_stop / [DONE]).
        const frames = interruptedStreamFrames(wire);
        awaitFrames(res, frames, sseDelayMs);
        return;
      }

      if (wire === 'unknown') {
        stats.statuses.push(404);
        writeJson(res, 404, { error: 'unknown path' });
        return;
      }
      stats.statuses.push(200);
      writeJson(res, 200, responseBody(wire, scenario));
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const url = `http://127.0.0.1:${port}`;

  function close() {
    return new Promise((resolve) => {
      try {
        server.closeAllConnections?.();
      } catch {
        /* ignore */
      }
      server.close(() => resolve());
    });
  }

  return { url, port, stats, close };
}
