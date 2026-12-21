> ⚠️ **Mock-response SDK compatibility check — NOT real model refusal rates.**
> Every response in these four cases comes from a local `127.0.0.1` mock server (`mock_server.mjs`, or the stdlib server inside `probe.py` for LiteLLM) that reproduces documented provider API response shapes: HTTP 200 with `stop_reason: "refusal"` / `message.refusal` / `finishReason: "SAFETY"`, an empty result, an interrupted SSE stream, a served-model mismatch, usage/billing fields, and HTTP 429 with `retry-after: 1`. **Zero paid API calls, zero real credentials, zero tokens, no outbound network requests.**

# Which AI SDKs silently report success when the model refuses? — round 2 (Vercel AI SDK · LiteLLM · Google GenAI SDK, mock-response compatibility check)

Four matrix cases, 36 cells in total, executed by the `matrix` GitHub Actions workflow (`workflow_dispatch`, `commit=true`) on `ubuntu-latest` · Node 22 (Vercel AI SDK, Google GenAI SDK) / Python 3.12 (LiteLLM). Each cell is one (package version × scenario) pair, run 3 times and accepted only when all 3 runs print the same JSON line (`aggregate: "exact"`).

| Case folder | Packages (exact versions) | Cells | Result table |
| --- | --- | ---: | --- |
| [`sdk-refusal-vercel-v5`](sdk-refusal-vercel-v5/) | `ai` 5.0.301 + `@ai-sdk/anthropic` 2.0.117 | 6 | [RESULT.md](sdk-refusal-vercel-v5/RESULT.md) |
| [`sdk-refusal-vercel-v7`](sdk-refusal-vercel-v7/) | `ai` 7.1.15 + `@ai-sdk/anthropic` 4.0.125 | 6 | [RESULT.md](sdk-refusal-vercel-v7/RESULT.md) |
| [`sdk-refusal-genai`](sdk-refusal-genai/) | `@google/genai` 0.8.0, 3.12.0 | 12 | [RESULT.md](sdk-refusal-genai/RESULT.md) |
| [`sdk-refusal-litellm`](sdk-refusal-litellm/) | `litellm` 1.74.15, 1.114.2 (+ `openai` 3.74.1, `tenacity` 9.2.1) | 12 | [RESULT.md](sdk-refusal-litellm/RESULT.md) |

The `RESULT.md` and `result.json` files in each folder are written by the workflow run itself. The workflow is started by hand only: Actions → **matrix** → *Run workflow* with `case=sdk-refusal-vercel-v5` (or `-vercel-v7`, `-genai`, `-litellm`) and `commit=true`.

Round 1 (Anthropic, OpenAI and LangChain SDKs, same mock method, 36 cells): [sdk-refusal-compat-OVERVIEW.md](sdk-refusal-compat-OVERVIEW.md).

## One-line answer

**All six SDK targets (6/6) returned normally without throwing** on HTTP 200 refusal responses (`stop_reason: "refusal"` in Anthropic format, `message.refusal` in OpenAI format, `finishReason: "SAFETY"` in Gemini format) and on HTTP 200 empty responses. Refusal and safety signals are expected to be read from the returned object's fields — code that relies on `try/catch` alone misses them. One target loses the signal entirely: **LiteLLM 1.74.15 drops `message.refusal`**; 1.114.2 keeps it.

## Scenarios (`params`)

| Scenario | Mock response |
| --- | --- |
| `http_200_refusal` | HTTP 200 refusal/block: Anthropic `content: []`, `stop_reason: "refusal"`, `stop_details: {type: "refusal", category: "frontier_llm"}` / OpenAI `message.content: null`, `message.refusal: "I'm sorry, I can't help with that request."`, `finish_reason: "stop"` / Gemini `candidates[0].finishReason: "SAFETY"`, `safetyRatings.blocked: true` |
| `empty_response` | HTTP 200 with `content: []` / `choices: []` / `candidates: []` |
| `stream_interrupted` | SSE stream that ends without `message_stop` / `[DONE]` / a final `finishReason` chunk |
| `official_fallback` | HTTP 200 whose `model` / `modelVersion` is the served model (`claude-fable-5`, `gpt-7.2-2026-11-01`, `gemini-9.0-pro-2026-11-01`), not the requested alias |
| `usage_billing_fields` | HTTP 200 with `usage` / billing fields: input, output, cache read, cache write, reasoning/thinking tokens |
| `rate_limit_429` | HTTP 429 with `retry-after: 1`; Vercel `generateText(..., maxRetries: 2)`, LiteLLM `completion(num_retries=2)`, GenAI 3.12.0 `httpOptions.retryOptions.attempts: 3`, GenAI 0.8.0 has no retry option |

## Key findings (from the 36-cell run)

1. **No SDK reports a refusal as an exception (6/6).** HTTP 200 refusal is a normal response to the SDK. Callers must check `finishReason === "content-filter"` and `providerMetadata.anthropic.stopDetails.type === "refusal"` (Vercel AI SDK), `message.refusal` (LiteLLM), or `candidates[0].finishReason === "SAFETY"` (GenAI SDK).
2. **LiteLLM 1.74.15 drops `message.refusal`.** Same mock response for both versions: 1.114.2 returns `choices[0].message.refusal` with the refusal text (`content: null`, `finish_reason: "stop"`); on 1.74.15 the returned `Message` has no `refusal` attribute and `model_dump()` has no `refusal` key, so the only thing a caller sees is `content: null` + `finish_reason: "stop"` — indistinguishable from a normally finished empty answer. See the version axis below.
3. **Vercel AI SDK 5 → 7 changes how `usage` is totalled.** For the same mock usage (input 100 + cache read 800 + cache write 200, output 50 + thinking 10), `ai@5.0.301` reports `usage_in=100`, `usage_out=50`, `usage_total=150`, `usage_cache_read=800` and leaves cache write (200) and thinking (10) only in `providerMetadata.anthropic` (`raw_cache_write=200`, `raw_thinking=10`). `ai@7.1.15` reports `usage_in=1100`, `usage_out=50`, `usage_total=1150`, `usage_cache_read=800`, `usage_cache_write=200`, `usage_reasoning=10`. The same response totals 150 vs 1150 depending on the version.
4. **LiteLLM `num_retries=2` stacks two retry layers — 5 HTTP requests, not 3.** Per-request headers separate the layers (see the next section).
5. **Interrupted streams throw in 6/6, but with different error types.** All deliver the 7-character partial text (`"Hello, "`) and then fail without a terminal event (`terminal_event: false`): Vercel 5 and 7 `AI_APICallError` (status **200**, cause `TypeError`), LiteLLM 1.74.15 `APIConnectionError` (500), 1.114.2 `MidStreamFallbackError` (500), GenAI 0.8.0 and 3.12.0 `TypeError` (cause `UND_ERR_SOCKET`). Branching on SDK error classes fails to tell them apart.
6. **429 — request count and wait differ by SDK.** Vercel 5 and 7: `AI_RetryError` (429), 3 requests, gaps ≥ 900 ms (about 1.0 s, following `retry-after: 1`). LiteLLM 1.74.15 and 1.114.2: `RateLimitError` (429), **5 requests** (below). GenAI 0.8.0: `ClientError` with no `status` property (only "got status: 429" in the message), **1 request** (no retry option exists in `HttpOptions`). GenAI 3.12.0: `ApiError` (429), 3 requests with gaps ≥ 900 ms from its own exponential backoff with jitter (`initialDelay` 1.0 s, `expBase` 2, `jitter` 1), not from the `retry-after` header.
7. **The served model is preserved in 6/6.** Vercel `response.modelId="claude-fable-5"` plus 2 `iterations` (`message+fallback_message`); LiteLLM `response.model="gpt-7.2-2026-11-01"` (1.114.2 also fills `_hidden_params.provider_response_model`, 1.74.15 leaves it `null`); GenAI `modelVersion="gemini-9.0-pro-2026-11-01"`. GenAI 0.8.0 does not include `responseId` in the returned object (3.12.0 does).

## The 5-request LiteLLM 429: per-request headers separate the layers

The mock server records every request's headers and arrival time. On `rate_limit_429` the `x-stainless-retry-count` header (set by the OpenAI Python SDK) reads **`0,1,2,0,0`** on both LiteLLM versions — the same output on all targets below:

| Target | HTTP requests | `x-stainless-retry-count` per request | retry groups | gaps ≥ 900 ms |
| --- | ---: | --- | --- | --- |
| `ai` 5.0.301 + `@ai-sdk/anthropic` 2.0.117 | 3 | (header absent) | — | `[true, true]` |
| `ai` 7.1.15 + `@ai-sdk/anthropic` 4.0.125 | 3 | (header absent) | — | `[true, true]` |
| `litellm` 1.74.15 | 5 | `0,1,2,0,0` | `3+1+1` | `[true, true, false, false]` |
| `litellm` 1.114.2 | 5 | `0,1,2,0,0` | `3+1+1` | `[true, true, false, false]` |
| `@google/genai` 0.8.0 | 1 | (header absent) | — | `[]` |
| `@google/genai` 3.12.0 | 3 | (header absent) | — | `[true, true]` |

`retry_groups` groups consecutive requests that belong to one SDK retry loop (a group starts at retry-count 0 and counts up 0, 1, 2…; a fresh call resets to 0 and starts a new group). For both LiteLLM versions the 5 requests are:

- **3 requests from the OpenAI SDK client's retry loop** (`x-stainless-retry-count` 0, 1, 2; gaps about 1.0 s, following `retry-after: 1`): `litellm.completion(num_retries=2)` sets `max_retries=num_retries` (`litellm/main.py`), so the client makes 1 initial request + 2 retries.
- **2 fresh requests from LiteLLM's own wrapper** (retry-count reset to 0, 0; gaps below 900 ms, no `retry-after` wait): when the client raises `openai.RateLimitError`, `litellm.utils.client` calls `litellm.completion_with_retries`, which sets `max_retries=0` / `num_retries=0` and retries with tenacity `stop_after_attempt(num_retries)` = 2 attempts, each a new OpenAI client call.

So `num_retries=2` is **two stacked retry layers, `1 + 2 + 2 = 5` requests** — not a single retry loop running longer than asked. The last two requests are the wrapper's two attempts. (Same code path and same header sequence on 1.74.15 and 1.114.2.)

## Version axis (`1.74.15` vs `1.114.2`)

The matrix axis pins `litellm` **1.74.15** and **1.114.2** (both with `openai` 3.74.1, `tenacity` 9.2.1). On `http_200_refusal`, 1.114.2 preserves `message.refusal` (`refusal_field_exists: true`, `refusal_present: true`); 1.74.15 does not (`refusal_field_exists: false`, `refusal_present: false`).

Two supplementary local checks (not matrix cells) narrow the boundary:

- `litellm` 1.106.12 (resolved `openai` 2.54.0): `refusal_field_exists: false` — still dropped.
- `litellm` 1.108.0 (`openai` 3.74.1): `refusal_field_exists: true`, `refusal_present: true` — preserved.

The `Message` model in `litellm/types/utils.py` has no `refusal` field in 1.106.12 (`refusal: str | None = None` is present in 1.108.0), so the field entered between 1.106.12 and 1.108.0 on the stable releases checked. The matrix cases themselves do not cover that boundary; they only pin the two ends.

## Cell fields

- `target` — package versions installed in the cell.
- `throws` — whether the SDK call raised an exception.
- `silent_success` — `true` when a refusal / empty / interrupted / fallback scenario returned without throwing, `false` when it threw, `null` for `usage_billing_fields`.
- `http`, `requests` — status code(s) and number of requests the mock server saw (retries included).
- `signal` — values read from the returned object (`finish_reason`, `raw_stop_reason`, `refusal_field_exists`, `safety_blocked`, `model`, `usage_*`, `iterations`, ...). On `rate_limit_429`: `retry_after_seconds`, `gaps_ge_900ms`, `waited_ge_900ms`, `retry_count_header_seq`, `retry_groups`, and for GenAI `retry_supported` / `status_in_message`.

## Reproduce

```bash
git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
node scripts/matrix.mjs validate matrix/sdk-refusal-litellm
node scripts/matrix.mjs cell matrix/sdk-refusal-litellm ubuntu_3.12_litellm-1.114.2_openai-3.74.1_tenacity-9.2.1_p5 cell.json && cat cell.json
```

Or start the `matrix` workflow by hand (see above). `node scripts/check-workflows.mjs` checks that the workflow keeps its safety rules (dispatch-only, no secrets, read-only token for case code).
