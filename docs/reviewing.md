# Reviewing a change

A review opens on the summary. Follow one goal into its evidence and code, or open Architecture to explore the change by file.

1. **Summary** introduces the change and its goals.
2. **A goal** shows Before and Now, cases with their proof, and reported problems.
3. **A problem** shows what went wrong, supporting evidence, and a place to record your decision.
4. **Code** shows the files and changed lines that support each explanation.

The top band names the change (on the Summary, whose heading is the change's title, it shows only
the **patchtour** wordmark) and holds the three areas, **Summary**, **Architecture** and
**Review** (how many steps are still to read, "12 steps to read" or "9 of 12 steps left", shortened to "9/12 left" on a phone, **Finished** once you finish, or where you are: "Goal 2 of 6", or "Goal 1 · Problem" on a problem), then the
**Contents** and **Comments**. There is no global Plain/Code switch: the code is a layer you zoom
into from a goal or a problem, never a mode that sticks. **Summary** and the wordmark always
lead back to the Summary in words. Links carry the depth (`?depth=code` and `patchtour open
--depth code` still open the code), and an address without one opens in words; nothing
remembers Code for the next review. `d` zooms in or out and keeps the current place where possible. From a goal’s code step, zooming out opens that goal. From a Code-only step without a Plain counterpart it opens Summary and explains why. Press `d` before navigating to return. On the Plain Summary, the band omits Contents and shows the Review count once reading has begun.

## Summary

**Summary** (`#/`) is the first layer, and in Plain it tells the change in fifteen
seconds: the change's title, the first two sentences of its explanation (the rest behind
**More**) and one primary action that follows your progress: **Start the review**,
**Continue the review** at the first unread step, **Finish review…** once everything is
read. Beside it one short note says what awaits ("6 goals · 6 problems to check", naming
high ones: "6 goals · 6 problems (1 high)") or how many steps are left, still naming high problems while any is open ("4 of 7 steps left · 1 high problem"). There is no line of facts: no parts, sizes or severities before
the goals. **What this change does** has one card per goal: its number and title,
**Before** and **Now**, and a quiet problem count when the goal has problems, naming high
ones in words ("1 high problem", "3 problems · 1 high"); the heading
counts the goals checked once checking begins ("2 of 6 checked"). The whole card opens
the goal. A goal's problems wait on the goal's page. **Other problems** lists only the
problems no numbered goal owns, so none is out of reach. Below, **What it does not do**
is folded behind its count, the **Routine edits** are one quiet line that opens them in
Code, and the footer says in one line who wrote and checked the change, with **Comment on
the change**. Where the change lands is the Architecture tab's (and Code's) to show. On a
very small change (at most four files, two goals and one changed part), Architecture
stays out of the way: its tab in the top band is quiet in both depths; a single-goal
change of that size adds **Inspect code** to its goal.
Code adds the source line (written and explained by a coding agent; head, base and
commits) above the title,
**Explore the architecture** beside the primary action, and four fact cards: size (files
and lines, split by kind; it opens Architecture), goals, problems found by severity and
how many of the cases the change describes its tests cover, with whether a second agent
checked the claims. Each goal then also shows where it mostly lives, its files and line
counts and its problem count, with **Details** for its files, its picture, **Read this
goal** and **Show on the map**. **All problems** lists every problem below the goals,
the disputed ones first and then by severity; **What it does not do** is open; the
whole-change picture is shown; and **Where the change lands** has one tile per part of
the system with its goals, problems, technology and size (or one full-width strip when
only a single part changed, its heading then linking to the map as **Open map**).
After `patchtour update`, a calm round banner summarizes what changed since the previous round
(files changed, goals updated, problems resolved, and checked goals still unchanged) and
links file counts to **Changed files**, updated goals to the first such goal, and resolved problems to their titles. Counts for items marked **Not compared with round 1** link to the first such goal and problem. Each step explains what to check. A second agent’s earlier reading is identified on the problem and excluded from the stale count. The code readers
switch between **All changes** and **Since Round N-1** (see Code).

## Architecture

**Architecture** (`#/map`) zooms from the system's context through the system, its
containers and components to a file and its changed lines. In Plain it opens on the
picture alone: the trail and **Highlight a goal** above it, each part as a box with its
name, what it does, the goals that reach into it, a problems flag, and one word for its
state (**Changed**, **New**, **Removed** or **Not changed**). **Parts and files** and
**What changed here** wait folded on slim rails at the left and right edge (`[` and `]`
open them). Code opens the outline, and from 1280 pixels wide the details, and gives each
box its technology, its file count and a change meter (lines added and removed, with a
bar relative to the largest part). The choice to fold or open a pane is remembered per
depth, so opening the outline in Code leaves Plain as it was. On the left, **Parts and
files** is the outline with a filter (**Show unchanged parts** adds the rest). Files with the same name under one part show their folders. In the
middle, arrows are marked new, removed or unchanged. Select a box to zoom in; `+`, `−` and
`0` (or the zoom control) zoom the picture, and dragging pans it. A component shows its
changed files as cards, largest change first. A file shows **By goal**: each goal it
serves, then each change's title and note above its changed lines, with **Open in review**;
routine edits are folded. In Code, **Whole file** shows the file as a **Diff**, with **New**, **Original**
and **Side by side** a click away (and, from Round 2, **Since Round N-1**); in Plain the file is
explained in words. On the right, **What changed here**
gives the description (Before and Now where it changed), the size, the problems, the goals
that reach in, the largest files or the connections, and a comment button for components
and files; opening a comment there shows the pane. **Highlight a goal** dims what that goal does not reach and adds a **Before & now**
button above the picture to expand the comparison; the address keeps the level, the file
and the goal, so every view can be linked. Below 1100 pixels wide one bar
holds **Browse**, **Up**, the goal menu and a **Map**/**Details** switch.

## Review

**Review** (`#/review/<step>`) walks the change goal by goal. In Plain a goal's page is the
second layer: it explains how the goal works without going into code. It reads top to bottom
before it asks for a decision: "Goal 2 of 6", its title, Before and Now, then the picture the
agent drew of the goal (a row of stages, a sequence, boxes and arrows, or a record's fields,
before and now, wider than the text; no stage leads into the code there), then **In practice**:
two or three of its cases as a situation and what happens now, with no Before, tests or
folds. Then **Problems in this goal** (each with its severity, its title, what someone would
notice and **Open →**), then its review status as two separate facts: **Open problems** and
how much of the goal a **Second agent** actually checked ("None of its 4 claims checked",
"Not done: only the coding agent’s own account"); then, folded, **Compare
before & after** (or **All N cases, before and now**: every case with its Before and Now,
test coverage, second agent's note and proof) and, for a
goal proved by passing test runs, **How this was checked** (each run as "✓ The presentation
rules", then "All 19 automated checks passed." with **Show output**); then **Looks good**,
**Comment** and **Inspect the code →**. Screenshots, demos, diagrams, failed runs and runs
that passed no check sit in a proof pane beside the goal. A problem's own view leads
back with **← Goal N: title**, then what is wrong, any proof against it, and the actions
with **See where this happens in the code**; an affected case shows above the actions
only when it contradicts what the agent expected, otherwise it waits under **What was it
like before?**. **Back** and **Next** there return to the goals. Plain's queue is the
goals, followed by any problem no goal owns. Code's queue lists each goal followed by its
own problems, then **The rest of the code** and the housekeeping. In Code a line above
each step names the part of the system it lands in, with **Show on the map**, which opens
Architecture there with the goal highlighted. In both depths the context marks a goal **New in round N**, **Updated in round N** or **Changed in round N** when a check needs repeating. A changed finding says **Problem changed in round N**. A goal with open problems shows their worst severity and count before **Looks good**, linked to the first problem, including on its code step. When all of a goal’s cases belong to open problems and it has no separate proof, its cases page links to those problems for a decision. Steps with cases, code or housekeeping to check carry a **Looks good** / **Checked ✓**
toggle (`v`), and every step's decision (fix request, dismissed, open question or checked)
appears as a quiet tag in **Contents**, on **Summary** rows once decided, and in the
**Finish review** summary. The footer names where **Back** and **Next** go; on the last
step **Finish review…** opens the Comments drawer ready to finish. **Contents** switches
between **Review queue** (including dismissed problems and, in Code, **The rest of the
code**, numbered by goal without repeated section names) and **Changed files** grouped by goal.
A goal absorbs its code step when it already shows every remaining change. Housekeeping combines its situations and routine edits in one step, described as safe to skim only without cases or open problems.
Earlier checks and visits keep their scope (**Code checked**, **Cases checked**, **Code visited** or **Re-check code**, for example). In Plain, checking the cases checks the goal. In Code, a combined step is checked when both portions are covered. Finish counts goals at the current depth. Agent feedback names the portion checked and lists unread steps against the Code queue. Feedback names a fully checked combined housekeeping step **Housekeeping checked**.
A change to the situations, their cited proof or the code in a combined step reopens the affected portion. If a dismissal changes what a step shows, its earlier check stays with the work it covered, and the goal says which way its cases moved. A case from a dismissed problem comes first in its goal, marked **From a dismissed problem** with a link to that problem; in Plain it stays in the open, above the folded comparison, and opens by itself. A changed claim, severity or proof cited by the problem or its cases reopens a dismissed problem. A different run outcome reopens the case. The page shows the printed output but does not compare it. Different screenshot pixels or dimensions, or a change to a demo’s steps or frames, also reopen the case.

## Plain

**Plain** is the default. A problem puts what someone would notice and the fix action
next to the proof, with calm trust chips for proof, automated tests and the independent
second AI agent (showing its name when recorded, or flagging **Code claim only** when
neither proof nor a second agent backs it). Its actions (**Ask the agent to fix this**,
**Not a problem** and **Comment**) come right after what is wrong. Its folds follow, and last
one card, **See where this happens in the code**, opens the exact line in the code (Layer 3).
A goal ends the same way: an **Inspect the code** card ("14 changes across 11 files", no
path, line count or code name) sits right above its **Looks good**. A problem without a plain
summary borrows the first sentences of its technical detail and says so. **How do we know
this?**, below the actions, holds the trust chips and any note the agents left. **What was it like before?** opens the linked comparisons,
including what the agent expected when the proof showed something else. **Words
explained** appears when there are terms to define. A dispute leads the problem without
changing its place. A goal step opens on its Before and Now with **Inspect
code** for its files and line counts, then its problems, then its other cases; a **When** label sits beside each situation in sentence case. Expand it for Before and Now, test coverage, the second agent’s note and proof.
Plain shows what the author wrote, whole. It leaves out only code marks and a bracket that merely points to a line of code, such as “(line 108)” or “(`app/app.js` line 239)”. Prose that still reads as technical (a case, a second agent’s note, an explanation, a note or a caption) is marked *(technical wording)*; a name, a title or a problem's own impact sentence shows as written. An agent’s reply shows in full at both depths. A placeholder such as “No plain description was provided.” appears only for a field the map leaves empty. Under a problem, a case whose **Now** repeats the explanation or headline says *As described above.* A distinct **Now** keeps the case’s own wording. The first example is shown by default.

## Proof

**Proof** shows a trace’s ending, a demo’s last Before/Now frames, a screenshot, or the
readable lines that differ in a run. In Plain, a test run whose output has a test runner's
summary reads as one sentence per side ("All 5 automated checks passed."), with **Show
what was printed** for the lines. Without a test summary, each side shows its own differing lines. Leading and trailing blanks appear as gaps with spoken counts of spaces and tabs; a side that printed only blanks shows them. Indentation alone hides a line only after an error. If a side has at most five nonblank lines of its own and none survive filtering, Plain shows those lines as printed unless they include a traceback. An empty side explains why, for example “Nothing different from Now.” or “Only technical lines were printed.” **Show what was printed** reveals hidden output. Open the labelled controls in that pane to see
earlier events, all demo steps, screenshot versions and widths, or more examples. Select
a demo frame in the filmstrip to open the full player, then use Left/Right to step through
actions and results. Code adds the recorded lines, **Full transcript** (when saved), and
the full output and status of runs. Standalone exports include filmstrips and transcripts. Reading and recording proof require regular assets inside the session’s own unlinked `media` directory. A malformed capture is reported individually. A demo group can contain image takes or text traces. Mixing the two is an error. An incompatible copied take is reported and omitted.

## Try both versions

**Try both versions** opens a local Before and Now comparison when a live recipe is
registered. Try the same thing in both apps, with mirroring on or off, or follow the
recorded steps yourself from **Try it yourself** beside the proof. **Start over** gives
both apps fresh data. Closing the workspace keeps the apps warm for up to 15 minutes
without a preview request. Live comparison is not included in static exports.

## Code

**Code** is the deepest layer (Layer 3), reached from a goal's or a problem's card, an
Architecture file's **Show the code**, or `d`. Every code page starts with its way back out:
**← Goal N · Overview** on a goal and its remaining code, **← Back to problem** (with its
goal beside it) on a problem, **← Back to summary** on the routine edits, and **← Back to
plain** at every level of Architecture. **Back** and **Next** (and `n`, `p` and the arrows)
open the next goal or problem in plain words, so each one starts calm and you choose when to
zoom into its code; a step only the code shows (a goal's remaining code, the routine edits)
stays in the code. It adds the four fact cards, sizes and files
to the Summary, the outline, details and change meters to Architecture, and the code to
every review step, with the remaining code and the housekeeping as steps of their own. A
review step is two panes: one sidebar on the left and the code on the right. A goal's sidebar
is its title, its size and one list of the files its parts touch, each with its size, a dot
for its worst open problem, a quiet check once read, and how many parts share it. With two
or more parts, a filter above the list shows **All parts** or one part (`‹`/`›` step part by
part); one part shows its gist and only its files. A file opens in the code pane: with all
parts, every part's lines in it once (overlaps merged), the parts named above the diff (each
shows that part alone) and their notes and comments folded below; with one part, its title,
note and comment. Its problems, its cases by test coverage and its diagram wait folded, then
**Looks good**. The routine edits list each goal's files under that goal. When the goal's remaining code is a step of its own, the
page carries two named checks: **Goal looks good** for its overview and cases, and **Code looks
good** (`v`) for the changes it lists, with that code's own re-check notice after a new round.
On a problem, what is wrong and the actions come first;
**Technical detail** (open by itself only when the problem has no plain explanation),
**How we know** (the trust chips and the agents' notes, once), **Affected cases**, the
diagram and the related goal are folded. **Files by goal** (`a`, or from **Contents**) opens
every goal's files as a sheet over the page: **In this step** shows linked files and ranges,
and the current goal’s full file list is open. Other goal lists start closed. **Contents**
also lists the changed files. Every step opens on the **Code** pane when it has code; **Proof** is
one tab away (`e`). On a problem the code opens on the marked line. The code opens as a **Diff** everywhere (review steps, file peeks and
Architecture's **Whole file**) — changed tokens within paired lines are highlighted while
keeping syntax colouring; switch to **New**, **Original** or **Side by side** (from 700
pixels of usable pane width) at any time. Narrowing the window can show one version until
widening restores the comparison. After `patchtour update`, **All changes** | **Since Round N-1** sits beside
them in review steps, the file peek and Architecture's **Whole file**: the second shows only
what changed since the previous round. Line-ending changes count and show `[LF]`, `[CRLF]`, `[CR]` or `[No final newline]`. **More of this file** opens the outline, line
controls and **Whole file**. **Also changed in this step** opens the other blocks in file
order up to 160 lines in total; any remaining locations and their line count are in a
closed list. A goal's code step folds its behaviour rows under **Cases & test coverage**, and
**The rest of the code** keeps its change outline in Contents.

## Keyboard shortcuts

`s` (or `o`) opens the summary, `m` Architecture, and `n`/`p` or `→`/`←`
move between review steps; `}`/`{` jump to the next or previous goal's unread step.
`d` zooms into the code or back out to plain words; `x` opens or closes the screen's disclosures. Disclosure preferences
carry forward in the review, so closing **Technical detail** keeps it closed on the next
problem. In Architecture, `Esc` closes an open **Browse** or **Details** sheet and focuses its button. With the sheet closed it goes up one level. `u` goes up, `+`/`−`/`0` zoom the focused
picture, and `[`/`]` fold the outline and the details. In a Code review step, `j`/`k` move
through the files on the left, and `a` opens Files by goal, where `Enter` peeks at a file and
`Shift+Enter` opens its step. `e` switches Lines and Proof, `b` flips Original/New code, `w`
toggles the whole file, `v` toggles **Looks good** / **Checked ✓**, `f` drafts a fix
request, `c` comments, `⌘↵`/`Ctrl+Enter` sends comments, and `Esc` closes. Press `?`
outside a text field on the page, in Contents, or in the Comments drawer to list the
shortcuts, or open the list from the Contents footer.

## Comments

**Comments** open inline in either depth, and Code supports comments at individual
anchors. In Plain, a line, file or change heading names its location and says **· opens in the code**. It opens **All changes** at the target. An unchanged line on the Original side says *(original line)*.
Across rounds, a line comment follows a unique match in the same file on the same side. If the text disappears or matches more than once, the thread stays in **Comments** with its original round, location and snippet, which also go to the agent.
In Architecture, comment on a component or a file from **What changed here**. Use
**Ask the agent to fix this** to draft a fix request, or **Not a problem** to dismiss a
problem. Use **Reply** inline or in the Comments drawer to continue a sent thread. Send a
follow-up immediately or save it as a draft. Under a sent thread waiting on the agent, one
status line shows whether the agent is ready, has seen the comment, or is not connected
right now (with **How to connect**). **Send and keep reviewing** delivers drafts.
**Finish review…**, in the drawer, on the summary or on the last step, first summarizes your
decisions and says what will happen; **Finish now** sends the rest and ends the review, and
**Keep reviewing** goes back. No key ends a review.
Finish saves the decisions you confirmed. The agent receives those decisions even if captures change or another round starts before delivery.
The drawer also offers an instruction to copy if the agent is not checking for comments.
An older tab’s visit, approval, dismissal or finish cannot decide a newer round. The tab opens the current round, keeps the draft and asks for another look. Comments are still saved.
A failed or malformed refresh keeps the current review and draft and shows “Could not refresh this review. Retrying…”. An incomplete replacement map preserves the last usable view and saved decisions. When a valid map omits a claim, its decision is set aside until the identical claim returns. Expired enrichment phases disappear on the next poll.
Reopening an updated export keeps its embedded feedback and clears earlier browser approvals. Earlier browser comments carry forward with “Written against an earlier version.”, including changed comment kinds and detached threads.
A static export works from `file://` and offers **Copy comments for the agent**.

## Screenshots

The following views show Patchtour rendering two changes from the [bundled review study](https://github.com/mkuennek/patchtour/tree/main/eval/blind-study). The sqlite-web change adds bookmark transfer, direct links to saved queries and room for longer menus. The Jinja change adds multiple assignment to namespace fields and includes a finding about writing to dictionaries.

### Summary

![The sqlite-web review introduces three goals with Before and Now descriptions](shots/1-summary.png)

![The Summary in Code depth shows which goals touch the browser interface and database browser server](shots/2-summary-parts.png)

### Architecture

![The sqlite-web system, with the browser interface connected to the database browser server and both parts labeled with the goals they serve](shots/3-architecture-system.png)

![The database browser server with the bookmark transfer goal highlighted and its Before and Now descriptions open](shots/4-architecture-goal.png)

![The query page templates component with cards for the two changed template files](shots/5-architecture-files.png)

![Changes to sqlite-web’s app.js grouped by goal, with an explanation above the diff and the file’s goals listed in the sidebar](shots/6-architecture-file.png)

### Review

![A Jinja finding explains when capturing a template block writes to an ordinary dictionary, with the before and after results beside it](shots/7-problem-plain.png)

![The same Jinja finding in Code depth shows the changed compiler lines and the marked line](shots/8-problem-code.png)

![The sqlite-web toolbar goal in dark mode, with an expanded behavior case and a phone screenshot of the bookmark menu](shots/9-goal-plain-dark.png)

## Limits and ideas

- C4 describes software that runs. A change to a process, such as a delivery pipeline, gets
a truthful but unhelpful map: start with a recorded trace of the process, or a flow
picture if there is no capture.
The map could draw such a system as stages in order instead of boxes that use each other.
- A line range also takes the lines removed just before its first line. When one rewritten
block serves two intents, those removed lines can appear in both.
- The system model lives in `map.json` and is written anew for every review, so names and
layout can differ between two reviews of the same repository. Keeping the model in the
repository and writing only the delta would make the map familiar from the second review on.
- The agent decides what the containers and components are, which relations exist and
whether a behaviour is tested. Nothing derives them from the code yet.
- The plain-words check catches backticks, obvious code shapes and overview terms from the
map’s own word list. It cannot tell whether a sentence is clear.
- Git-quoted paths retain their real names for text, binary, renamed and deleted files. An unparseable path is a `check` error. In component file patterns, `**/` matches zero or more whole directories.
- Stored code is UTF-8 text, up to 256 KiB per file per side. Binary, oversized, and
unavailable files use Diff. Block detection is heuristic, not a language parser.
- Maps written for earlier versions are not read by this one; `check` says where each old
field went.
- Syntax colouring is a small generic tokenizer, not a real grammar.
- Line comments are single lines tied to captured diff rows; unchanged context outside
the diff cannot take a comment. Use the `+` in the code gutter or `c` on a focused row.
- The evidence pane shows what the agent chose to run and photograph. The tool makes the evidence
exact and warns about captures left out of the tour, but it cannot tell which scenario
was never tried. `git archive` honours `export-ignore`, and submodules and LFS content are
not in the trees.
- Live comparison runs trusted recipe commands locally as your user. It is not a sandbox;
use a loopback bind and disposable data. Synthetic events don't reproduce trusted
gestures, OS dialogs, or every custom control. Very strict script policies, apps that
require WebSockets, hard-code upstream origins, or share state through cookies or
external services may not work as expected. See [live recipe guidance](guide.md#try-both-versions-the-live-recipe).
- One reviewer, one agent, one machine.
