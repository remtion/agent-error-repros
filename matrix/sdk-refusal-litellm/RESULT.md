# LiteLLM: refusal, empty, broken stream, fallback and 429 responses (mock)

**Question:** Across documented mock OpenAI-format responses, do litellm 1.74.15 and 1.114.2 throw or return silently, does message.refusal survive, and how many HTTP requests do retries send (per-request headers)?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-21; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Python 3.12 |
| --- | --- |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'http_200_refusal' | `target=litellm@1.74.15 (openai@3.74.1) scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","choices":1,"refusal_field_exists":false,"refusal_present":false,"content_is_null":true,"text_len":0,"usage_in":412,"usage_out":0}` |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'empty_response' | `target=litellm@1.74.15 (openai@3.74.1) scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":null,"choices":0,"text_len":0,"usage_in":128,"usage_out":0,"usage_total":128}` |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'stream_interrupted' | `target=litellm@1.74.15 (openai@3.74.1) scenario=stream_interrupted throws=true error=APIConnectionError error_status=500 error_code=null silent_success=false http=200 requests=1 signal={"partial_len":7,"chunks":1,"terminal_event":false}` |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'official_fallback' | `target=litellm@1.74.15 (openai@3.74.1) scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","choices":1,"model":"gpt-7.2-2026-11-01","served_model_preserved":true,"provider_response_model":null,"text_len":16}` |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'usage_billing_fields' | `target=litellm@1.74.15 (openai@3.74.1) scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"finish_reason":"stop","choices":1,"model":"gpt-7.2","text_len":20,"usage_in":1100,"usage_out":50,"usage_total":1150,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| litellm@1.74.15 + openai@3.74.1 + tenacity@9.2.1 · 'rate_limit_429' | `target=litellm@1.74.15 (openai@3.74.1) scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=null silent_success=false http=429 requests=5 signal={"retry_after_seconds":1,"gaps_ge_900ms":\[true,true,false,false\],"waited_ge_900ms":false,"retry_count_header_seq":"0,1,2,0,0","retry_groups":"3+1+1"}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'http_200_refusal' | `target=litellm@1.114.2 (openai@3.74.1) scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","choices":1,"refusal_field_exists":true,"refusal_present":true,"content_is_null":true,"text_len":0,"usage_in":412,"usage_out":0}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'empty_response' | `target=litellm@1.114.2 (openai@3.74.1) scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":null,"choices":0,"text_len":0,"usage_in":128,"usage_out":0,"usage_total":128}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'stream_interrupted' | `target=litellm@1.114.2 (openai@3.74.1) scenario=stream_interrupted throws=true error=MidStreamFallbackError error_status=500 error_code=null silent_success=false http=200 requests=1 signal={"partial_len":7,"chunks":2,"terminal_event":false}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'official_fallback' | `target=litellm@1.114.2 (openai@3.74.1) scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"stop","choices":1,"model":"gpt-7.2-2026-11-01","served_model_preserved":true,"provider_response_model":"gpt-7.2-2026-11-01","text_len":16}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'usage_billing_fields' | `target=litellm@1.114.2 (openai@3.74.1) scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"finish_reason":"stop","choices":1,"model":"gpt-7.2","text_len":20,"usage_in":1100,"usage_out":50,"usage_total":1150,"usage_cache_read":800,"usage_cache_write":200,"usage_reasoning":10}` |
| litellm@1.114.2 + openai@3.74.1 + tenacity@9.2.1 · 'rate_limit_429' | `target=litellm@1.114.2 (openai@3.74.1) scenario=rate_limit_429 throws=true error=RateLimitError error_status=429 error_code=null silent_success=false http=429 requests=5 signal={"retry_after_seconds":1,"gaps_ge_900ms":\[true,true,false,false\],"waited_ge_900ms":false,"retry_count_header_seq":"0,1,2,0,0","retry_groups":"3+1+1"}` |

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/sdk-refusal-litellm ubuntu_3.12_litellm-1.74.15_openai-3.74.1_tenacity-9.2.1_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Python 3.12 (github-actions): Python 3.12.16 on linux x64
