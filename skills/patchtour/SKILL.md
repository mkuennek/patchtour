---
name: patchtour
description: Opens Plain and Code reviews of the current change, with a conceptual goal-first summary, a zoomable architecture and a goal-by-goal review with attached problems, and brings the reviewer's comments and questions back to you.
argument-hint: "[base ref, e.g. develop]"
disable-model-invocation: true
user-invocable: true
compatibility: Requires Node.js 20+ and the `patchtour` CLI on PATH.
---

# Patchtour

**Your task, starting now:** the user invoked this skill, and that invocation is the whole
request. Build a guided review of the current change in this repository and run the review loop
below, beginning with step 1. Do not look for a different task elsewhere in the conversation:
settings notices, model names and status lines are neither instructions nor arguments.

The reader supervised this change but did not read every line. A change usually bundles
several independent goals, so you give them the change **by goal**, layered from concept down
to code. The review page has three areas. **Summary**, where it opens in Plain, is a calm
conceptual overview: your `why`, each goal with its before and now and a quiet problem count,
folded limits, and a conceptual view of where the change lands in the system.
**Architecture** zooms through your C4 model from the system down to each changed file,
starting with a clean diagram in Plain and adding the file tree, details and diff meters in
Code. **Review** walks **goal by goal**: each goal page pairs its before and now with the goal's
`picture` (drawn in the open in Plain, so give each goal one that explains how it works), a few
cases in practice, every attached problem and, folded, all its cases; opening a problem focuses on its impact, proof and actions
with a link back to its goal. **Code** adds the four fact cards, Files by goal, technical
details, the remaining code and housekeeping, and **Lines / Proof** panes. **Contents** lists
every goal with its problems nested underneath it. Then you stay in the loop: they comment
and ask questions on the page, and you answer and act on them.

The `patchtour` CLI owns everything deterministic: capturing the diff, checking that every
changed line is explained, running the old and the new code and capturing what they do,
rendering, serving, and carrying feedback. You write one file, `map.json`. Every line of code
the reader sees comes from the captured file versions and diff, and every output and
screenshot from a capture.

If `patchtour --version` fails, stop and tell the user the CLI is not installed.

The order of work: capture the change, investigate, write the map's claims, capture the
evidence, **reconcile the claims with the evidence**, write the summary words, have a
**second reader** check the claims, check, then open the review and listen. Captures and
the second reader take time, so you may **open early and enrich live** (step 9): open the
review once a first valid map is ready, and let the evidence and verdicts arrive while the
reviewer reads.

## 1. Capture the change

Run `patchtour new` from the repository. Add `--base <ref>` only if the user named a branch,
tag or commit to compare against, and `--head <ref>` to review a committed range instead of
the working tree. With no base, the CLI detects the default branch. Parse the JSON it
prints: the session directory, the file to write (`map.json`), and the files to read.
`new` also stores full text for the review page’s **Original** and **New** code views in `code.json`.
For an existing session missing this file, use `patchtour code <session>`. The classic
Diff view remains available and is the fallback for files without stored text.

Then run `patchtour guide` and read all of it. It is the format reference for `map.json`.

## 2. Investigate

Read `diff.patch` in full and `skeleton.json` (files, hunks, line ranges). Then read the code
around the change: the touched files, their callers, the tests, and how the system behaved
before. Your memory of writing the change supplies intent. The diff supplies facts. Check
every claim you plan to make against the diff and the code.

You are done investigating when you can say, in one sentence each:

- what the change is for, and which independent goals it bundles
- for every changed line, which of those goals it serves
- what the system is, who uses it, and which containers and components it is made of
- which components are new, changed or removed, and who uses whom at run time
- what a user or caller would notice for each goal, including the slower or surprising
  cases, and which of those behaviours a test pins
- where a careful reviewer would stop, and why

If you can run something cheaply to confirm a suspected problem, do it in a temporary
directory and never in the user's working tree. Report what you ran in the finding's
`verified` field.

## 3. Write the map's claims

Write these parts of `map.json` now, in this order. The guide has the rules for each field.

1. **`system`**: the C4 model. The system, the people and external systems around it, its
   containers, their components, and the relations between them. Give every changed file to
   a component. Components carry no code: only `id`, `name`, `description`, `before`,
   `status` and `files`. This model is the whole Architecture area and the summary's
   **Where the change lands** in Code, so name parts the way a newcomer would understand them.
2. **`intents`**: cut the change into its goals, then give each one its `changes` (the
   lines that serve it, cut into readable pieces with a note on what to notice) and its
   `behaviour` rows (what behaves differently, and whether a test pins it). In a review
   step the reader sees each change first as a closed row with its title and the **first
   sentence of its note**, and opens the code only when that sentence makes them want to:
   write it so it stands alone and says what to notice ("Every error is retried, 404
   included."), in under 160 characters. Architecture shows every changed file with each
   change's title and note above its lines, often to a reader who has not read the goal
   yet. Lines of one file
   often serve several goals: split the file by line ranges. Put version bumps, changelog,
   import shuffles and the like into one intent marked `"housekeeping": true`.
3. **`findings`**: the risks, anchored to lines; a finding is shown on the intent whose
   change shows its line. Review orders findings by severity, then in the order you write
   them. Anchor each finding on the exact diff line the reviewer should see first.

Write the summary words (`title`, `why`, each goal’s `title`, `before` and `after`, each
finding’s `title` and `impact`, and `limits`) in step 6: the captures may still change what
you say.

What decides whether the review helps:

- **An intent is a goal a reviewer could accept or reject on its own.** Not a file, not a
  component, not a commit. Things that only make sense together (a setting and the code that
  reads it, a feature and its tests) are one intent. Write 1 to 6, ordered by what matters
  to the reader. Each intent's claims should stand on their own.
- **The model is the project's own.** Name components the way the project does and keep C4's
  levels honest: a container is something built and run as a unit, and a small tool has one.
- **Every changed line belongs to the goal it serves.** Use `patchtour show <session> <ref>`
  to see exactly which lines a ref selects before you assign it; a range also pulls in the
  lines removed just before its first line.
- **Statuses are true.** Every component and relation is `added`, `changed`, `removed` or
  `unchanged`, and the pictures are drawn from that.
- **A goal's `after` names what a reviewer must not miss.** When a goal has a side effect
  that matters for accepting it, say it there in one sentence ("A block assignment now writes
  into an ordinary dictionary"), not only in a row or a note. When a claim holds only in one
  mode or for one entry point, name the mode and the affected API or option in the row
  (search, not `--files`; the `ascii_upcase` and `ascii_downcase` filters), so it does not
  read as true everywhere.
- **Behaviour rows are concrete and honest.** Numbers, the unflattering cases, and
  `tested: "yes"` only if reverting the behaviour would make a test fail. Plain shows each
  row as you wrote it, leaving out only a bracket that points to a line of code, so write
  the situation and both sides without code: a row that reads as code appears whole,
  marked *(technical wording)*.

## 4. Capture the evidence

Everything you have written so far is your description of the change. Now run the old and
the new code and capture what they do. **Capture, never type**: the CLI runs the commands
and stores the screenshots; you never write output, timings or images into `map.json`.

1. `patchtour trees <session>` builds the code before and after the change under the
   session directory and prints both paths. Nothing is written into the repository.
2. `patchtour run <session> <id> [--cwd <dir>] [--env K=V ...] [--only before|after] -- <command>`
   runs the same command in both trees and stores output, exit code and duration. A failing
   command is a valid capture. Start from a clean state, and use local services and
   fixtures instead of the network.
3. For screens, start the app from each tree yourself, with the same data on both sides,
   take the screenshots, and store them with
   `patchtour attach <session> <screen>@desktop --before <png> --after <png> --label "Desktop, 1280 wide"`
   (and `<screen>@phone`). A new screen has no `--before`, a removed one no `--after`.
4. **When the change is what happens after an action** (a button, a form, a flow), record a
   demo instead of a screenshot pair. Drive both versions through the same actions from
   fresh copies of the same data at the same viewport. Keep it to **2 to 7 steps**, with an
   opening frame and one captured frame after each action. In `steps.json`, write the
   action and a literal `sees_before` and `sees_after` in the user's words, without
   judgement. Include the `[x, y]` pointer coordinates on the preceding frame (or `null`).
   For a shared action use the Now coordinates and optionally `pointer_before` for Before.
   For a missing action on one side use a null frame and no description. See the guide
   for the full format.
   Import with `patchtour demo <session> <id> --from <dir>`; use `<id>@phone` for the
   phone width. You can include one real-time recording per side, but capture the frames too.

What to capture:

- **Every screen whose files the diff touches**: before and after, at 1280 and at 390 wide,
  with realistic data. Also each new screen, and each changed state: a dialog open, the
  empty state, the error state, the message after an action.
- **Every control on such a screen, used once on both sides.** Start each side from fresh
  data, use the control once (press the button, submit the form, open the menu, switch the
  tab, type into the filter) and capture the state right after it. Do this **whether or not
  you believe the control changed**. A control you did not mean to change is exactly where
  a change goes unnoticed: it looks the same until someone uses it.
- **Behaviour without a screen**: the main scenario on both sides, and each failure the map
  mentions (a finding, a row with a slower or worse case). Try to make each failure happen.
  If one does not reproduce in a few attempts, say so in the finding; never stage or fake it.
- **Print what the reviewer compares.** A probe prints one line per case or measure, starting
  with the input or case name, with the same names and measures on both sides
  (`opened page: /query/` and `row count: 2` before, `opened page: /books/query/` and
  `row count: 1` now), the decisive measure last. Plain sets lines with the same field name
  side by side and keeps only the latest lines of a longer output: a bare `row count: 1` reads
  as data loss when the line that explains it is missing. Include the unchanged case that bounds
  the change (`ordinary dictionary: still fails`). Label each side's printed text by its
  source (`own help text`, `re-translated by the framework`) rather than printing values a
  newcomer cannot place. `check` warns when no line of one side pairs with the other.
- **All of it, not only the flattering part.** `check` warns about any capture no stop shows.

Then write `tour`: **3 to 10 stops, ordered as a walkthrough a newcomer can follow**, each
showing one capture (`run`, `shots` or `demo`) or a picture, with a plain `title`, a `say` of one or
two sentences, its `intent`, and the `changes` or `refs` behind it. **A stop says what to
look at; it does not argue.** Cited stops show beside the claim; an uncited stop appears on
its goal's behaviour step. You can also make the whole-change picture a stop of its own.
Say what you staged (a local test site, an injected fault, a command that exists on one side
only). Give each behaviour row whose situation a stop shows `"seen": "<stop id>"` (a stop of
the same intent or of none). The guide has the format.

### Register a live recipe after capturing

Whenever both versions can start locally with one command and seeded data, register a
recipe so the reviewer can **Try both versions**:

```sh
patchtour live <session> --start 'node server.js --port {port} --data {data}' \
  --data data/seed.json --label 'Pantry'
```

Use a loopback-only foreground command (no external services or command that opens a
browser), with `{port}` and an unquoted `{data}` argument. The seed is relative to the
Now tree’s root and must work in both versions. Each side gets its own fresh copy at
start and on **Start over**. Use `--before-start` for a different old command, `--cwd`
for a subdirectory in both trees, and `--ready` for a readiness path other than `/`.
The CLI starts both once to check the recipe, then stops them. Run only trusted code
with disposable local data.

Do not replace captured demos with the live recipe. A demo is evidence that stays with
the review; live comparison lets the reviewer answer their own questions.

### Traces: step-by-step proof for code without a screen

For a script, batch job, pipeline or background worker, run both versions with the same
inputs and starting data against local stand-ins that keep state like the real services.
For example, run an invoicing app’s reminder job with a test outbox that stores queued
messages. Say what is faked and what the replay does not exercise in the tour stop.
Record the commands issued and their actual output; never type it. Align excerpts by
**event**, not by line number. Write `action` and one literal sentence per side in the
words of someone who uses or operates the app, without judgement. Keep useful numbers.
Leave tool names, flags, exit codes and version tags in the recorded lines unless a
reader needs one to tell two things apart. Import prints a note and `check` warns about
backticks, code-shaped words and words from your own `terms` list in these fields.

End with what is running, what was left behind and what the job reported. Read the final
state from the stand-ins rather than assuming it from the job status. For example: “1
reminder for a paid invoice is still waiting to be sent; the job reports success.” Use
the same words if the two sides end the same way; otherwise lead with what differs.

Use `steps.json` with `before_text` and `after_text` strings instead of image paths;
use `null` if the event did not happen on that side. Keep at least two steps and put
optional complete `before.log` and `after.log` files alongside them. Import with
`patchtour demo <session> invoice-reminders --from <dir>` and cite the `demo` stop as
usual. The guide covers the format and excerpt limits.

## 5. Reconcile

Now look at every capture next to the rows and findings that concern it (the rows that cite
it, and every row and finding about the same screen or command) and ask two questions:

1. **Is this what I claimed?** Read each row's *now* and find it in the capture: the badge,
   the order, the message, the count, the exit code, the last line.
2. **Is anything here that I did not intend?** Compare before and after side by side, at
   both widths: a control that behaves differently, a step that is gone, a layout that no
   longer fits a width, a message, an order or a number that changed. For demos, reconcile
   frame by frame after each action; check for actions that only one side takes. For
   traces, compare the final state read from the stand-ins with every row and finding
   that cites the trace. A successful job can still leave the wrong messages in the outbox.

Then act on what you see:

- **A capture that contradicts a behaviour row means the code or the row is wrong.** Do not
  fix the code at this point: the reviewer decides that. **Correct the row to say what the
  capture shows, mark its `tested` honestly, and add a finding that cites the capture.** A
  test that passes while the capture shows otherwise does not pin this behaviour: write
  `partly` or `no`, and say in `test` what the tests miss. The finding carries
  `"seen": "<stop id>"` (any stop of the tour) and says what was claimed, what the capture
  shows and which code makes it so; the row links it with `"finding"`.
- **If the row states what the goal requires** (the rule the change was written to follow,
  which its tests, comments or docs state too), you may keep its words and mark it
  `"contradicted": true` instead of rewriting it, together with `"seen"` and `"finding"`.
  The page distinguishes “The agent wrote” from “What actually happened”, so nobody reads
  the contradicted claim as fact. Either way, never leave a claim that its capture contradicts unmarked.
- **A difference between before and after that no row mentions** becomes a row if you
  intended it, or a finding citing the capture if you did not. An unintended difference a
  user would notice also gets a row that says what happens now and links that finding, so
  the table of what behaves differently stays complete.
- **Say what the capture shows, not why it might be fine.** The reviewer judges.

Findings discovered this way are **the most valuable part of the review**: they are what
neither you nor the reviewer would have found by reading the code. A finding that cites a
capture shows it beside the claim, with the marked line alongside in Code when both fit.

A tour with no finding that cites a capture is suspicious only if the captures were never
compared. If you compared every capture and everything matched, there is nothing to add. If
you did not compare them, this step is not done.

## 6. Write the summary words

Write **`title`, `why`, each goal’s `title`, `before` and `after`, each finding’s `title`
and `impact`, and `limits`** now, when you know what the captures showed and before the
second reader judges them.

- **Write for someone who knows neither the project nor the trade.** Say what the thing
  is instead of naming it: in an invoicing app, “a group of payments sent together”, not
  “payment run”. Use no code names; give the effect before the mechanism and numbers
  instead of adjectives. If the reader would need a definition to understand it, rewrite it.
- **For `impact`, say what someone notices.** In one or two plain sentences (220 characters
  at most), use the affected person's words and a number where one exists, never code names
  or how the code does it. In an invoicing app: “The second reminder arrives the same morning
  as the first, even for customers who have already paid.” Put mechanisms in `detail`.
- **Use `terms` for words that remain in behaviour rows, details and image captions.**
  Give up to 12 words or phrases a one-clause `means` (140 characters at most). `check`
  warns about terms in summary fields and trace steps: use the meaning there instead.
  For example:
  `{ "term": "credit note", "means": "a record that reduces what the customer owes" }`.
- **Everything in it must be true after the reconciliation.** A before or after that a
  capture contradicted is rewritten too.
- **Choose the capture a newcomer should see first.** Set `"show": "<tour stop id>"` on a
  goal to pick a capture linked by one of its own behaviour rows. Pick what shows the goal
  working, not a failure that belongs on a finding. Without `show`, Plain picks the first
  usable screenshot or demo linked by `seen` from that goal’s rows, or shows Before and Now
  in words alone. With a trace, the goal keeps its own Before and Now; **See it step by
  step** opens the trace. A recorded run needs an explicit `show`. Code can also show diagrams:
  use a `flow` for processes, `structure` when parts were added or removed, and `sequence`
  for an order of events. At most one diagram for the whole change.
- **Show what the data looks like.** Use a `shape` picture when a change adds, removes or
  changes fields in what is stored, sent or configured. Match exact names before and now
  (use `was` for a rename). Write `kind` and `example` so someone who does not program
  understands the field. Take examples from real repository data, such as seeds or test
  fixtures; never invent a field. Use a plain `note` to explain what the field means or
  when it is present. The summary shows only the fields that changed.
- **A process change gets a before and a now row.** When the change adds, removes or
  reorders the stages of a process (a pipeline, a request's path, a lifecycle), draw the
  `flow` with `before` and `now`: the same `id` marks the same stage, and the picture shows
  what is new, gone, moved or changed. Mark approvals and the failure branch that matters.
- **A picture is the way into the code.** Give every step of an intent's `flow` or
  `sequence` that the change touches its `"changes"`: the ids of the changes that make the
  step what it is. Clicking the step opens its code in the Lines pane. Give each step of the
  whole-change picture its `"intent"`: clicking it takes the reviewer to that goal.

## 7. Second reader

Run `patchtour brief <session>` and give its output, and nothing else, to a fresh agent
that did not write the change or the map. Use a subagent without inherited conversation,
a new session of the same tool, or another model, whichever your harness offers. Do not
send `map.json`, your reasoning, or the authoring conversation. The brief tells the
reader how to inspect the cited captures and code and how to record its verdicts with
`patchtour verdict`. **Never write verdicts yourself.** If you cannot launch a fresh
agent that can record them, skip this step. The summary will say nobody else checked the claims,
and every goal will say so beside its decision. A reader that checks only some claims is
reported with its real scope ("checked 6 of its 20 claims"), so ask it to check every claim.

For example, in `pi`, with `session` set to the absolute path printed by `patchtour new`:

```sh
brief_dir=$(mktemp -d)
patchtour brief "$session" > "$brief_dir/brief.md" &&
  (cd "$brief_dir" && pi --print --no-session --no-context-files --no-extensions --no-mcp --no-skills --no-prompt-templates --tools read,bash @brief.md)
```

Wait for the second reader to finish, then read its verdicts in the session’s
`verdicts.json`. For each **disputed** claim, look again. If the second reader is right,
correct or remove the claim; its verdict will go stale or disappear, as it should. If you
still believe the claim, leave both as they are and let the reviewer decide. Never argue
with the verdict in the map.

The second reader judges the words the reviewer will see, so it comes after them: a claim reworded later makes its verdict stale.

## 8. Check

Run `patchtour check <session>`. Fix every error and re-run until it exits 0. Read the
warnings and fix the ones that point at a real problem, such as an oversized change, an
intent that changes code without behaviour rows, a finding that belongs to no intent, a
capture that no stop of the tour shows, or a contradicted row whose finding cites no capture.
Verdict counts are informational; stale verdicts warn the reviewer that the claim changed.
A verdict on a finding resolved since an archived round is `info`. Investigate warnings for unknown references. If an earlier check covered fewer details, check the problem and the case it affects before recording a new reading.
Do not clear them to quiet a warning.

## 9. Open and listen

### Open early, enrich live

You do not have to finish steps 4 to 7 before the reviewer can start. Once `map.json` has
its claims and first summary words and `patchtour check <session>` exits 0, open the review
in the background and say what is still coming:

```sh
patchtour open <session> --no-wait --enriching captures,second-agent
```

The page shows a quiet status line (“Recording screenshots and demos…”, “Checking claims
with a second agent…”) with **Updates arrive live — you can read and comment now.** Then
capture, reconcile, rewrite the summary words and run the second reader as usual. Each new
capture, map edit and verdict streams into the open tab without moving the reviewer’s place,
selection or unsent comment. Clear each phase as it finishes:

```sh
patchtour status <session> done captures
patchtour status <session> done second-agent
```

`patchtour status <session>` lists what is still running, `start <phase> [message]` adds a
phase (`screenshots`, `demos`, `runs` and `live` have their own wording), and `clear` ends
them all. Run `check` again after the last edit, then run `patchtour wait <session>`:
comments sent in the meantime are waiting for you. Never open early with claims you have
not checked against the diff, and still reconcile every capture as in step 5.

### Listen

Run `patchtour open <session>` with the longest command timeout your harness allows (ten
minutes or more). It starts a local server, opens the user's browser, and then listens for
the reviewer. It returns when the reviewer sends something, or after nine minutes with exit
code 3.

A session has one server. `open`, `wait`, `reply` and `stop` check its identity. “Discarded server.json because the server could not confirm this session.” means the connection was refused or the response did not identify this session’s review server. Use `open` to start this session’s server if needed. On “The review server did not answer the session check. Try again.” retry the command with the record in place.

Opening and listening are one step. **Agent ready for comments** appears when the agent
is waiting; sent comments wait if the agent is not checking. So:

- Do not end your turn while the review is open, and do not stop to report the URL. The
  browser has opened by itself.
- Whenever a command returns, handle its output as described in step 10, then listen again
  with `patchtour wait <session>`.
- Exit code 3, a timeout, or an interrupted command all mean "nothing yet". Run
  `patchtour wait <session>` again at once, without commenting on it.
- If the user asks you later to show or restart the review, run `patchtour open <session>`
  again. It listens too.

## 10. Respond

When feedback arrives, `open` and `wait` print its review status.

**`patchtour review: open`**: the reviewer sent comments and is still reviewing.

- Answer every question with `patchtour reply <session> <id> "<markdown>"`. The answer
  appears in the page under their comment. If the question shows that the map is unclear or
  wrong, also fix `map.json` and run `check` again. The page reloads the map by itself.
- Acknowledge fix requests with a short reply saying what you will do. Do not edit the
  code yet: the reviewer is reading the captured diff, and it must not move under them.
- Answer new reviewer follow-ups on the same comment ID. The **Follow-ups** section includes the thread so far.
- Then run `patchtour wait <session>` again.

**`patchtour review: finished`**: the reviewer finished that round. If the feedback says a later round has started, wait again for that round.

- **When there are fix requests (code edits needed)**:
  1. Answer any questions or notes with `patchtour reply <session> <id> "<markdown>"`.
  2. Apply every fix request. If one is unclear, unsafe, or contradicts another, answer in the review with `patchtour reply` and wait for follow-up instead of guessing.
  3. Run the project's tests or checks.
  4. Continue in the same review tab (see **Continue after reviewer fixes** below): run `patchtour update <session>`, refresh `map.json`, run `patchtour check <session>`, and resume `patchtour wait <session>` so the reviewer can inspect your fixes and follow up.
- **When there are questions, notes, or follow-ups without code edits** (or while waiting for clarification before editing):
  1. Answer every comment with `patchtour reply <session> <id> "<markdown>"`. The answers appear live in the page under their comments.
  2. Run `patchtour wait <session> --follow-up` so you stay connected while the reviewer reads your answers in the web UI. They can click **Reply** or **Continue reviewing** to follow up, or click **All done** (or close the tab) when satisfied.
  3. Exit code 3 on `--follow-up` means the reviewer is still reading; run `patchtour wait <session> --follow-up` again. When it exits with code 0 saying the reviewer ended follow-up or closed the page, summarize for the user and stop waiting.
- **When the reviewer finished with no new comments (and nothing left open)**:
  - Tell the user the review outcome and stop waiting.

If the user comes back to the terminal and gives you feedback there, run
`patchtour stop <session>` and carry on from what they tell you.

## Continue after reviewer fixes

After applying fixes, run `patchtour update <session>` in the same review with a complete map. Restore an unreadable `rounds.json` from a session backup before retrying. The totals distinguish changes from files, goals and problems the archive could not compare. Recheck the named runs, screenshots and demos against the new round and recapture changed proof. A different run outcome reopens the case. The page shows the printed output but does not compare it. Different screenshot pixels or dimensions, or a change to a demo’s steps or frames, also reopen the case. If a run ends the same way but prints something materially different, describe it in the case or add a problem so the reviewer sees it.
Refresh `map.json`, keeping goal and problem IDs stable and removing resolved
problems. Run `patchtour check <session>`, then resume `patchtour wait <session>`.
The existing tab unlocks for the new round and preserves checks on unchanged goals.
From Round 2, the Code viewer (review steps, file peek and Architecture's **Whole file**)
switches between **All changes** and **Since Round N-1**, so the reviewer can read only
your latest fixes.
