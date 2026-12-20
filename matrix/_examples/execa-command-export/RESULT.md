# execaCommand is gone in execa 10

**Question:** In which execa versions can execaCommand still be imported?

Source: our own measurement.

12 of 12 cells have a value. Measured 2026-12-20; the machines are listed at the end. A cell has a value only when all 3 runs printed the same line.

| | ubuntu · Node 22 | ubuntu · Node 24 | windows · Node 22 | windows · Node 24 |
| --- | --- | --- | --- | --- |
| execa@9.6.0 | `execaCommand=function parseCommandString=function` | `execaCommand=function parseCommandString=function` | `execaCommand=function parseCommandString=function` | `execaCommand=function parseCommandString=function` |
| execa@10.0.0 | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` |
| execa@10.2.1 | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` | `execaCommand=undefined parseCommandString=function` |

## Run one cell yourself

    git clone https://github.com/remtion/agent-error-repros && cd agent-error-repros
    node scripts/matrix.mjs cell matrix/_examples/execa-command-export ubuntu_22_execa-9.6.0 cell.json && cat cell.json

The cell id names the OS and runtime the value belongs to; run it on a machine that matches. If yours prints something else, that is a finding: open an issue with the command and the line.

## Machines

- ubuntu · Node 22: v22.24.0 on linux 7.0.0-1024-azure x64 (github-actions)
- ubuntu · Node 24: v24.24.0 on linux 7.0.0-1024-azure x64 (github-actions)
- ubuntu · Node 24: v24.24.0 on linux 7.0.0-1021-aws x64 (github-actions)
- windows · Node 22: v22.24.0 on win32 10.0.26100 x64 (github-actions)
- windows · Node 24: v24.24.0 on win32 10.0.26100 x64 (github-actions)
