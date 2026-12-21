# Matrix: one script, many environments, one table

`matrix/<case>/` holds one small script and a `case.json`. The workflow runs the script in every cell of
**OS × runtime version × package versions × param**, several times per cell, and folds the lines it printed into
`RESULT.md` and `result.json` in the same folder. Result tables are public.

The first use is reproducing a bug across versions. The same grid also measures (speed, size, cost: `aggregate: "median"`)
and checks one thing for many inputs (`params`). See `matrix/_examples/`.

## case.json

| field | meaning |
|---|---|
| `title`, `question` | What is measured, and the question the table answers |
| `kind` | `repro` (default), `benchmark` or `check` |
| `source` | The GitHub issue, pull request or discussion this is for, or `"own"` |
| `runtime`, `versions` | `node` or `python`, and the versions to run, e.g. `["20","22","24"]` |
| `os` | Some of `ubuntu-latest`, `macos-latest`, `windows-latest` |
| `script` | A `.mjs`, `.js` or `.py` file in the case folder. Its last line of output is one JSON object |
| `packages` | Optional. Up to two packages, each with a list of exact versions |
| `params` | Optional. Up to 20 one-line strings; the script reads the current one from `MATRIX_PARAM` |
| `aggregate`, `repeats` | `exact` (default, 3 runs must print the same line) or `median` (numbers become the median). 1 to 10 runs |
| `timeout_s` | Per run, 1 to 600 (default 120) |
| `reviewed_by` | The maintainer who read every file in the folder before merging it |

At most 60 cells per case, 12 packages, 30 params.

## Result lines, outcome codes and cost

The script's last line is one JSON object. Any fields are allowed. These are understood by the table:

| field | meaning |
|---|---|
| `outcome` | `PASS`, `REFUSAL_API` (the API refused), `REFUSAL_TEXT` (the answer is a refusal in words), `INCOMPLETE`, `INCORRECT`, `TRUNCATED`, `ERROR`, `UNCERTAIN` |
| `cost_usd` | What this run cost |
| `cost_basis` | `billed` when taken from a usage or billing record; anything else counts as `estimated` |
| `billed_on_refusal` | `true` when a refused run was still charged |
| `model_requested`, `model_served` | Free text; kept as given |

`aggregate: "tally"` is for work that can end differently each time (a model doing a task): every run is counted by its
outcome and the costs are added. A run that prints no line counts as `ERROR` (`INCOMPLETE` if it hit the timeout), and a
line without a known code counts as `UNCERTAIN` — never as a pass.

`result.json` carries a `summary` whenever outcome codes are present: `units`, `outcomes`,
`pass`, `pass_rate`, `cost_usd`, `cost_basis`, `cost_per_successful_task`, `billed_on_refusal`, `reproduced_cells`,
`reviewed_cells`. **Cost per successful task is the cost of every run, failed and refused ones included, divided by the
number of `PASS`.**

## Two check marks

- **reproduced ✓n** — n different executors ran the cell and got the same result.
- **reviewed ✓n** — n reviewers, none of whom ran the cell, gave its result the same outcome code.

They are independent: a result can be reproduced but unreviewed, or reviewed but run only once. A review is a file written by `matrix.mjs review` (it binds the review to the case inputs and to the result reviewed).
A `tally` cell is reviewed one run at a time. One review is shown as "needs a second";
two that agree replace the script's own code (the table says what it was); reviewers who disagree make it `UNCERTAIN`.
Cell files from other executors and review files go into `handed-in/<case>/` through a pull request a maintainer reads;
the workflow folds them in with the runners' cells. Treat them as data: the table escapes and length-caps everything.

## Running

    node scripts/matrix.mjs validate matrix/<case>
    node scripts/matrix.mjs plan matrix/<case>                         # lists the cell ids
    node scripts/matrix.mjs cell matrix/<case> <cell id> cell.json     # one cell on this machine

On GitHub: Actions → matrix → Run workflow, with the case folder name. Tick "commit" to write the table into the folder.

Anyone can run a cell on their own machine and hand in the cell file. Set `MATRIX_EXECUTOR=<name>` when doing so. When
several executors hand in the same cell, it gets a value only if they agree, and the table marks it `✓n`.

## What the table refuses to count

Each of these was a way to end up with a wrong table, found by an independent QA pass:

| Situation | What happens |
|---|---|
| A run prints a result line, then exits non-zero or hits the timeout | `exact` / `median`: the cell has no value (`run failed (exit 7)`, `timed out`). `tally`: that run is `ERROR` / `INCOMPLETE`; its cost still counts |
| Reviewers call such a run `PASS` | Not applied. A run that did not end cleanly cannot be reviewed, and a script-reported `ERROR` / `INCOMPLETE` cannot be reviewed into `PASS` |
| The same folder or file is handed in twice | Counted once |
| One executor hands in two different files for one cell | Neither is used |
| The script, a fixture or `case.json` changed after a cell file or review was made; or the file belongs to another case | Not used: every cell file and review carries the SHA-256 of the case folder it was made from (`case_sha256`), and a review also the hash of the exact result it is about (`result_sha256`) |
| A cell file was made on another OS or runtime version than its cell names | Not used. `matrix.mjs cell` refuses to start on such a machine (exit 3, nothing installed or run) |
| A handed-in file states a `value` | Ignored: the value is always worked out again from the file's runs |

Pooled runs of several executors in a `tally` cell are more units of work, not a reproduction, so `tally` cells never get
the reproduced mark. `result.json` (`schema: "matrix-result/3"`) lists what was left out under `ignored`, and `RESULT.md` says so in one line.

Write a review with the tool, so that it carries the right hashes:

    node scripts/matrix.mjs review matrix/<case> <cell file> <reviewer> <outcome> [run]

## Who may run what

A case runs somebody's code on our runners, so:

1. **Nothing runs by itself.** The workflow starts by hand only; pull requests, issues and comments start nothing.
2. **For now we only run cases we wrote ourselves** for open issues we picked.
3. **A case from outside is read by a person first.** Open an issue with the request form; a maintainer writes or
   copies the case, reads every file, sets `reviewed_by`, merges, and starts the run.
4. **No secrets.** The repository holds none, the workflow uses none, and the jobs that run case code get a
   read-only token. `node scripts/check-workflows.mjs` fails if a workflow breaks one of these rules.

### Before merging a case from outside

- [ ] The script does what the request says and nothing else: no downloads besides the listed packages, no writes outside its folder
- [ ] No obfuscated or encoded code, no `eval`/`exec` of fetched text, no child processes that are not the thing being measured
- [ ] It talks to `127.0.0.1` only, unless reaching a public URL is the measurement itself (then the URLs are in `params`, visible)
- [ ] Packages are the ones the question is about, pinned to exact versions
- [ ] It ends by itself well inside `timeout_s`, and prints one JSON object as its last line
- [ ] Nothing in it or in its output names a person, a private repository or a credential
