# Vercel AI SDK 7 (ai + @ai-sdk/anthropic): refusal, empty, broken stream, fallback and 429 (mock)

**Question:** Across documented mock Anthropic responses (refusal, empty, interrupted stream, server-side fallback, usage fields, 429), does ai@7.1.15 + @ai-sdk/anthropic@4.0.125 throw or return silently, and which refusal, fallback and usage signals survive?

Source: our own measurement.

6 of 6 cells have a value. Measured 2026-12-21; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Node 22 |
| --- | --- |
| 'http_200_refusal' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"content-filter","raw_stop_reason":"refusal","category":"frontier_llm","refusal_signal":true,"text_len":0,"usage_in":412,"usage_out":0}` |
| 'empty_response' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","text_len":0,"usage_in":128,"usage_out":0,"usage_total":128}` |
| 'stream_interrupted' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=stream_interrupted throws=true error=AI_APICallError error_status=200 error_code=null silent_success=false http=200 requests=1 signal={"partial_len":7,"chunks":5,"terminal_event":false,"cause":"TypeError"}` |
| 'official_fallback' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"model":"claude-fable-5","served_model_preserved":true,"iterations":2,"iteration_types":"message+fallback_message","text_len":16}` |
| 'usage_billing_fields' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"model":"claude-mythos-5","usage_in":1100,"usage_out":50,"usage_total":1150,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10,"raw_cache_write":200,"raw_thinking":10}` |
| 'rate_limit_429' | `target=ai@7.1.15 + @ai-sdk/anthropic@4.0.125 scenario=rate_limit_429 throws=true error=AI_RetryError error_status=429 error_code=null silent_success=false http=429 requests=3 signal={"retry_after_seconds":1,"gaps_ge_900ms":\[true,true\],"waited_ge_900ms":true,"retry_count_header_seq":null,"retry_groups":null}` |

Installed in every cell: ai@7.1.15, @ai-sdk/anthropic@4.0.125.

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/sdk-refusal-vercel-v7 ubuntu_22_ai-7.1.15_-ai-sdk-anthropic-4.0.125_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22 (github-actions): v22.24.0 on linux x64
