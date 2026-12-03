# Writing map.json

`map.json` describes one code change **by intent**. A pull request usually bundles several
independent goals; the reviewer reviews each goal as one self-contained unit, and places
it on a map of the system when they want to.

1. **`why`** and **`intents`**: why the change exists, then its goals. Each intent is one
   goal with a *before* and a *now*, an optional picture, what behaves differently, its
   findings and the changed lines that serve it.
2. **`system`**: the C4 model the code lives in: the system, its containers, their
   components. Components own files; the map shows on each box which intents touch it.

You write the model and the explanations. The tool supplies code from the captured file
versions and diff. `patchtour check` rejects a map that leaves a changed line unexplained.

## What the reviewer sees

The review page has three areas, one tab each in the top band: **Summary**, **Architecture**
and **Review**. It opens on the Summary in **Plain**, which focuses on the conceptual goals
with no code. **Code** adds files, line ranges, the code itself, technical detail and the
remaining steps. Press `d` to switch depth at the current goal, problem or level. Links carry the depth. Review walks goal by goal, with each goal’s open problems
attached right on the goal page and clickable for a focused view with proof and actions.
From a goal’s code step, Plain opens the goal. A Code-only step without a Plain counterpart
opens Summary with a note. Press `d` before navigating to return. **Contents** lists the
goals with each goal’s problems nested underneath it.

| Part | Shows | You write |
| --- | --- | --- |
| Summary: top | The title, then the first two sentences of `why` as the lead (the rest behind **More**), and one primary action. In Plain one short note beside it says what awaits ("6 goals · 6 problems to check", naming high ones: "6 goals · 6 problems (1 high)"; or "4 of 7 steps left", still naming high problems while any is open: "4 of 7 steps left · 1 high problem"); there is no eyebrow and no line of facts. Code adds the source line above the title, says what the review takes you through beside the action ("the 6 goals and 6 problems, then the remaining code"), and four cards below the button show size (files, lines and file kinds), goals, problems by severity, and tested behaviour cases plus whether a second reader checked the claims. | `title`, `why`, `findings[].severity`, `behaviour[].tested` |
| Summary: What this change does | Every goal. Code counts them beside the heading ("6 goals"); Plain counts only once checking begins ("2 of 6 checked"). In Plain each goal card shows its number, `title`, **Before** and **Now**, and a quiet problem count that names high ones in words ("1 high problem", "3 problems · 1 high"); clicking the card opens the goal. In Code each goal also shows its primary container, file count, line delta and an expandable **Details** panel with files, line ranges, problem titles, shape picture and goal proof. Housekeeping appears in Plain as one quiet **Routine edits** line below **What it does not do** (it opens them in Code, and does not count again the problems **Other problems** lists); in Code it sits under the goals and expands to its files. Any live problem outside the numbered goals appears below under **Other problems** (in Code, **All problems** lists disputed problems first, then the rest in severity order). | goal `title`/`before`/`after`, `behaviour[].seen`, goal `show` or `picture`, `housekeeping` |
| Summary: What it does not do | Every limit: folded into a disclosure in Plain, always open in Code. | `limits` |
| Summary: Where the change lands (Code) | One tile per part at the level Architecture opens at (the system's containers, or a container's components when only one container changed): name, **New** or **Removed** where that applies, the goals that touch it (in words: "Goals 1 to 4", "All 6 goals"), problem count, technology, file counts, line deltas and proportional bars. Plain leaves the parts to the Architecture tab. Unchanged parts are named in one line. Below the goals, Code also shows the whole-change picture. | `system`: `name`, `technology`, `status`, `files`; optional `picture` |
| Architecture: the picture | Levels from the context (people and externals) through the system, its containers and components to a file. In Plain the left outline and right inspector start folded to slim rails and boxes show conceptual status (**Changed**, **New**, **Removed**, **Not changed**), goal badges, `description` and problem flags; Code opens the outline and inspector and adds a container's `technology`, file counts and line-delta meters. Arrows are the `relations` with their labels, marked new, removed or unchanged. **Highlight a goal** dims what that goal does not reach (a change's `also` counts as reaching its files). | `system`: `people`, `externals`, containers, components, `description`, `technology`, `status`, `files`, `relations` |
| Architecture: What changed here | For the current level: `description` (as Before and Now when it has a `before`), size, problems, the goals that reach in, the largest files; on a component, **Uses** and **Used by** from its relations. | `description`, `before`, `relations` |
| Architecture: a component and a file | A component shows its changed files as cards, each with the titles of its first two changes. A file shows **By goal**: under each goal it serves, each change's `title` and `note` above its changed lines (in Plain, the note's first sentence instead of the lines, marked *(technical wording)* when it reads as code), and its problems. Mechanical changes are folded as routine edits. Code adds **Whole file**. | `changes`: `title`, `note`, `refs`, `mechanical`, `also` |
| Review: goal step | Plain (the second layer: how the goal works, no code): "Goal N of M", goal title, Before and Now, then the goal's `picture` of any type in the open (a flow, sequence, structure or shape, wider than the text; its stages lead to other goals and problems, never into the code), then **In practice**: up to three cases (two when the goal has both a picture and open problems) as the situation and its plain outcome, skipping any case without a plain `after`; then a case from a dismissed problem, in the open with its Before and Now; then every live problem belonging to this goal (with severity, title, decision tag, dispute tag, short `impact` and **Open →**, linking to the focused problem view; dismissed problems fold into a quiet disclosure); then the goal's review status as two separate facts: **Open problems** (a count, or "None reported by the coding agent", with dismissed ones in brackets: "0 open (1 dismissed)") and **Second agent** (how many of the goal's own cases and problems a second agent checked as worded now and what it found, "None of its 4 claims checked", or "Not done: only the coding agent’s own account"; a verdict on an earlier wording never counts as checked and is named apart, "on an earlier wording only: 1 disputed"); then two closed disclosures: **Compare before & after** (**All N cases, before and now** when In practice shows fewer; each case with its comparison, test coverage, second agent’s note and proof) and, for a goal proved only by passing test runs (at least one check passed), **How this was checked** with each run's tally and **Show output**; then **Looks good** / **Comment** / **Inspect the code →**. Screenshots, demos, diagrams, failed runs and runs that passed no check take a proof pane beside the goal. Code puts **Looks good** above the problems and opens cases grouped by test coverage. A recorded test run whose output has a test runner's summary reads as one sentence per side in Plain. Any other run shows, per side, the readable lines it printed of its own, set against what the other side printed for the same case or measure (lines with the same field name before a colon, lines that share a case name and differ in a one-word outcome, or lines that differ only in their numbers), even when that counterpart reads as technical; a longer output keeps up to five of each side's latest own lines. When both outputs are at most five lines, every line shows in order, each as often as it was printed: the lines both printed as quiet context, and a short technical line beside its counterpart. The Plain Summary shows no run; it is read on its goal's page. | `behaviour`, `findings`, `picture`, `tour` |
| Review: problem step | A clickable link back to the problem's parent goal; Code adds the part it lands in, with **Show on the map**. Any second-reader dispute, then severity, title, `impact` and actions. Plain shows an affected case above the actions only when it contradicts what the agent expected, shows proof beside the claim and folds the trust chips and verification notes (not a sentence repeating the chips) into **How do we know this?**, below the actions and **See where this happens in the code →**, alongside **What was it like before?** and **Words explained** where applicable. Code opens **Technical detail** and affected behaviour and shows the trust sentence inline; the verification note, diagram and related goal start closed. | `findings`, linked `behaviour`, `seen` |
| Words used here | Explains terms used in the current view; it is absent when there are no matches. On a Plain problem the disclosure is **Words explained**. | `terms` |
| Review: goal code (Code) | One sidebar: the goal's title and size, then one list of the files its parts touch (size, worst open problem, read check, parts sharing it). With two or more parts a filter shows **All parts** or one part, with `‹`/`›` to step and the part's first sentence. A file opens as a **Diff** in the code pane: every listed part's lines in it once, the parts named above it, their notes and comments folded below; one part shows its own title, note and comment. | `changes` (`title`, `note`, `refs`), `findings` |
| Files by goal (Code) | A sheet over the page (`a`, or from Contents). **In this step** shows the linked line ranges. The current goal opens with its full file list and ranges; other goals start closed. Select a file to peek in place. | (derived from `intents`, including change titles, `mechanical` and `also`, and the captured diff) |
| The rest of the code (Code) | Remaining changes numbered by goal. A goal already showing all its changes has no separate code step. Housekeeping combines its situations and routine edits. | `changes`, `housekeeping` |
| Lines / Proof (Code) | Opens as a **Diff**; **New**, **Original** and **Side by side** are one click away. On a problem, opens at the marked line. Select **Proof** for a cited capture. **More of this file** holds Outline and Whole file; **Also changed in this step** opens the other code blocks in file order, up to 160 lines total. Any remaining locations and their line count are in a closed list. | `refs` and `tour`, from captures made with `patchtour run`, `patchtour attach` and `patchtour demo` |

The `system` model feeds the whole Architecture area and Code's **Where the change
lands** on the Summary, so its names, descriptions, statuses and relations are read by everyone who looks
at where the change lives, not only by engineers.

Put the most important findings first **within each severity**: that is the order a
reviewer sees them in Review. Anchor each finding on the diff line the reader should inspect
first, not just a nearby line: the queue opens the change containing that line and marks it.
Code opens around the mark in its enclosing block when the session has stored text. `b`
flips Original/New, **Side by side** shows both, `w` toggles Whole file, and Diff is always
available. In Plain, **See where this happens in the code →** opens the same lines in Code. Use `x` to open
or close the current screen’s disclosures; preferences carry forward in the review.
These views use the same diff refs
and comment anchors; unchanged context outside the diff has no line comment target.

Architecture opens at the first level that offers a choice: with one changed container, it
opens inside that container. The levels above stay one click away.

## Order of work

1. Capture the change (`patchtour new`) and investigate: read the diff and the code until
   you know what each changed line is for. `new` stores the full text of changed files in
   `code.json`; for an older session with no stored code, run `patchtour code <session>`.
   Binary, oversized, or unavailable files fall back to diff hunks.
2. Write the map's claims: `system` (the C4 model, and which component owns each changed
   file), `intents` (the goals, and for each one its `changes` and `behaviour`) and
   `findings`.
3. Capture the evidence (`patchtour run`, `patchtour attach`, `patchtour demo`) and write the `tour` (see
   Evidence and the tour). If the two versions can also run locally with a simple command
   and seed file, register a live recipe after capturing.
4. **Reconcile**: compare every capture with the rows and findings that concern it; correct
   what the captures contradict and add findings for what you did not intend (see
   Reconcile).
5. Write `title`, `why`, each intent's `title`, `before` and `after`, the `limits`, pictures,
   each finding’s `impact` and the `terms` last, when you know what they must agree with.
6. **Second reader**: give `patchtour brief <session>` to a fresh agent that did not
   write the change or the map. Give it only the brief, not your notes or conversation.
   Skip this step if no fresh agent can record verdicts (see Second-reader verdicts).
7. Run `patchtour check` until it reports no errors.

### Updating a session

After fixes, run `patchtour update <session>` with a complete map. If the rounds archive cannot be read, restore `rounds.json` from a backup of this session. Review the named runs, screenshots and demos against the new round and recapture changed proof. A different run outcome reopens the case. The page shows the printed output but does not compare it. Different screenshot pixels or dimensions, or a change to a demo’s steps or frames, also reopen the case. Refresh `map.json`, keeping goal and finding IDs stable. Remove resolved findings, run `patchtour check <session>` and resume `patchtour wait <session>`.

The totals distinguish known changes from files, goals or problems an older archive could not fully compare. Changes to binary files, file modes, goal claims, behaviour rows or file membership can reopen a checked goal. Changing a dismissed finding’s claim or severity brings it back for review.

## Shape

```json
{
  "title": "Short name of the change",
  "why": "One or two plain sentences: the problem, and what the change does about it.",
  "intents": [
    {
      "id": "parallel",
      "title": "Links are checked in parallel",
      "before": "One link at a time",
      "after": "Up to 8 at once, at most 2 per site",
      "picture": { "type": "structure", "caption": "A runner now sits between the command and the fetcher", "show": ["cli", "runner", "fetch", "web"] },
      "behaviour": [
        {
          "when": "Many links point at the same host",
          "before": "One request at a time",
          "after": "At most 2 requests in flight to that host (`per_host_limit`)",
          "tested": "yes",
          "test": "`test_limits_concurrent_requests_per_host`"
        }
      ],
      "changes": [
        { "id": "runner", "title": "Dedupe, ignore, pool, host semaphores", "note": "An exception in any worker aborts the whole run. Then markdown: more of what to notice in this code.", "refs": ["src/linkcheck/runner.py:1-30", "src/linkcheck/runner.py:36-51"] },
        { "id": "cli", "title": "The command hands the list to the runner", "note": "Results come back in input order, without duplicates.", "refs": ["src/linkcheck/cli.py:41", "src/linkcheck/cli.py@old:30"] },
        { "id": "tests", "title": "Runner tests", "note": "The global limit is not asserted. What else the tests pin and what they do not.", "refs": ["tests/test_runner.py"] }
      ]
    },
    {
      "id": "retry",
      "title": "A failed check is tried again",
      "before": "One request, then reported as broken",
      "after": "Up to 3 requests with short pauses",
      "behaviour": [
        { "when": "A link returns 404", "before": "Reported broken after 1 request", "after": "Reported broken after 3 requests and 1.5 s of backoff", "tested": "no", "finding": "retry-permanent" }
      ],
      "changes": [{ "id": "loop", "title": "Retry loop", "note": "Look at line 66: every error is retried, 404 included.", "refs": ["src/linkcheck/fetch.py:56-73"] }]
    },
    {
      "id": "housekeeping",
      "housekeeping": true,
      "title": "Docs, changelog and version 0.4.0",
      "changes": [{ "id": "version", "title": "Version bump", "mechanical": true, "refs": ["pyproject.toml", "src/linkcheck/__init__.py"] }]
    }
  ],
  "limits": ["It does not tell temporary failures from permanent ones: every failure is retried."],
  "picture": {
    "type": "flow",
    "caption": "What happens to one link now",
    "steps": [
      { "label": "Read the list", "element": "cli" },
      { "label": "Drop duplicates", "element": "runner", "change": "new", "note": "Each link is checked once", "intent": "parallel" },
      { "label": "Ask the site", "element": "fetch", "note": "In parallel, with up to 2 retries", "finding": "retry-permanent", "intent": "retry" },
      { "label": "Write the report", "element": "cli" }
    ]
  },
  "system": {
    "name": "linkcheck",
    "description": "Checks a list of URLs for broken links",
    "people": [{ "id": "user", "name": "Developer or CI job", "description": "Runs linkcheck on a URL list" }],
    "externals": [{ "id": "web", "name": "Web servers", "description": "The sites being checked" }],
    "containers": [
      {
        "id": "app",
        "name": "linkcheck CLI",
        "technology": "Python package",
        "description": "The command-line tool",
        "components": [
          { "id": "cli", "name": "CLI", "description": "Parses flags, wires the other parts", "before": "Parses flags, checks URLs, prints text", "status": "changed", "files": ["src/linkcheck/cli.py"] },
          { "id": "runner", "name": "Runner", "description": "Checks URLs on a thread pool", "status": "added", "files": ["src/linkcheck/runner.py", "tests/test_runner.py"] },
          { "id": "fetch", "name": "Fetcher", "description": "Checks one URL, with retries", "before": "Sends one HEAD request per URL", "status": "changed", "files": ["src/linkcheck/fetch.py"] },
          { "id": "docs", "name": "Docs and packaging", "description": "README, changelog, version", "status": "changed", "files": ["pyproject.toml", "src/linkcheck/__init__.py"] }
        ]
      }
    ],
    "relations": [
      { "from": "user", "to": "cli", "label": "runs", "status": "unchanged" },
      { "from": "cli", "to": "runner", "label": "checks URLs with", "status": "added" },
      { "from": "cli", "to": "fetch", "label": "checks URLs with", "status": "removed" },
      { "from": "runner", "to": "fetch", "label": "checks each URL with", "status": "added" },
      { "from": "fetch", "to": "web", "label": "sends HEAD/GET to", "status": "unchanged" }
    ]
  },
  "findings": [
    {
      "id": "retry-permanent",
      "severity": "medium",
      "title": "404 and other permanent errors are retried",
      "detail": "Markdown: what happens, when, and why it matters.",
      "file": "src/linkcheck/fetch.py",
      "line": 66,
      "verified": "How you checked it. Leave out if you only read the code."
    }
  ]
}
```

Ids use only letters, digits, `.`, `-` and `_`. People, externals, containers and components
share one id space; intents have their own, and change ids are unique within their intent.
Ids become linkable addresses in the review page.

## Intents: the goals of the change

An intent is **one independent goal of the change, in the reader's terms**: something a
reviewer could accept or reject on its own. "Links are checked in parallel" and "A failed
check is tried again" are two intents even when one commit made both. Each gets its own
numbered card on the Summary, its own highlight in Architecture, its own group in Files by
goal, and steps for its behaviour and code.

How to cut a change into intents:

- Ask: *could the author have shipped this goal alone, and would a reviewer judge it
  alone?* If yes, it is an intent.
- Things that only make sense together are **one** intent: a new setting and the code that
  reads it, a migration and the code that needs it, a feature and its tests.
- An intent is **not** a file, a component or a commit. One intent usually touches several
  components (the command-line flag, the module that does the work, its tests), and one
  component is usually touched by several intents.
- Write 1 to 6 intents, ordered by what matters to the reader. A refactor that serves a
  goal belongs to that goal; a refactor that stands alone is its own intent ("The parser is
  split into three modules; behaviour is unchanged").
- Put what serves no goal of its own into at most **one** intent with
  `"housekeeping": true`: version bumps, changelog and docs, import shuffles, formatting,
  lockfiles. It gets no number, no before and after, and one line under the goals on the
  Summary, named **Routine edits** in Plain and **Housekeeping** in Code. In Plain the whole line opens it in Code; in Code that line
  opens to its files and line ranges. Do
  not hide anything a reviewer should judge in it.

Fields:

| Field | Meaning |
| --- | --- |
| `id` | Letters, digits, `.`, `-`, `_`. |
| `title` | The goal as a short plain claim (`Paid invoices stop getting reminders`), at most 70 characters. |
| `before`, `after` | The same fact on both sides, each at most 110 characters (`Reminders went out even after payment` / `Reminders stop when a payment arrives`). Not needed for housekeeping. |
| `picture` | Optional, one diagram that explains this goal (see Diagrams), with a plain `caption`. |
| `show` | Optional tour stop id. Plain accepts a screenshot, demo or run cited by a row of this goal. Code accepts any valid stop, including a diagram. |
| `behaviour` | 0 to 5 rows: what behaves differently because of this goal (see Behaviour). |
| `changes` | The changed lines that serve this goal (see Changes). At least one. |
| `housekeeping` | `true` for the one intent that collects what serves no goal of its own. |

Every changed line of the diff must be shown by some change of some intent. A line may be
shown by two intents when it truly serves both, but prefer cutting finer.

## Changes: the code of an intent

An intent's `changes` cut the lines that serve it into pieces a reviewer can read in a minute
or two. Each change is one idea: a function, a mechanism, the wiring in the command line,
the tests.

- A change may take lines from files of several components. Review labels each change by
  goal, and Architecture shows each file's changes under the goals they serve.
- Split a file across intents by line ranges when its lines serve different goals: the
  command line that gains three flags for three goals gives one line to each.
- `title` names the idea. `note` is markdown telling the reader what to notice in this code:
  the line that matters, what is missing, what it interacts with. Do not narrate the edit.
- **`title` and `note` are read far more often than before.** Architecture shows every
  changed file goal by goal, with each change's `title` and `note` above its lines (in Plain
  the note's first sentence, marked when it reads as code), and a file's card lists the titles of its first two changes.
  Anyone who opens a file from the map reads them, often without having read the goal
  first. Make each title say what the piece of code is for, and each note make sense on
  its own.
- **The first sentence of the `note` is shown alone.** The code step lists each change's
  title and first sentence; the rest of the note and code appear in Code when selected. So the first sentence must
  stand on its own and say what to notice: "A rollback restores the new version, not the
  old one." works, "Read in order:" or "The removed lines above are…" does not. Keep it
  under 160 characters (`check` warns above, and when a non-mechanical change has no note).
- Aim for under about 80 changed lines per change. `check` warns above 150.
- Order changes the way you would walk someone through the goal: the core first, the wiring
  next, the tests last.
- Code that several intents need lives in **one** of them: the one it mainly belongs to.
  Give that change `"also": ["<intent id>", …]` naming the other intents that would break
  or lose something without it: the settings change that also holds the retry defaults, a
  helper two features call, the tests of one feature that another one edits. Files by goal
  shows owned ranges, not files the goal only depends on. Use `also` for real dependencies,
  not for every shared file.
- Mark renames, version bumps, import shuffles, lockfiles and generated files
  `"mechanical": true`. They are shown collapsed.

### refs

A ref selects lines of the captured diff:

| Ref | Selects |
| --- | --- |
| `path/to/file.py` | every change in the file |
| `path/to/file.py#2` | the file's second hunk (`skeleton.json` lists hunks) |
| `path/to/file.py:31-45` | lines 31 to 45 of the new file, including lines removed inside that range |
| `path/to/file.py@old:10-22` | lines 10 to 22 of the old file, for removals |

A new file is a single hunk, so use line ranges to split it across changes. For a deleted
file, `path:10-22` already means old-file lines. `patchtour show <session> <ref>` prints what
a ref selects. When `check` reports uncovered lines, it prints the exact refs to add.

## Behaviour: what a user would notice

An intent's `behaviour` rows say what behaves differently because of this goal, in the
terms of a user or caller. Write 1 to 5 rows for every intent whose code changed, most
important first; `check` warns when an intent changes code and has none. For a pure
refactor, write one row saying behaviour is unchanged and how that is tested.

| Field | Meaning |
| --- | --- |
| `when` | The situation, in the reader's terms: `A link returns 404`. At most 80 characters. |
| `before` | What happened in this situation before. If it could not occur, say why in a few words: `No config files were read`. |
| `after` | What happens now. One short sentence; `check` warns above 160 characters. |
| `tested` | `yes`, `partly` or `no`: is the **new** behaviour pinned by a test, in or outside the diff? |
| `test` | Optional, a few words: the test's name, or what is not covered. |
| `finding` | Optional id of a finding about this behaviour. The row then links to it. |
| `seen` | Optional id of the tour stop that shows this situation running (see Evidence and the tour). The stop must belong to this intent or to none. The row then links to the capture, and the capture lists the row as a claim it is the evidence for. |
| `contradicted` | Optional `true`: the capture this row cites shows something else than `after` claims. Only together with `seen` and `finding` (the finding that says what the capture shows). The page distinguishes “The agent wrote” from “What actually happened”. Set by you, never guessed by the tool (see Reconcile). |

Write rows like table cells, not prose: no "now" or "instead of" in `after`. Write the
situation and both sides so they stand without code; put code names in the change note,
and test names in `test`. Use concrete numbers: “3 attempts, with waits of 0.5 and 1 second”
says more than “retries errors”. Include the
unflattering changes: slower cases, more requests, different defaults, files written by
default. Say `tested: "yes"` only if a test would fail were the behaviour reverted.

Plain shows each case as you wrote it, without code marks and without a bracket that merely points to a line of code (“(line 108)”, “(`app/app.js` line 239)”). It never drops a clause, so a case that reads as code appears whole with *(technical wording)*: write the situation and both sides for someone who does not read code. Under a linked problem, **Now** says *As described above.* if it repeats the problem’s explanation or headline. Write the case’s own outcome when it differs.

## Findings: where to look

Findings are risks and open questions; the page calls them problems. Each problem lives
attached to its goal: the Plain Summary shows a quiet problem count on each goal (and
**Other problems** for any outside a numbered goal), each goal page lists all of its
problems with their `impact` before its other cases, **Contents** nests every problem under
its goal, Code Summary also offers an **All problems** list below the goals, and Architecture
marks the worst finding and their count on each box and lists them under **Problems here**.

- `severity`: `high` (wrong behaviour, data loss, security), `medium` (fragile, surprising,
  untested risky path), `low` (smaller issues worth a look).
- Anchor a finding with `file` and `line`: a line number in the new file (old file for a
  deleted file) that some change shows. The finding then belongs to the intent of that
  change, and to the component that owns the file.
- A finding with no single line names its `"intent": "<id>"` instead, and may also name a
  `"component": "<id>"` to be marked in Architecture. Without either, it belongs to the
  goal whose behaviour row cites it (`"finding": "<id>"`): the first such goal that is not
  housekeeping. A goal's page and Summary card also list a finding one of its rows cites
  when another goal owns it; the finding stays under its owner in Contents and leads back to
  its owner.
- Report what you ran in `verified`. Leave it out when you only read the code, and never
  claim a test or a run that did not happen. A failure you can show running belongs in the
  tour as a captured run (see Evidence and the tour).
- A finding a capture shows carries `"seen": "<stop id>"`: any stop of the tour, of any
  intent. The capture appears beside the finding in Plain and in Proof in Code. Findings you found by comparing
  captures (see Reconcile) always cite one.
- A finding may carry a `diagram` (see Diagrams) when a picture explains it better than a
  paragraph. If it is the finding’s only picture, Plain offers **How it happens
  (diagram)** rather than showing a diagram next to the words.
- List behaviour changes the author may not have intended, not style preferences.

### `impact`: what someone notices

Give each finding one or two plain sentences, up to 220 characters. Say what a user or
operator notices, in the words the people affected use. Use a number when you know it.
Never describe how the code does it. `check` warns if a high or medium finding has no
`impact` and applies the plain-words rules. Plain shows the title and impact, not `detail`;
Code keeps both. The top finding also shows its impact on the Summary. A finding without
`impact` is explained by the first sentence or two of its `detail` instead, and Plain says
it was taken from the technical detail. That text was written for engineers and reads
worse: write the `impact`.

For an invoicing app: “A customer who pays on time can still get a late notice the next
morning. The invoice already shows the payment.” Say that rather than explaining which
part of the program sends the notice.

### `terms`: words used here

Use the optional top-level `terms` list to explain project or trade words that remain in
behaviour rows, details and image captions. Explain each in one plain clause. Use at most 12 entries
and 140 characters per `means`; write the singular (common plurals match too). On detail
screens, the app underlines the first occurrence outside code spans and lists its meaning
under **Words used here** (**Words explained** on a Plain problem). The Summary offers the
same disclosure for just the terms used on that screen, without underlines.

```json
"terms": [
  { "term": "credit note", "means": "a record that reduces what the customer owes" },
  { "term": "payment run", "means": "a group of payments sent together" }
]
```

## Second-reader verdicts

Run `patchtour brief <session>` (or `--json`) after you have written the summary words: a verdict is tied to the words it judged, and rewording a claim afterwards makes it stale. It
prints each finding as `finding:<id>` and each behaviour row as `row:<intent-id>/<number>`
(first row is 1), with the linked code and captured evidence. Findings include `Impact:` and `Severity:`. A finding verdict covers its title, detail, verification, severity, anchor, proof, impact, diagram, attribution and linked behaviour rows. Editing any of these makes the verdict stale. Rows have no anchor of their
own; the brief points to their linked finding and code cited by their capture, when those
exist. The second reader can use `patchtour trees <session>` for surrounding code or to
run a check. Authored diagrams and `verified` text are not captured evidence. If the second
reader notices a new finding, it reports it separately in its response, not as a verdict.

Only the second reader runs `patchtour verdict <session> <ref> <confirmed|disputed|unclear>
"<note>" --claim-hash <hash>`. It records one or two sentences about the evidence; use the
hash from the brief to refuse a verdict when the claim has changed in the meantime. Optional
`--by "<name>"` changes the default label “second reader”. Rechecking the same ref replaces
its verdict. The CLI writes time, label and the claim hash into the separate `verdicts.json`;
never put verdicts in `map.json` or record them on your own claims. The label is not an
identity check: independence depends on using a fresh agent.

Look again at a disputed claim. If the second reader is right, correct or remove the claim;
changed claims show stale verdicts, and removed findings no longer show their verdict. If you
still believe the claim, leave both and let the reviewer decide. `patchtour check` reports
a resolved finding from an archived round as `info` and warns about an unknown reference. A matching earlier check that covered fewer details asks the reviewer to check the problem and the case it affects. It is excluded from the stale count. The command reports counts and warns about stale verdicts; it does not require a second reading. The trust
statement names the proof after “This was seen happening:”, or says “The coding agent
says it checked this, but recorded nothing that shows it.”
The Summary shows the second agent’s tally with its facts in Plain and in the **Tested** card in Code. A dispute appears
above the claim without changing its place in the queue. `patchtour verdict <session> --clear` explicitly removes all verdicts, not claims.

## The words a reader meets first

Write the summary-level fields last: `title`, `why`, each goal’s `title`, `before` and
`after`, each finding’s `title` and `impact`, and `limits`. Write for someone who knows
neither the project nor the trade. Say what the thing is instead of naming it: in an
invoicing app, write “a record that reduces what the customer owes”, not “credit note”.
`check` warns when a summary-level field or a trace step uses a word from your own `terms`.
Use its `means` as a starting point and keep the term for behaviour rows, details,
image captions and code.

- **`title`** names the change in under 60 characters.
- **`why`**: the first two sentences are the Summary's lead; anything after them is behind
  **More**. Lead with what changed and for whom, not with history alone: “Customers who pay
  on time stop getting overdue notices.” Put the reason or a secondary benefit in the second
  sentence.
- **Each goal’s `title`** names the goal on its Summary card, in Architecture's goal
  highlighter and on its review steps. Give each one a distinct, concrete
  outcome the reviewer can judge by itself: “The first reminder waits seven days,” not
  “Improve notifications.” Put the old and new versions of the same fact in `before` and
  `after`; they appear under the title on the Summary. A goal's **Details** can show a
  screenshot, demo or trace linked by one of its own behaviour rows. Use `show` to pick one; runs only appear
  when explicitly chosen, and show a test summary or lines that differ. Code can use the
  goal diagram, too.
- **The top problem’s `impact`** is the other sentence readers see before they click.
  State the trigger and the visible consequence in the first sentence, with a count if
  known: “When a paid invoice is retried, the customer gets a second late notice.” Put
  mechanism, evidence and edge cases in `detail` and the comparison rows, not in a lead-in
  that only makes sense after opening the problem. An attached screenshot or demo frame,
  or the short outcome of a trace, can sit beside it.
- **`limits`** are one to three things the change does **not** do that a reader would
  otherwise assume: what is left out, what still works the old way, what a check does not
  prove. Leave it out if there is nothing of the kind.
- **`picture`** is at most one diagram for the whole change, with a `caption` that says in
  one plain sentence what it shows. Code shows it on the Summary below the goals. Leave it
  out when the summary already says everything, or when the intents' own pictures say it
  better.

Rules for the words (`why`, intent `title`/`before`/`after`, `limits`, picture captions):

- **No code names.** No backticks, function names, flags, file names or config keys:
  `check` refuses backticks and warns about text that reads like code. Say
  “the customer’s payment record”, not `PaymentLedger`.
- **Lead with the effect, not the mechanism.** “A customer who has paid won’t get another
  reminder”, not “the reminder worker reads the ledger before enqueueing a message”.
- **Concrete over abstract.** “The second reminder comes 7 days after the first”, not
  “improved reminder timing”.
- **No hedging inside an intent.** If something is only partly done, say what is done in
  the intent and put the rest into `limits`.

## The system: a C4 model

Model the system as the change left it, plus what the change removed. Use the C4 levels as
they are defined:

- **System**: the software this repository builds. `name` and a one-line `description`.
- **People and externals**: who uses the system, and the other systems it talks to (a
  database, an API, the network). They are never changed by this diff.
- **Containers**: things that are built and run as a unit: an application, a service, a
  CLI, a library, a database the repository owns. A small tool has exactly one. Add
  `technology` in at most 24 characters (`Python package`, `React app`). Do not invent containers to group code.
- **Components**: the units inside a container that a developer on this project would name:
  a module, a class with a clear job, a package. Use 3 to 12 per container. It is rarely a
  single function and rarely "the backend".

Rules for components:

- `name` is plain text of at most about 24 characters. `description` says what it does **now**
  in at most about 45 characters; it is drawn inside the box. Give `before` when a changed
  component's job was different before the change.
- `status` is `added`, `changed`, `removed` or `unchanged`. Include unchanged components when
  the changed ones use them, so the picture makes sense. Containers get their status from
  their components; write `"status": "added"` or `"removed"` on a container only when the
  whole container is new or gone.
- `files` lists the changed files the component owns, as paths or globs (`docs/**`). Use the real file name even when Git quotes it. In a glob, `**/` matches zero or more whole directories, so `**/z.txt` matches `z.txt` and `a/z.txt` but not `fizz.txt`. The
  first component that matches a file owns it, and every changed file needs an owner. Put a
  test file with the component it tests. Docs, packaging and version bumps go into one
  component such as "Docs and packaging".
- A component carries no code and no behaviour: those belong to the intents. The tool
  derives which intents and changes touch each component from the files it owns.

C4 describes software that runs. When the change is to a process instead (a build or
delivery pipeline, a data pipeline, a migration), still model it honestly and give every
file a component, but do not expect the boxes to explain the change. Its understanding
comes from the intents: give each intent that changes the order or the content of the
stages a `flow` picture of the stages, and what is different at each.

Rules for `relations`:

- A relation means **uses at run time**: calls, reads from, sends to. It points from the
  user to what it uses. Never draw one for merely importing a shared type.
- Write relations between components, people and externals. The tool lifts them to the
  container and system levels by itself.
- `label` is a short verb phrase that completes "A ... B", ideally at most 20 characters:
  `loads settings`, `checks URLs with`.
- Mark every relation `added`, `removed` or `unchanged` truthfully. The map and every
  before and after picture are built from these statuses.
- Aim for at most about 1.5 relations per component.

## Diagrams

A diagram can be an intent's `picture`, the whole change's `picture`, a finding's
`diagram`, or a tour stop's `picture`. Choose by what the reader needs to see, and use
none when no kind fits. Give an intent a picture only when it explains that goal better
than its before and after do:

| The change is about | Use |
| --- | --- |
| a process or pipeline: stages in an order, some of them different now | `flow` |
| parts that were added, removed or rewired | `structure` |
| an order of events between parts: one request, a retry, a race | `sequence` |
| fields added, removed or changed in what is stored, sent or configured | `shape` |

**`shape`** compares the fields of one record, answer, table or configuration. Tell the
reader what it is with `of`:

```json
{ "type": "shape", "of": "a saved address", "caption": "What is saved with an address",
  "before": [{ "name": "town", "kind": "Place name", "example": "Bath" }],
  "now": [
    { "name": "city", "was": "town", "kind": "Place name", "example": "Bath" },
    { "name": "country", "kind": "Country name", "example": "United Kingdom", "note": "Used to choose the delivery service." }
  ]
}
```

- Use exact field names, unique on each side. Either side may be empty or left out,
  but include at least one field in total. Names match across sides, unless a field in
  `now` names its old field in `was`. The old field must not also be present in `now` or
  claimed by another field.
- Write `kind` and `example` so someone who does not program understands them. Take
  examples from real data in the repository, such as a seed or test fixture; never
  invent a field. Use a string for the example (`""` for a real empty value), or leave
  it out if no example is recorded.
- `note` explains what a field means or when it is present, in plain words like `caption`.
  The table shows Before and Now when a field's kind or note changes. Different example
  values alone don't make a field changed. More than six unchanged fields are folded.
  A goal's **Details** on the Summary shows only the fields that changed, were added or
  removed, or were renamed.
- Limits in characters: `of` 60, `name` and `was` 64, `kind` 48, `example` 100,
  `caption` and `note` 110.

**`flow`** draws a process as stages in order. It is the easiest picture to read, so prefer
it for the whole change and for an intent that changes a process. It has two forms.

**Before and now** (use this whenever the order or the set of stages changed): two aligned
rows, the process as it was and as it is. Give every stage an `id`; the same `id` in both
rows is the same stage. From the ids the picture works out by itself what is **new** (only
in `now`), **removed** (only in `before`), **moved** (in both, at a different place) and
**changed** (in both, with a `note` in `now`), and lines the two rows up column by column.

```json
{ "type": "flow", "caption": "How a commit reaches production, before and now",
  "before": [
    { "id": "build", "label": "Build the image" },
    { "id": "deploy", "label": "Replace all pods", "approval": true },
    { "id": "migrate", "label": "Migrate", "note": "Inside a new pod, after the rollout" }
  ],
  "now": [
    { "id": "build", "label": "Build the image" },
    { "id": "migrate", "label": "Migrate", "approval": true, "note": "A one-off job before any new pod", "changes": ["job"] },
    { "id": "canary", "label": "Canary", "note": "1 new pod beside the old ones", "changes": ["tracks"] },
    { "id": "gate", "label": "Health gate", "note": "10 checks, 30 s apart", "changes": ["gate"],
      "else": { "label": "Rollback", "note": "Back to the last release", "finding": "rollback-marker", "changes": ["rollback"] } },
    { "id": "deploy", "label": "Full rollout", "note": "The remaining pods", "changes": ["rollout"] }
  ] }
```

- Up to 6 stages per row. Draw the stages a reader needs to follow the process, including
  the ones that did not change: they are what the changed ones are measured against.
- In `before`, a `note` says what the stage did then. In `now`, a `note` says what it does
  now; a stage that is in both rows and has no `note` in `now` is drawn as unchanged.
- `"approval": true` marks a stage a person must approve before it runs.
- `"else"` is what happens when the stage fails: `{ "label", "note" }`, drawn as a branch
  under the stage. It takes `finding` and `changes` like a stage. Use it for the failure
  path a reviewer must check (a rollback, a retry, an abort), not for every error.
- Do not put a removed stage into `now`, or a new one into `before`.

**One row** (`steps`): the process as it is now, when the stages and their order are the
same as before and only what happens inside some of them changed.

```json
{ "type": "flow", "caption": "Where a setting comes from, last one wins", "steps": [
  { "label": "Built-in defaults", "element": "config" },
  { "label": "Settings file", "change": "new", "note": "First one found from the list's folder", "changes": ["discovery"] },
  { "label": "Command-line options", "note": "Win when given", "changes": ["cli"] }
] }
```

For both forms:

- `label` names the stage in two or three words; `note` stays under 80 characters.
- In the one-row form, a stage with a `note` is drawn as changed; use `"change": "new"` for
  a stage that did not exist. A stage with neither is context.
- `changes`: the ids of the changes of this intent that make the stage what it is. The
  reader clicks the stage to open its code in Code. Give every stage the
  change touches its `changes`; `check` refuses an unknown id and warns when no stage of an
  intent's picture names any.
- Optional: `element` (the id to open on the map, used only when the stage leads nowhere
  else), `finding` (a finding at this stage), and `file` + `line` (the line to scroll to;
  without `changes`, the change that shows the line is used).
- On the **whole-change** picture, a stage names its `"intent": "<id>"` instead of
  `changes`: clicking it takes the reader to that goal's review steps. `check` warns when no stage names one.

**`structure`** draws a before and an after picture of the elements in `show` and the
relations between them, from their statuses. Use it only when something in the picture is
added or removed; if every box is merely changed, before and after look the same and
`check` warns. List the 4 to 6 elements that carry the idea.

```json
{ "type": "structure", "caption": "A runner now sits between the CLI and the fetcher", "show": ["cli", "runner", "fetch", "report", "web"] }
```

**`sequence`** draws actors as columns and steps from top to bottom.

```json
{ "type": "sequence", "actors": ["cli", "runner", "fetch", "web"], "steps": [
  { "from": "cli", "to": "runner", "text": "starts the check", "file": "src/linkcheck/cli.py", "line": 41 },
  { "from": "runner", "to": "fetch", "text": "one link", "changes": ["loop"] },
  { "from": "fetch", "to": "web", "text": "request" },
  { "from": "web", "to": "fetch", "text": "404", "reply": true },
  { "at": "fetch", "text": "tries twice more", "finding": "retry-permanent", "changes": ["loop"] }
] }
```

- `actors`: element ids, left to right in the order they first act. To show one element
  twice (two threads of the same component), give each its own actor:
  `{ "id": "a", "element": "runner", "label": "Worker thread A" }`. Use 2 to 4 actors.
- `steps`: either a message `{ "from", "to", "text" }` or something one actor does alone
  `{ "at", "text" }`. Keep `text` to a few words. Use at most 8 steps.
- Optional on a step: `"reply": true` for an answer (drawn dashed), `"alert": true` for the
  step where it goes wrong, `"finding": "<id>"` to hang a finding on it, `"changes"` (as for a
  flow: the changes that implement the step, opened when it is clicked), and `"file"` +
  `"line"` to scroll to the line (without `changes`, the change that shows the line is
  opened). A finding's diagram may name changes of the finding's intent; on the
  whole-change picture a step names its `"intent"`.

## Evidence and the tour

Everything above is your description of the change. The tour shows the reviewer what the
change actually does: the old and the new code, running. **Capture, never type.** The tool
runs the commands and stores the screenshots; you never write output, numbers or images into
`map.json` yourself. A reviewer who does not know the project can then check your claims
instead of trusting them, and see what you did not mention.

### Capturing

Store regular files in the session’s own `media` directory. Linked directories or assets are rejected for reading and by `run`, `attach` and `demo`. Use image takes or text traces throughout a demo group. A malformed capture or incompatible copied take is reported separately so other proof can still be read.

```sh
patchtour trees <session>                      # {"before": ".../trees/before", "after": ".../trees/after"}
patchtour run <session> <id> [--cwd <dir>] [--timeout <s>] [--env K=V ...] [--only before|after] -- <command...>
patchtour attach <session> <id> [--before <image>] [--after <image>] [--label <text>]
patchtour demo <session> <id> --from <dir> [--label <text>]
```

- `trees` builds the two versions under the session directory: `before` from `git archive` of
  the base commit, `after` as a copy with `diff.patch` applied, which is exactly what is
  reviewed, uncommitted work included. It never touches the repository and is idempotent
  (`--fresh` rebuilds). It fails when the patch cannot be applied, for example for binary
  files; then build both versions yourself and use only `attach`.
- `run` runs the same command in both trees, one after the other, and stores what each side
  printed (stdout and stderr in the order they were written, colours stripped, the tree paths
  replaced by `<tree>`, long output cut in the middle), the exit code and the duration in
  `media/<id>.json`. One argument after `--` runs through `sh` (pipes, `;`, `&&`); several
  run as they are. Both sides use the same status style: `ok` for exit zero and
  `exit code N` for a nonzero exit. A nonzero exit is evidence, not a verdict.
  Use `--only after` for a command that exists only in the new code (a new option), and say
  so in the stop. **Print what the reviewer compares**: one line per case or measure, starting
  with the input or case name, the same names and the same measure on both sides
  (`opened page: /query/` / `opened page: /books/query/`, then `row count: 2` / `row count: 1`),
  the decisive measure last, and the unchanged case that bounds the change included. Plain
  pairs lines by that name (`query result: …` pairs only with `query result: …`, never with
  `query duration: …`), and a longer output keeps only the latest lines; `check` warns
  when no line of one side pairs with a line of the other. Start every command from a clean state (delete caches it leaves behind),
  and use local services and fixtures, not the network.
- `attach` stores screenshots you took. Start the app from each tree yourself, with the same
  data, and take the same screen at the same size on both sides. Leave out `--before` for a
  new screen and `--after` for a removed one. Ids like `list@desktop` and `list@phone` are
  one screen at two widths: they form the group `list`, and the reviewer sees both widths
  one at a time with a width switch. `--label` names the width (`Desktop, 1280 wide`).
  `attach` also stores how to show the pair legibly: the page margins both sides share are
  trimmed (one crop for both sides, so they stay comparable), and where both sides have the
  same size, the regions that differ are boxed for "Show what differs". This works for 8-bit
  PNGs; other images are shown untrimmed.

**Record a demo when the change is about what happens after an action**: pressing a button,
submitting a form, or following a flow. Use a screenshot pair when the difference is visible
in a single state. Start the two versions from fresh copies of the same data at the same
viewport. Drive them through the same actions. Keep it to **2 to 7 aligned steps**; capture
one frame **after** each action and say literally what is on screen, without judgement.
Capture the opening state as step 1 so the first action has a frame to point at.

In the import directory, put the captured PNG, JPEG or WebP frames and a `steps.json`:

```json
{
  "id": "delete", "title": "Delete Butter", "viewport": [1280, 800],
  "steps": [
    { "n": 1, "action": "Open the pantry", "pointer": null,
      "before": "before/01.png", "after": "after/01.png",
      "sees_before": "The list has 12 items.", "sees_after": "The list has 12 items." },
    { "n": 2, "action": "Press Delete on the Butter row", "pointer": [1011, 455],
      "before": "before/02.png", "after": "after/02.png",
      "sees_before": "The button reads ‘Really delete?’.", "sees_after": "The list has 11 items and no Butter row." },
    { "n": 3, "action": "Press Really delete?", "pointer": [987, 463],
      "before": "before/03.png", "after": null,
      "sees_before": "The list has 11 items and no Butter row.", "sees_after": "" }
  ]
}
```

- `pointer` is `[x, y]` in viewport pixels from the top left, on the **preceding** frame;
  use `null` for opening a page or an action with no single target. For a shared action,
  give the Now coordinates and optionally `pointer_before` for Before. If only one version
  does the action, `pointer` is on that version. Do not copy a target onto the other version.
- Use `null` and an empty `sees_*` on the side that has no such action. Do not duplicate
  the previous frame: the filmstrip leaves that cell empty and explains why. In the
  full-frame player, the preceding frame is held and dimmed if one exists. Import records
  the real image dimensions if they differ from the viewport.
- Optionally put one `before.webm` or `before.mp4` and one `after.webm` or `after.mp4` in that
  directory. Record the same scenario in real time; the videos are not step-synchronised.
  Static exports always include the frames. Recordings are left out if they would bring
  the finished HTML over 8 MiB.
- The import command's id is the one the tour uses. Re-importing the same id replaces the
  take; use `delete@phone` for a second width of `delete`, optionally with `--label Phone`.

**Read a demo as a filmstrip.** Each numbered action has Before and Now cuts, with the
literal observation beneath each frame. They align in columns when there is room; otherwise
steps are rows, with the sides stacked on a narrow screen. Import uses the pointer and
changes from the preceding PNG on the same side to choose a cut, keeping the view fixed when
the regions are close. Other image formats use the pointer when present. The filmstrip
crops rather than shrinking below capture viewport scale. A numbered ring on a preceding
frame marks where that action happens if the known pointer fits in the cut. Select a frame
(or focus it and press Enter) for the player at that result; use Left/Right there to step
through actions and results. Static exports use the same embedded frames for both views.

**Point at the change.** A goal's **Details** on the Summary shows one picture. The tool starts the cut where the old and the new
screen first differ. When that is not the part that shows the change (a new screen has
nothing to compare with), say where to look: `patchtour attach <session> <id> --look
x,y,width,height`, in pixels of the Now image, on an attachment that already exists.
Set `"show": "<tour stop id>"` on the goal to pick the capture a newcomer should see
first. In Plain it must come from that goal’s own behaviour rows, and a recorded run
must be explicitly selected this way. Pick what shows the goal working (for example, an
invoice with its revised total), not a failure that belongs to a finding. Without `show`,
put the row with the best screenshot or demo first among rows with `seen`. Code also
honours a diagram chosen with `show`.

What to capture:

- **For every screen whose files the diff touches**, before and after, with realistic data,
  at a desktop width (1280) and a phone width (390). Capture each new screen and each
  changed state too: a dialog open, the empty state, the error state.
- **Every control on such a screen, used once on both sides**: start each side from fresh
  data, use the control once (a button, a form, a menu, a tab, a filter) and capture the
  state right after it, `export-click@desktop` and `export-click@phone`. Do this whether or
  not you believe the control changed: a control whose own code you never touched can still
  behave differently once the code around it moved, and it looks the same until someone
  uses it.
- **For behaviour without a screen**, run the same command on both sides for the main
  scenario, and once for each failure the map mentions (a finding, a behaviour row with a
  slower or worse case). If a failure does not reproduce in a few attempts, say so in the
  finding; do not stage it.
- **Do not select only flattering captures.** `check` warns about every capture that no stop
  shows; delete one only if it was a mistake, not because it looks bad.

### Try both versions: the live recipe

After capturing, register a live recipe whenever both versions can start locally with one
command and seeded data. For example:

```sh
patchtour live <session> --start 'node server.js --port {port} --data {data}' \
  --data data/seed.json --ready / --label 'Pantry'
```

- Use `{port}` and bind to `127.0.0.1`. Use `{data}` as an unquoted shell argument with
  `--data`: the file is relative to the root of the **Now** tree, and each start copies it
  separately for each side. Choose a seed both versions understand. **Start over** starts
  both with fresh copies. Keep all writable app state in those copies if possible.
- Prefer one foreground command per side, with no external services, production accounts,
  or command that opens a browser. Use `--before-start` only if Before needs a different
  command, `--cwd` for a subdirectory inside each tree, and `--ready` for an HTTP path
  that returns success or a redirect when ready (default `/`).
- Registration tries both versions and stops them. `--no-test` saves without running them;
  use it only when you have checked the recipe separately. `patchtour check` reports whether
  a recipe is registered. No recipe is needed for a review without a local app.
- Only run recipes and trees you trust: these commands run as your user, not in an OS
  sandbox. The preview is for synthetic data. Security policies that forbid the bridge,
  controls that need real browser gestures, and changes in labels or structure can prevent
  mirroring. What each version displays is the result to trust, not the mirror status.

A live workspace complements a demo, not replaces it. A demo is proof of an outcome that
stays with the review, including static exports. The live workspace is for the reviewer’s
own questions; its recorded steps are a checklist, never automatic playback.

### Traces: step-by-step proof for code without a screen

Use a trace when the order or outcome of events matters in a script, batch job, pipeline
or background worker. Run the old and new code with the same starting data and inputs.
Use local stand-ins for external services that **keep state as the real services would**:
for example, an invoicing app's reminder job can send to a test outbox that saves messages
and exposes what was actually queued. Say in the tour stop what is faked and what the
replay does not cover.

Capture the commands and their actual output on both sides; **never type or reconstruct
the output**. Align steps by event, not by line number or timestamp. If an event moved,
make that clear in the observations and keep the transcripts in original order. Write
`action`, `sees_before` and `sees_after` in the words of someone who uses or operates the
app. Describe what happened without judgement and keep useful counts. Leave tool names,
flags, exit codes and version tags in the recorded lines unless the reader needs one to
tell two things apart. Do not use backticks or code-shaped names. Import prints a note
and `check` warns if a sentence reads like code or uses a word from your `terms` list.

End with what the job reported and what people were left with: what is running, what
changed or was left behind. Read the final state from the stand-ins; do not infer it from
a success message. For example: “1 reminder for a paid invoice is still waiting to be
sent; the job reports success.” Use the same words on both sides for the same outcome;
when they differ, lead with the difference. An identical last row appears once in Plain,
under **Same as before:**.

Three things a first reader stumbles over, in traces and demos alike:

- **The title names the situation**, as a noun phrase: “Sending reminders for overdue
  invoices”, not an instruction (“Read what the outbox saved”) and not a step.
- **One name for one thing.** If the first sentence says “reminders waiting to be sent”,
  every later sentence and the finding say exactly that, not “queued messages” or “pending
  mail”. A reader takes a new word for a new thing.
- **Only steps the people affected would recognise.** Starting and stopping your stand-ins,
  restoring data, waiting for a page: leave them in the transcript and out of the steps. A
  step is an event in the story or it is not a step.

Import with `patchtour demo <session> invoice-reminders --from <dir>`. In `steps.json`,
use the usual `id`, `title` and at least two ordered steps (`n`, `action`, `sees_before`,
`sees_after`), with **`before_text` and `after_text`** instead of image paths. Each is a
string of captured lines, or `null` if the event did not happen on that side (leave its
observation empty). Do not mix image and text frames, and omit the viewport and pointers.
The tool keeps whitespace and marks cuts when it caps an excerpt at 12 lines and 400
characters per line. Put the optional complete `before.log` and `after.log` alongside
`steps.json`; Code can open either full transcript. Tour stops use `demo` and claims
cite them with `seen`, just as with image demos. Use a goal's `show` to pick the trace
that opens from its panel.

### The tour

`tour` is an optional, ordered list of stops. Each stop shows exactly one thing:

```json
"tour": [
  { "id": "same-list", "title": "The project's link list, before and now", "intent": "cache",
    "run": "check-list",
    "say": "The same eight links, checked against a local test site. Before, the report lists three broken links; now the run stops with an error from the cache and prints no report at all.",
    "changes": ["cache/store", "cache/runner"] },
  { "id": "one-link", "title": "What happens to one link now", "picture": "change",
    "say": "Each link is now checked once, looked up in the cache and asked up to three times before the report is written." },
  { "id": "html-report", "title": "The new HTML report", "intent": "formats", "shots": "report",
    "say": "A new screen, so there is no before. Look at the error column, where the busy site's status text arrives as a working link.",
    "refs": ["src/linkcheck/renderers.py:60-72"] }
]
```

| Field | Meaning |
| --- | --- |
| `id` | Letters, digits, `.`, `-`, `_`. Linkable capture address `#/tour/<id>`. |
| `title` | What the stop shows, in plain words, at most 60 characters. |
| `say` | One or two plain sentences: what to look at, and why it matters. At most 240 characters. |
| `intent` | Optional: the goal the stop belongs to. An uncited stop appears on that goal's behaviour step. |
| `run` | The id of a captured run. |
| `shots` | The id of a screenshot (`list@phone`) or of a group (`list`, all its widths). |
| `demo` | The id of an imported demo (`delete@phone`) or of a group (`delete`, all its widths). |
| `picture` | A diagram (see Diagrams), `"change"` for the whole-change picture, or an intent id for that intent's picture. |
| `changes` | Optional: the code behind the stop, as change ids (`"<intent>/<change>"`, or `"<change>"` of the stop's intent). |
| `refs` | Optional: the code behind the stop as refs into the diff; they lead to the changes that show those lines. |

Give a stop exactly one of `run`, `shots`, `demo` and `picture`. "The code behind this" opens the
linked code in the Lines pane.

Rules for the tour:

- **3 to 10 stops, ordered as a walkthrough a newcomer can follow**: the main scenario
  first, then each goal, then the failures. Each cited stop appears alongside its claim;
  uncited stops stay available on the relevant behaviour step. A whole-change picture can
  also be a stop (`"picture": "change"`).
- **A stop says what to look at; it does not argue.** "Look at the exit code and the last
  line" helps; "this shows the change works well" does not. The reviewer judges.
- `title` and `say` follow the rules for the words a reader meets first: no code names,
  no backticks, concrete numbers.
- Say what is staged: a local test site, a fault you injected, a command that only exists on
  one side.

### Claims and their evidence

A reviewer checks a behaviour row by looking at the capture that shows it. **Give every
behaviour row whose situation a stop shows `"seen": "<stop id>"`.** Link by situation: the
row "A customer has no country set" cites the stop that shows such a customer, whatever the
capture shows happening to them. A stop may be cited by several rows, a row cites one stop.

### Reconcile

When the evidence is captured, look at every capture next to the rows and findings that
concern it (the rows that cite it, and every row and finding about the same screen or
command) and ask: **is this what I claimed, and is anything here that I did not intend?**
Read each row's *now* and find it in the picture or the output: the badge, the order, the
message, the exit code, the last line. Then compare before and after side by side, at both
widths, for what no row mentions. **Reconcile demos frame by frame:** compare what each
version shows after every action and check for steps that are added, skipped or reordered.
For traces, compare the recorded final states against both the linked behaviour rows and
findings: for example, check what the invoice reminder outbox held, not just whether the
job reported success.

- **A capture that contradicts a behaviour row means the code or the row is wrong.** Do not
  fix the code at this point; the reviewer decides. Correct the row to say what the capture
  shows, mark its `tested` honestly (a test that passes while the capture shows otherwise
  does not pin the behaviour), and add a finding with `"seen": "<stop id>"` that says what
  was claimed, what the capture shows and which code makes it so. Link the row to the
  finding with `"finding"`.
- If the row states what the goal requires (the rule the change was written to follow, which
  its tests, comments or docs state too), you may keep its words and set
  `"contradicted": true` with `seen` and `finding` instead: the page contrasts “The agent
  wrote” with “What actually happened”. Never leave a claim that its capture contradicts
  unmarked.
- **A difference between before and after that no row mentions** (a control that behaves
  differently, a layout that no longer fits a width, a message that changed) becomes a row
  if you intended it, or a finding citing the capture if you did not. An unintended
  difference a user would notice also gets a row that links that finding.

Findings discovered this way are the most valuable part of the review: nobody finds them by
reading the code. A tour with no finding that cites a capture is suspicious only if the
captures were never compared.

```json
"behaviour": [
  { "when": "A customer has no country set", "before": "No tax line on the invoice",
    "after": "No tax line; the total equals the net amount", "tested": "partly",
    "test": "The tests leave the country out; the form stores an empty string", "seen": "invoice-view",
    "finding": "blank-country-taxed", "contradicted": true },
  { "when": "Export is clicked on the invoice list", "before": "A file was downloaded; the list stayed",
    "after": "The file opens in the same tab; the list is gone until Back", "tested": "no",
    "seen": "export-click", "finding": "export-replaces-page" }
],
"findings": [
  { "id": "export-replaces-page", "severity": "medium", "seen": "export-click",
    "title": "Export now replaces the page with the file",
    "detail": "Before, the click downloaded the file and left the list in place; the capture shows the raw file where the list was.",
    "file": "public/js/list.js", "line": 87 }
]
```

## Markdown

A change's `note` and a finding's `detail` and `verified` accept paragraphs, lists,
`inline code`, **bold**, *italic*, links and fenced code blocks. Use fenced blocks only for examples that
are not in the diff, such as a failing input or a possible fix. Names, descriptions,
relation labels and everything the summary shows are plain text.

## Writing rules

- Say what the code does and what changed in behaviour. Do not narrate the edit ("added a
  function that...").
- In notes and findings, name things the way the code names them, in backticks. In `why`,
  intent titles, before and after, limits and captions, use no code names at all.
- Do not repeat an intent's behaviour rows in its change notes.
- A note may point at another intent by its number ("the sleep holds the host slot, see
  goal 1"), but each intent's claims must make sense on their own.
- Check every claim against `diff.patch` and the surrounding code before you write it.
