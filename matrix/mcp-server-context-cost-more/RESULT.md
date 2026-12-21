# What an MCP server costs before its first tool call — more servers (Linux only)

**Question:** How long does each server take to answer initialize, and how large are the tool definitions it puts into every session?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-21; the machines are listed at the end. Numbers are the median of 3 runs; a second field ending in _range gives the lowest and highest run.

| | ubuntu · Node 22 |
| --- | --- |
| '@modelcontextprotocol/server-pdf --stdio' | `package=@modelcontextprotocol/server-pdf@2.2.0 answered=true ready_ms=198 ready_ms_range=195–248 tools=9 tool_definition_chars=15230 instructions_chars=0 approx_tokens=3808` |
| '@processon/mcp-server-processon-node' | `package=@processon/mcp-server-processon-node@1.0.10 answered=true ready_ms=293 ready_ms_range=274–294 tools=2 tool_definition_chars=393 instructions_chars=0 approx_tokens=98` |
| '@bytebase/dbhub --demo' | `package=@bytebase/dbhub@2.3.0 answered=true ready_ms=704 ready_ms_range=702–745 tools=2 tool_definition_chars=1471 instructions_chars=0 approx_tokens=368` |
| '@cnbcool/mcp-server' | `package=@cnbcool/mcp-server@0.6.7 answered=true ready_ms=155 ready_ms_range=150–157 tools=40 tool_definition_chars=22055 instructions_chars=0 approx_tokens=5514` |
| 'mongodb-mcp-server' | `package=mongodb-mcp-server@3.6.0 answered=true ready_ms=882 ready_ms_range=877–899 tools=31 tool_definition_chars=83109 instructions_chars=0 approx_tokens=20777` |
| '@modelcontextprotocol/server-everything' | `package=@modelcontextprotocol/server-everything@2.5.0 answered=true ready_ms=168 ready_ms_range=166–171 tools=16 tool_definition_chars=25711 instructions_chars=3780 approx_tokens=7373` |
| 'next-devtools-mcp' | `package=next-devtools-mcp@0.4.2 answered=true ready_ms=169 ready_ms_range=166–176 tools=4 tool_definition_chars=6930 instructions_chars=0 approx_tokens=1733` |
| '@azure-devops/mcp example-org' | `package=@azure-devops/mcp@2.11.1 answered=true ready_ms=415 ready_ms_range=395–831 tools=44 tool_definition_chars=82976 instructions_chars=0 approx_tokens=20744` |
| '@mastra/mcp-docs-server' | `package=@mastra/mcp-docs-server@1.4.3 answered=true ready_ms=513 ready_ms_range=512–518 tools=8 tool_definition_chars=12786 instructions_chars=0 approx_tokens=3197` |
| '@softeria/ms-365-mcp-server' | `package=@softeria/ms-365-mcp-server@0.207.1 answered=true ready_ms=885 ready_ms_range=876–945 tools=203 tool_definition_chars=1047222 instructions_chars=2024 approx_tokens=262312` |
| '@modelcontextprotocol/server-github' | `package=@modelcontextprotocol/server-github@2025.4.8 answered=true ready_ms=98 ready_ms_range=98–102 tools=26 tool_definition_chars=15854 instructions_chars=0 approx_tokens=3964` |
| '@sap-ux/fiori-mcp-server' | `package=@sap-ux/fiori-mcp-server@1.18.17 answered=true ready_ms=1274 ready_ms_range=1267–1284 tools=9 tool_definition_chars=31288 instructions_chars=2773 approx_tokens=8515` |

Installed in every cell: @modelcontextprotocol/server-pdf@2.2.0, @processon/mcp-server-processon-node@1.0.10, @bytebase/dbhub@2.3.0, @cnbcool/mcp-server@0.6.7, mongodb-mcp-server@3.6.0, @modelcontextprotocol/server-everything@2.5.0, next-devtools-mcp@0.4.2, @azure-devops/mcp@2.11.1, @mastra/mcp-docs-server@1.4.3, @softeria/ms-365-mcp-server@0.207.1, @modelcontextprotocol/server-github@2025.4.8, @sap-ux/fiori-mcp-server@1.18.17.

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/mcp-server-context-cost-more ubuntu_22_pkf511091a_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22 (github-actions): v22.24.0 on linux x64
