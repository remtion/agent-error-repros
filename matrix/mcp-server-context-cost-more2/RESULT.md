# What an MCP server costs before its first tool call — more servers, batch 2 (Linux only)

**Question:** How long does each server take to answer initialize, and how large are the tool definitions it puts into every session?

Source: our own measurement.

3 of 3 cells have a value. Measured 2026-12-21; the machines are listed at the end. Numbers are the median of 3 runs; a second field ending in _range gives the lowest and highest run.

| | ubuntu · Node 22 |
| --- | --- |
| '@aikidosec/mcp' | `package=@aikidosec/mcp@1.0.37 answered=true ready_ms=174 ready_ms_range=173–175 tools=13 tool_definition_chars=22429 instructions_chars=0 approx_tokens=5607` |
| '@sveltejs/mcp' | `package=@sveltejs/mcp@0.1.31 answered=true ready_ms=816 ready_ms_range=806–822 tools=4 tool_definition_chars=24979 instructions_chars=262 approx_tokens=6310` |
| '@ui5/mcp-server' | `package=@ui5/mcp-server@0.3.3 answered=true ready_ms=809 ready_ms_range=809–810 tools=10 tool_definition_chars=16018 instructions_chars=0 approx_tokens=4005` |

Installed in every cell: @aikidosec/mcp@1.0.37, @sveltejs/mcp@0.1.31, @ui5/mcp-server@0.3.3.

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/mcp-server-context-cost-more2 ubuntu_22_pk7edf8322_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22 (github-actions): v22.24.0 on linux x64
