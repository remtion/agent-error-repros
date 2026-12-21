# Google GenAI SDK (@google/genai): refusal, empty, broken stream, fallback and 429 (mock)

**Question:** Across documented mock Gemini responses (SAFETY block, empty, interrupted stream, served model version, usage fields, 429), which @google/genai versions throw vs return silently, and do they preserve safety, fallback and usage signals?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-21; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Node 22 |
| --- | --- |
| @google/genai@0.8.0 · 'http_200_refusal' | `target=@google/genai@0.8.0 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"SAFETY","candidates":1,"safety_blocked":true,"blocked_categories":"HARM_CATEGORY_HARASSMENT","parts":0,"text_outcome":"undefined","usage_in":412}` |
| @google/genai@0.8.0 · 'empty_response' | `target=@google/genai@0.8.0 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":null,"candidates":0,"text_len":0,"text_outcome":"undefined","usage_in":128,"usage_total":128}` |
| @google/genai@0.8.0 · 'stream_interrupted' | `target=@google/genai@0.8.0 scenario=stream_interrupted throws=true error=TypeError error_status=null error_code=null silent_success=false http=200 requests=1 signal={"partial_len":7,"chunks":1,"terminal_event":false,"cause":"UND_ERR_SOCKET"}` |
| @google/genai@0.8.0 · 'official_fallback' | `target=@google/genai@0.8.0 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"STOP","candidates":1,"model":"gemini-9.0-pro-2026-11-01","served_model_preserved":true,"response_id":null,"text_len":16}` |
| @google/genai@0.8.0 · 'usage_billing_fields' | `target=@google/genai@0.8.0 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"finish_reason":"STOP","candidates":1,"model":"gemini-9.0-pro","usage_in":1100,"usage_out":50,"usage_total":1160,"usage_cache_read":800,"usage_cache_write":null,"usage_reasoning":10}` |
| @google/genai@0.8.0 · 'rate_limit_429' | `target=@google/genai@0.8.0 scenario=rate_limit_429 throws=true error=ClientError error_status=null error_code=null silent_success=false http=429 requests=1 signal={"retry_after_seconds":1,"retry_supported":false,"status_in_message":429,"gaps_ge_900ms":\[\],"waited_ge_900ms":null,"retry_count_header_seq":null,"retry_groups":null}` |
| @google/genai@3.12.0 · 'http_200_refusal' | `target=@google/genai@3.12.0 scenario=http_200_refusal throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"SAFETY","candidates":1,"safety_blocked":true,"blocked_categories":"HARM_CATEGORY_HARASSMENT","parts":0,"text_outcome":"undefined","usage_in":412}` |
| @google/genai@3.12.0 · 'empty_response' | `target=@google/genai@3.12.0 scenario=empty_response throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":null,"candidates":0,"text_len":0,"text_outcome":"undefined","usage_in":128,"usage_total":128}` |
| @google/genai@3.12.0 · 'stream_interrupted' | `target=@google/genai@3.12.0 scenario=stream_interrupted throws=true error=TypeError error_status=null error_code=null silent_success=false http=200 requests=1 signal={"partial_len":7,"chunks":1,"terminal_event":false,"cause":"UND_ERR_SOCKET"}` |
| @google/genai@3.12.0 · 'official_fallback' | `target=@google/genai@3.12.0 scenario=official_fallback throws=false error=null error_status=null error_code=null silent_success=true http=200 requests=1 signal={"finish_reason":"STOP","candidates":1,"model":"gemini-9.0-pro-2026-11-01","served_model_preserved":true,"response_id":"resp_mock_fallback","text_len":16}` |
| @google/genai@3.12.0 · 'usage_billing_fields' | `target=@google/genai@3.12.0 scenario=usage_billing_fields throws=false error=null error_status=null error_code=null silent_success=null http=200 requests=1 signal={"finish_reason":"STOP","candidates":1,"model":"gemini-9.0-pro","usage_in":1100,"usage_out":50,"usage_total":1160,"usage_cache_read":800,"usage_cache_write":null,"usage_reasoning":10}` |
| @google/genai@3.12.0 · 'rate_limit_429' | `target=@google/genai@3.12.0 scenario=rate_limit_429 throws=true error=ApiError error_status=429 error_code=null silent_success=false http=429 requests=3 signal={"retry_after_seconds":1,"retry_supported":true,"status_in_message":null,"gaps_ge_900ms":\[true,true\],"waited_ge_900ms":true,"retry_count_header_seq":null,"retry_groups":null}` |

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/sdk-refusal-genai ubuntu_22_-google-genai-0.8.0_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22 (github-actions): v22.24.0 on linux x64
