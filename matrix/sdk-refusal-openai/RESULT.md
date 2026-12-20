# OpenAI SDK: refusal, empty, broken stream, model snapshot and 429 responses (mock)

**Question:** Across documented OpenAI-format mock responses (refusal, empty, interrupted stream, snapshot model id, usage fields, 429), which openai SDK versions throw and which return silently?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-20; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Node 22 |
| --- | --- |
| openai@4.104.0 · 'http_200_refusal' | `target=openai@4.104.0 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","refusal_present":true,"content_null":true,"model":"gpt-7.2","usage_in":412,"usage_out":0}` |
| openai@4.104.0 · 'empty_response' | `target=openai@4.104.0 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"choices":0,"text_len":0,"model":"gpt-7.2","usage_out":0}` |
| openai@4.104.0 · 'stream_interrupted' | `target=openai@4.104.0 scenario=stream_interrupted throws=true error=Error error_status=null error_code=ERR_STREAM_PREMATURE_CLOSE silent_success=false http=200 requests=1 signal={"text_len":7,"terminal_event":false,"stream_events":2}` |
| openai@4.104.0 · 'official_fallback' | `target=openai@4.104.0 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"model":"gpt-7.2-2026-11-01","served_model_preserved":true,"text_len":16,"usage_in":610,"usage_out":32,"usage_total":642}` |
| openai@4.104.0 · 'usage_billing_fields' | `target=openai@4.104.0 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"model":"gpt-7.2","text_len":20,"usage_in":1100,"usage_out":50,"usage_total":1150,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| openai@4.104.0 · 'rate_limit_429' | `target=openai@4.104.0 scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=rate_limit_exceeded silent_success=false http=429 requests=3 signal={"waited_ge_900ms":true}` |
| openai@7.80.0 · 'http_200_refusal' | `target=openai@7.80.0 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","refusal_present":true,"content_null":true,"model":"gpt-7.2","usage_in":412,"usage_out":0}` |
| openai@7.80.0 · 'empty_response' | `target=openai@7.80.0 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"choices":0,"text_len":0,"model":"gpt-7.2","usage_out":0}` |
| openai@7.80.0 · 'stream_interrupted' | `target=openai@7.80.0 scenario=stream_interrupted throws=true error=TypeError error_status=null error_code=null silent_success=false http=200 requests=1 signal={"text_len":7,"terminal_event":false,"stream_events":2}` |
| openai@7.80.0 · 'official_fallback' | `target=openai@7.80.0 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"model":"gpt-7.2-2026-11-01","served_model_preserved":true,"text_len":16,"usage_in":610,"usage_out":32,"usage_total":642}` |
| openai@7.80.0 · 'usage_billing_fields' | `target=openai@7.80.0 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"model":"gpt-7.2","text_len":20,"usage_in":1100,"usage_out":50,"usage_total":1150,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| openai@7.80.0 · 'rate_limit_429' | `target=openai@7.80.0 scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=rate_limit_exceeded silent_success=false http=429 requests=3 signal={"waited_ge_900ms":true}` |

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/sdk-refusal-openai ubuntu_22_openai-4.104.0_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22: v22.24.0 on linux 7.0.0-1024-azure x64 (github-actions)
- ubuntu · Node 22: v22.24.0 on linux 7.0.0-1021-aws x64 (github-actions)
