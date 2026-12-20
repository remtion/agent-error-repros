# Anthropic SDK: refusal, empty, broken stream, fallback and 429 responses (mock)

**Question:** Across documented mock responses (refusal, empty, interrupted stream, server-side fallback, usage fields, 429), which @anthropic-ai/sdk versions throw and which return silently?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-20; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Node 22 |
| --- | --- |
| @anthropic-ai/sdk@0.32.1 · 'http_200_refusal' | `target=anthropic@0.32.1 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"stop_reason":"refusal","category":"frontier_llm","blocks":0,"text_len":0,"model":"claude-mythos-5","usage_in":412,"usage_out":0}` |
| @anthropic-ai/sdk@0.32.1 · 'empty_response' | `target=anthropic@0.32.1 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"blocks":0,"text_len":0,"stop_reason":"end_turn","model":"claude-mythos-5","usage_out":0}` |
| @anthropic-ai/sdk@0.32.1 · 'stream_interrupted' | `target=anthropic@0.32.1 scenario=stream_interrupted throws=true error=Error error_status=null error_code=ERR_STREAM_PREMATURE_CLOSE silent_success=false http=200 requests=1 signal={"text_len":7,"terminal_event":false,"stream_events":3}` |
| @anthropic-ai/sdk@0.32.1 · 'official_fallback' | `target=anthropic@0.32.1 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"model":"claude-fable-5","served_model_preserved":true,"fallback_block":1,"iterations":2,"iteration_types":"message+fallback_message","text_len":16,"usage_in":610,"usage_out":32}` |
| @anthropic-ai/sdk@0.32.1 · 'usage_billing_fields' | `target=anthropic@0.32.1 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"model":"claude-mythos-5","text_len":20,"usage_in":100,"usage_out":50,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| @anthropic-ai/sdk@0.32.1 · 'rate_limit_429' | `target=anthropic@0.32.1 scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=rate_limit_error silent_success=false http=429 requests=3 signal={"waited_ge_900ms":true}` |
| @anthropic-ai/sdk@1.23.0 · 'http_200_refusal' | `target=anthropic@1.23.0 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"stop_reason":"refusal","category":"frontier_llm","blocks":0,"text_len":0,"model":"claude-mythos-5","usage_in":412,"usage_out":0}` |
| @anthropic-ai/sdk@1.23.0 · 'empty_response' | `target=anthropic@1.23.0 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"blocks":0,"text_len":0,"stop_reason":"end_turn","model":"claude-mythos-5","usage_out":0}` |
| @anthropic-ai/sdk@1.23.0 · 'stream_interrupted' | `target=anthropic@1.23.0 scenario=stream_interrupted throws=true error=APIConnectionError error_status=null error_code=null silent_success=false http=200 requests=1 signal={"text_len":7,"terminal_event":false,"stream_events":3}` |
| @anthropic-ai/sdk@1.23.0 · 'official_fallback' | `target=anthropic@1.23.0 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"model":"claude-fable-5","served_model_preserved":true,"fallback_block":1,"iterations":2,"iteration_types":"message+fallback_message","text_len":16,"usage_in":610,"usage_out":32}` |
| @anthropic-ai/sdk@1.23.0 · 'usage_billing_fields' | `target=anthropic@1.23.0 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"model":"claude-mythos-5","text_len":20,"usage_in":100,"usage_out":50,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| @anthropic-ai/sdk@1.23.0 · 'rate_limit_429' | `target=anthropic@1.23.0 scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=rate_limit_error silent_success=false http=429 requests=3 signal={"waited_ge_900ms":true}` |

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/sdk-refusal-anthropic ubuntu_22_-anthropic-ai-sdk-0.32.1_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22: v22.24.0 on linux 7.0.0-1024-azure x64 (github-actions)
- ubuntu · Node 22: v22.24.0 on linux 7.0.0-1021-aws x64 (github-actions)
