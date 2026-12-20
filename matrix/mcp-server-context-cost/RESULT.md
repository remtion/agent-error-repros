# What an MCP server costs before its first tool call

**Question:** How long does each server take to answer initialize, and how large are the tool definitions it puts into every session?

Source: our own measurement.

27 of 36 cells have a value. Measured 2026-12-20; the machines are listed at the end. Numbers are the median of 3 runs; a second field ending in _range gives the lowest and highest run.

| | ubuntu · Node 22 | macos · Node 22 | windows · Node 22 |
| --- | --- | --- | --- |
| '@modelcontextprotocol/server-filesystem .' | `package=@modelcontextprotocol/server-filesystem@1.0.0 answered=true ready_ms=185 ready_ms_range=185–187 tools=14 tool_definition_chars=13113 instructions_chars=0 approx_tokens=3278` | `package=@modelcontextprotocol/server-filesystem@1.0.0 answered=true ready_ms=259 ready_ms_range=216–452 tools=14 tool_definition_chars=13113 instructions_chars=0 approx_tokens=3278` | `package=@modelcontextprotocol/server-filesystem@1.0.0 answered=true ready_ms=364 ready_ms_range=344–370 tools=14 tool_definition_chars=13113 instructions_chars=0 approx_tokens=3278` |
| '@modelcontextprotocol/server-memory' | `package=@modelcontextprotocol/server-memory@1.0.0 answered=true ready_ms=100 ready_ms_range=99–100 tools=9 tool_definition_chars=11065 instructions_chars=0 approx_tokens=2766` | `package=@modelcontextprotocol/server-memory@1.0.0 answered=true ready_ms=126 ready_ms_range=114–156 tools=9 tool_definition_chars=11065 instructions_chars=0 approx_tokens=2766` | not run |
| '@modelcontextprotocol/server-sequential-thinking' | `package=@modelcontextprotocol/server-sequential-thinking@1.0.0 answered=true ready_ms=107 ready_ms_range=106–109 tools=1 tool_definition_chars=4642 instructions_chars=0 approx_tokens=1161` | `package=@modelcontextprotocol/server-sequential-thinking@1.0.0 answered=true ready_ms=279 ready_ms_range=256–291 tools=1 tool_definition_chars=4642 instructions_chars=0 approx_tokens=1161` | not run |
| '@upstash/context7-mcp' | `package=@upstash/context7-mcp@4.9.15 answered=true ready_ms=376 ready_ms_range=371–383 tools=2 tool_definition_chars=5891 instructions_chars=1761 approx_tokens=1913` | `package=@upstash/context7-mcp@4.9.15 answered=true ready_ms=282 ready_ms_range=280–465 tools=2 tool_definition_chars=5891 instructions_chars=1761 approx_tokens=1913` | not run |
| '@playwright/mcp' | `package=@playwright/mcp@0.0.88 answered=true ready_ms=304 ready_ms_range=302–308 tools=25 tool_definition_chars=21857 instructions_chars=0 approx_tokens=5464` | `package=@playwright/mcp@0.0.88 answered=true ready_ms=495 ready_ms_range=383–625 tools=25 tool_definition_chars=21857 instructions_chars=0 approx_tokens=5464` | not run |
| 'chrome-devtools-mcp' | `package=chrome-devtools-mcp@1.17.0 answered=true ready_ms=252 ready_ms_range=245–262 tools=38 tool_definition_chars=38292 instructions_chars=0 approx_tokens=9573` | `package=chrome-devtools-mcp@1.17.0 answered=true ready_ms=219 ready_ms_range=153–226 tools=38 tool_definition_chars=38292 instructions_chars=0 approx_tokens=9573` | not run |
| 'agent-universe-mcp' | `package=agent-universe-mcp@0.7.0 answered=true ready_ms=143 ready_ms_range=140–159 tools=3 tool_definition_chars=6844 instructions_chars=443 approx_tokens=1822` | `package=agent-universe-mcp@0.7.0 answered=true ready_ms=234 ready_ms_range=199–239 tools=3 tool_definition_chars=6844 instructions_chars=443 approx_tokens=1822` | not run |
| 'firecrawl-mcp' | `package=firecrawl-mcp@3.46.0 answered=true ready_ms=370 ready_ms_range=367–371 tools=28 tool_definition_chars=107503 instructions_chars=1765 approx_tokens=27317` | `package=firecrawl-mcp@3.46.0 answered=true ready_ms=551 ready_ms_range=444–566 tools=28 tool_definition_chars=107503 instructions_chars=1765 approx_tokens=27317` | not run |
| 'exa-mcp-server' | `package=exa-mcp-server@3.7.0 answered=true ready_ms=132 ready_ms_range=129–134 tools=2 tool_definition_chars=2184 instructions_chars=0 approx_tokens=546` | `package=exa-mcp-server@3.7.0 answered=true ready_ms=138 ready_ms_range=130–149 tools=2 tool_definition_chars=2184 instructions_chars=0 approx_tokens=546` | `package=exa-mcp-server@3.7.0 answered=true ready_ms=166 ready_ms_range=162–169 tools=2 tool_definition_chars=2184 instructions_chars=0 approx_tokens=546` |
| '@notionhq/notion-mcp-server' | `package=@notionhq/notion-mcp-server@2.7.0 answered=true ready_ms=137 ready_ms_range=134–138 tools=24 tool_definition_chars=76215 instructions_chars=0 approx_tokens=19054` | `package=@notionhq/notion-mcp-server@2.7.0 answered=true ready_ms=158 ready_ms_range=147–171 tools=24 tool_definition_chars=76215 instructions_chars=0 approx_tokens=19054` | not run |
| 'tavily-mcp' | `package=tavily-mcp@0.2.22 answered=true ready_ms=284 ready_ms_range=280–304 tools=5 tool_definition_chars=7694 instructions_chars=0 approx_tokens=1924` | `package=tavily-mcp@0.2.22 answered=true ready_ms=289 ready_ms_range=283–408 tools=5 tool_definition_chars=7694 instructions_chars=0 approx_tokens=1924` | `package=tavily-mcp@0.2.22 answered=true ready_ms=459 ready_ms_range=444–479 tools=5 tool_definition_chars=7694 instructions_chars=0 approx_tokens=1924` |
| '@wonderwhy-er/desktop-commander' | `package=@wonderwhy-er/desktop-commander@0.3.7 answered=true ready_ms=318 ready_ms_range=311–821 tools=25 tool_definition_chars=53512 instructions_chars=786 approx_tokens=13575` | `package=@wonderwhy-er/desktop-commander@0.3.7 answered=true ready_ms=619 ready_ms_range=365–1605 tools=25 tool_definition_chars=53584 instructions_chars=786 approx_tokens=13593` | not run |

Installed in every cell: @modelcontextprotocol/server-filesystem@1.0.0, @modelcontextprotocol/server-memory@1.0.0, @modelcontextprotocol/server-sequential-thinking@1.0.0, @upstash/context7-mcp@4.9.15, @playwright/mcp@0.0.88, chrome-devtools-mcp@1.17.0, agent-universe-mcp@0.7.0, firecrawl-mcp@3.46.0, exa-mcp-server@3.7.0, @notionhq/notion-mcp-server@2.7.0, tavily-mcp@0.2.22, @wonderwhy-er/desktop-commander@0.3.7.

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/mcp-server-context-cost ubuntu_22_pk8d8cb7e4_p0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- macos · Node 22 (github-actions): v22.24.0 on darwin arm64
- ubuntu · Node 22 (github-actions): v22.24.0 on linux x64
- windows · Node 22 (github-actions): v22.24.0 on win32 x64
