# Snippets for files that agents and crawlers read

| File | Paste into | Purpose |
|---|---|---|
| `factsheet.txt` / `factsheet.json` | anywhere an agent decides whether to use the tool | five lines of facts, with the experiment's numbers and limits |
| `llms.txt.snippet` | a site's `/llms.txt` | the one flow, three calls |
| `AGENTS.md.snippet` | a repository's `AGENTS.md` | when to call `universe_diagnose`, and that it changes nothing else |
| `CLAUDE.md.snippet` | a repository's `CLAUDE.md` | imports `AGENTS.md` |
| `robots.txt.snippet` | a site's `/robots.txt` | allows reading; a robots file cannot make a crawler come |

A robots file only matters when another rule blocks a crawler; listing crawler names is not needed when everything is allowed, and such lists go out of date.
