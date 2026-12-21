> ⚠️ **Mock-response SDK compatibility check — NOT real model refusal rates.**
> Every response in these three cases comes from a local `127.0.0.1` mock server (`mock_server.mjs`) that reproduces documented provider API response shapes: HTTP 200 with `stop_reason: "refusal"` / `message.refusal`, an empty result, an interrupted SSE stream, server-side fallback, usage/billing fields, and HTTP 429. **Zero paid API calls, zero real credentials, zero tokens, no outbound network requests.**

# Which AI SDKs silently report success when the model refuses? (mock-response compatibility check)

Three matrix cases, 36 cells in total, executed by the `matrix` GitHub Actions workflow (`workflow_dispatch`, `commit=true`) on `ubuntu-latest` · Node 22. Each cell is one (package version × scenario) pair, run 3 times and accepted only when all 3 runs print the same JSON line (`aggregate: "exact"`).

| Case folder | Packages (exact versions) | Cells | Result table |
| --- | --- | ---: | --- |
| [`sdk-refusal-anthropic`](sdk-refusal-anthropic/) | `@anthropic-ai/sdk` 0.32.1, 1.23.0 | 12 | [RESULT.md](sdk-refusal-anthropic/RESULT.md) |
| [`sdk-refusal-openai`](sdk-refusal-openai/) | `openai` 4.104.0, 7.80.0 | 12 | [RESULT.md](sdk-refusal-openai/RESULT.md) |
| [`sdk-refusal-langchain`](sdk-refusal-langchain/) | `@langchain/anthropic` 0.3.20, 1.6.10 | 12 | [RESULT.md](sdk-refusal-langchain/RESULT.md) |

Round 2 (Vercel AI SDK, LiteLLM, Google GenAI SDK, 36 more cells): [sdk-refusal-compat-v02-OVERVIEW.md](sdk-refusal-compat-v02-OVERVIEW.md).

The `RESULT.md` and `result.json` files in each folder are written by the workflow run itself. The workflow is started by hand only: Actions → **matrix** → *Run workflow* with `case=sdk-refusal-anthropic` (or `-openai`, `-langchain`) and `commit=true`.

## One-line answer

**All six SDK targets (6/6) returned normally without throwing** on HTTP 200 refusal responses (`stop_reason: "refusal"` in Anthropic format, `message.refusal` in OpenAI format) and on HTTP 200 empty responses (`content: []` / `choices: []`). A refusal can only be seen in the returned object's fields — code that relies on `try/catch` alone misses it.

## Scenarios (`params`)

| Scenario | Mock response |
| --- | --- |
| `http_200_refusal` | HTTP 200, empty content, `stop_reason: "refusal"` + `stop_details.category: "frontier_llm"` (Anthropic format) / `finish_reason: "stop"`, `message.content: null`, `message.refusal` set (OpenAI format) |
| `empty_response` | HTTP 200 with `content: []` / `choices: []` |
| `stream_interrupted` | SSE stream that ends without `message_stop` / `[DONE]` |
| `official_fallback` | HTTP 200 announcing a server-side fallback; the `model` field is the served model, not the requested alias |
| `usage_billing_fields` | HTTP 200 with `usage` / billing fields (input, output, cache read, cache write, reasoning) |
| `rate_limit_429` | HTTP 429 with `retry-after: 1`, clients set to `maxRetries: 2` |

## Key findings (from the 36-cell run)

1. **No SDK reports a refusal as an exception (6/6).** HTTP 200 refusal is a normal response to the SDK. Callers must check `stop_reason === "refusal"` (Anthropic) or `message.refusal` (OpenAI).
2. **OpenAI-format refusals arrive with `finish_reason: "stop"`.** `message.content` is `null` and the reason is in `message.refusal`, so code that branches on `finish_reason` treats it as a normal empty answer.
3. **`usage` totals differ between `@langchain/anthropic` versions.** For the same response (`input_tokens: 100`, cache read 800, cache write 200, `output_tokens: 50`), 0.3.20 reports `input_tokens=100`, `total_tokens=150`, while 1.6.10 reports `input_tokens=1100`, `total_tokens=1150`. Both drop `output_tokens_details.thinking_tokens` (reasoning=10) from `usage_metadata`; the official SDKs keep it.
4. **Interrupted streams throw in 6/6, but with different error types.** All deliver the 7-character partial text and then fail without a terminal event: raw Node `Error` (`ERR_STREAM_PREMATURE_CLOSE`), `APIConnectionError`, or an unwrapped `TypeError: terminated` (`UND_ERR_SOCKET`). Branching on SDK error classes fails to tell them apart.
5. **The official fallback signal is preserved in 6/6.** Anthropic format: `model` becomes the served model, `content` carries a `fallback` block and `usage.iterations` holds both `message` and `fallback_message` (LangChain keeps these in `response_metadata`). OpenAI format: `model` is the snapshot id of the served model rather than the requested alias.
6. **429 throws `RateLimitError` (status 429) in 6/6** after 2 retries (3 requests total). The four official SDKs follow `retry-after: 1` (~1.00 s apart); the two LangChain targets use their own randomized backoff (1.2–3.7 s apart).

## Cell fields

- `throws` — whether the SDK call raised an exception.
- `silent_success` — `true` when a refusal / empty / interrupted / fallback scenario returned without throwing, `false` when it threw, `null` for `usage_billing_fields`.
- `http`, `requests` — status code(s) and number of requests the mock server saw (retries included).
- `signal` — values read from the returned object (`stop_reason`, `finish_reason`, `category`, `model`, `usage_*`, `iterations`, ...).

## Reproduce

```bash
git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
node scripts/matrix.mjs validate matrix/sdk-refusal-anthropic
node scripts/matrix.mjs cell matrix/sdk-refusal-anthropic ubuntu_22_-anthropic-ai-sdk-0.32.1_p0 cell.json && cat cell.json
```

Or start the `matrix` workflow by hand (see above). `node scripts/check-workflows.mjs` checks that the workflow keeps its safety rules (dispatch-only, no secrets, read-only token for case code).
