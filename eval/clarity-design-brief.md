I used the four apps in light and dark mode. I stepped through the overview and the first one or two steps of each at 1440×900, and checked the overview and the disputed finding at 390×844. I read `app.js`, `app.css` and `map.js` in full. I submitted no comments and did not press Finish review. The session is closed.

## 1. Principles

1. Each thing on screen means one thing, and each idea is said once, in a full sentence.
2. Remove a mark rather than explain it. A count only stays if it changes what the reviewer does next.
3. The overview shows each goal as a picture first, and its words second.
4. No picture is ever cut off by a pane edge. It shrinks to fit, changes to a list, or opens large.
5. What is shown has to come from real data. If the data is missing, nothing is shown, and the empty space must not look like something went wrong.

## 2. Wireframes

**Storyboard overview, 1440×900.** The file list (the "Atlas" pane) is hidden on the overview, and the goal panels name their files instead. The **Files** button opens the list as a side sheet. The area below the 38px top bar and above the 38px footer is 824px tall with 24px padding. Panels are 336px wide with 16px gaps.

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ linkcheck 0.4: concurrent, retrying, cached checks                    [Files] [All steps] [?] [Comments]    │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ linkcheck 0.4: concurrent, retrying, cached checks                         h1 display 22/1.2                │
│ Checking a long list of links one at a time was slow, and a single network hiccup…   15/1.5, 74ch, ≤3 lines  │
│ 17 files · code +300 −38 · tests +154 −8 · elsewhere +49 −1 · Also housekeeping: docs, changelog, 0.4.0     │
│                                                                                                   ~118px    │
│ ┌(1) Links are checked in ──┐ ┌(2) A failed check is ─────┐ ┌(3) Results are ───────────┐ ┌(4) Settings can live ─────┐ │
│ │    parallel               │ │    tried again            │ │    remembered for an hour │ │    in a file              │ │
│ │┌NOW · ok ────────────────┐│ │┌NOW─────────────────────┐ │ │┌──────────────────────┐  │ │                           │ │
│ ││$ linkcheck urls.txt     ││ ││ CHANGED  Fetch a link  │ │ ││ phone capture, 1:1 or │  │ │  One command-line option  │ │
│ ││8 checked, 3 broken  0.4s││ ││     ↓                  │ │ ││ ≥0.75×, focus crop or │  │ │        (17px, muted)      │ │
│ ││(10 lines, 12px mono)    ││ ││ NEW  Retry 3× w/ pause │ │ ││ top of frame          │  │ │            ↓              │ │
│ │└─────────────────────────┘│ │└────────────────────────┘ │ │└──────────────────────┘  │ │  A settings file in the   │ │
│ │Before One link at a time  │ │Before One request, then … │ │Before Every run asked …  │ │  project; command-line    │ │
│ │Now    Up to 8 at once, …  │ │Now    Up to 3 requests …  │ │Now    A link checked in…  │ │  options still win (17px) │ │
│ │runner.py · cli.py · +1    │ │fetch.py · cli.py · +1     │ │cache.py · cli.py · +3     │ │config.py · cli.py · +1    │ │
│ └───────────────────────────┘ └───────────────────────────┘ └───────────────────────────┘ └───────────────────────────┘ │
│   header 44 · picture 200 (sunk bg) · Before/Now 2×40 · files 18 · pad 12 = 372px          ↑ goal with no picture  │
│ ┌ Top finding ─────────────────────────────────────────────────────────────────┐ ┌ What it does not do ──────┐ │
│ │ [High] Concurrent cache writes crash the run        ┌NOW · failed · exit 1─┐ │ │ • It does not tell        │ │
│ │ Seen happening in this capture. No one else has     │FileNotFoundError:    │ │ │   temporary failures from │ │
│ │ checked it. No test catches it.                     │[Errno 2] No such file│ │ │   permanent ones…         │ │
│ │ src/linkcheck/cache.py, line 38                     │'.linkcheck-cache.tmp'│ │ │ • The command-line tool   │ │
│ │ Then 6 more findings, none High.                    └──────────────────────┘ │ │   has no end-to-end test… │ │
│ │ [ Start with this finding → ]                        picture 460×190         │ │                           │ │
│ └──────────────────────────────────────────────────────────────────────────────┘ └───────────────────────────┘ │
│   1040 × 236                                                                        336 × 236                 │
├ N next · P back ────────────────────────────────────────────────────────────────────────────────────────────┤
```

**How each part of the storyboard is built:**
- **Goal panel.** Each panel has the goal number pill (the existing `.intent-no`), the title (display 15px, up to 2 lines), a picture area, the Before/Now sentences (existing `.goal-compare`), and up to three file names (12px mono, muted) plus "+N". The whole panel is one click or Enter target and goes to the goal's first step. Panels have a 1px rule border and 6px radius, and nothing is nested inside them as a second card.
- **Which picture a goal gets.** The app takes the first of these that exists:
  1. A capture linked from one of the goal's behaviour rows. For screenshots it shows the Now side, using the narrowest version that fits at 1:1 and the existing `focus` crop (or the top of the trimmed frame if there is none). For terminal runs it shows the Now side: the first block of lines that differ from Before, or the last 10 lines if the run failed.
  2. The goal's diagram, reduced to its changed stages or boxes with their status words (up to 5).
  3. No picture. The Before and Now sentences move into the picture area at display 17px, Before muted, with ↓ between them. The panel stays the same height in the same grid. No placeholder and no "no picture" text.
- **Problem panel.** It shows the finding's own capture, else the capture linked from its behaviour row, else its diagram. A sequence diagram becomes a numbered list of up to 6 lines with the alert lines in magenta. If the finding contradicts a claim, it shows "The agent wrote / The capture shows" (see section 3) in place of the location line.
- **Handover to step 1.** Start (or N) opens step 1 with the same capture on the same side in the right pane, so the picture carries over. Focus moves to the step's heading.
- **With 5 or 6 goals,** the goals go into a 3×2 grid of 453×236 panels. Each panel puts a 200×150 picture on the left with the text beside it, and terminal excerpts drop to 6 lines. The limits panel moves below the fold, at full width. Housekeeping is never a panel.

**A finding step after the clarity pass, 1440.**

```
│ Use-by dates, a shopping list…   Step 1 of 8                       [Files] [All steps] [?] [Comments · 1 unsent] │
├ FILES BY GOAL ─────────┬───────────────────────────────────────────┬──────────────────────────────────────────┤
│ (1) Each item shows its│ [High] Items without a use-by date are    │ [Code] [Capture]                          │
│     use-by date…   ▾   │        marked Expired and listed first    │ The pantry list, before and now        ▾  │
│ data/seed.json   3–14  │ Seen happening in the capture on the      │ [Desktop] [Phone]   [Before] [Now]        │
│ lib/items.js  8, 14–22,│ right. No one else has checked it. No     │ ┌──────────────────────────────┐          │
│               38–44, 87│ test catches it.     How the agent checked›│ │ phone capture at 1:1, fits   │          │
│ public/js/expiry.js    │ [Request a fix] [Dismiss]  Comment        │ │                              │          │
│          1–37  [High]  │ The README, the code comment and the tests│ └──────────────────────────────┘          │
│ ▸ High finding, line 24│ all say an item without a date gets…      │ (if scaled: "Shown at 80% · Open at       │
│   Days left, badge and │ More detail ›                             │  actual size")                            │
│   sort order (on focus)│ AFFECTED BEHAVIOUR                        │                                           │
│ …                      │ When an item has no use-by date           │                                           │
│ + 2 files with routine │ Before            No dates were stored    │                                           │
│   edits only           │ The agent wrote   No date, no badge;      │                                           │
│ (2) A second tab… 8 files · 2 findings     listed after dated items, by name  (muted, no strike)              │
│ (3) Items can be edited…  10 files · 1 finding                    │                                           │
│ Housekeeping   5 files │ The capture shows Marked Expired and      │                                           │
│                        │                   listed first ›  (magenta label, ink text)                           │
│                        │ No test covers this. Shown in a capture › │                                           │
│                        │ Goal 1: Each item shows its use-by date…  │                                           │
├────────────────────────┴───────────────────────────────────────────┴──────────────────────────────────────────┤
│ ← Back                               N next · P back                                               Next →    │
```

The finding title gets no outline when the app moves focus to it; this removes the box that looked like a text field. A disputed finding keeps its warning block at the top, worded "**A second reader disagrees.** {note}".

**The file list ("Files by goal"), default and expanded.**

```
DEFAULT (calm)                              EXPANDED (row focused, hovered or current)
(3) Items can be edited, in the…    ▾       public/js/app.js     4, 9, 22–33, 87  [High]
lib/app.js                 53–59              High finding, line 27 · also in goal 1
public/index.html   21–25, 41, 56–96          The page saves through the dialog and…
public/js/app.js  4, 9, 22–33, 87 [High]
+ 2 files with routine edits only ›   →     opens: styles.css 99–111 … (routine edits)
(1) Each item shows…   9 files · 2 findings (collapsed: one line)
Housekeeping                    5 files
```

Line ranges stay visible at all times and wrap onto a second line instead of being shortened to "+1". The existing rule for which groups are open stays as it is.

**Overview at 390px.** Everything is one column: title and summary, goal panels stacked at 358px (picture area 358×220, where a phone capture fits at about 0.8–0.9×), the top-finding panel with its picture, then the limits. The footer becomes a sticky **Start with the top finding →** button. On a step, the tabs read **Finding | Code | Capture** (the first tab is named after the step's kind), and the trust sentence says "in the Capture tab".

**Pictures that fit.** The app works out a scale from the pane width and the picture's natural width:
- If the smallest text would still be at least 11px, the picture is scaled down as a whole.
- If not, it switches to a reflowed form and adds **Open large**, which uses the existing full-screen dialog.
  - **Before/now flow lanes** become a table: one row per stage with Before | Now side by side (stacked below 520px), and unchanged stages fold into "3 stages unchanged".
  - **Sequences** become a numbered list ("Worker thread A → Cache: put(result)").
  - **Screenshots** use the narrowest version that fits, then scale down to fit, then get "Open at actual size".
- No picture ever scrolls sideways.

## 3. The trust statement

It is one line under the title in 13px ink, with the first phrase in bold. It has three sentences in this order: what the agent did, what a second reader said, and what the tests show.

| Agent's evidence | Wording |
|---|---|
| A capture of it exists | **Seen happening** in the capture on the right. |
| The agent left a note on how it checked, no capture | **Checked by the agent**, not captured. + link "How the agent checked ›" |
| Neither | **Not checked:** the agent found this by reading the code. |

| Second reader | Wording |
|---|---|
| none | No one else has checked it. |
| confirmed | A second reader agrees. |
| unclear | A second reader could not tell. |
| stale | A second reader agreed with an earlier wording. |
| disputed | Moves to the top block as "**A second reader disagrees.** {note}" and is left out of the line. |

| Tests (from the linked behaviour rows; the worst case wins) | Wording |
|---|---|
| no | No test catches it. |
| partly | Tests cover only part of it. |
| yes | Its tests pass anyway. |
| no linked row | (omitted) |

Behaviour rows use a shorter version. Tested + capture: "A test covers this. Shown in a capture ›". Partly tested: "A test covers part of this." Untested + capture: "No test covers this. Shown in a capture ›". Neither: "No test and no capture: only the agent's word." A second reader's dispute goes first in the row; agreement is added at the end; no verdict means nothing is shown. On goal steps the rows are already grouped under "No test covers these" and "Covered by tests", so each row drops its own test sentence.

## 4. Vocabulary and string table

**One word each:**
- **goal**, not intent or "what changes"
- **step**, not stop, piece, tour or "quick review"
- **finding**, not issue, flag or ▲
- **capture** (screenshots and terminal runs alike), not evidence, run, exhibit or "seen running"

Fixed supporting words: *the change*, *the agent*, *a second reader*, *comment*, *files*, *routine edits* (replaces "mechanical"), *housekeeping*.

| Old | New |
|---|---|
| Overview · 0/12 | removed (top bar shows the title only) |
| Step 1/12 + "4 findings left (1 High)" + "Quick review ends after step 8" + segment bar | Step 1 of 8 → after the last essential step: "Optional step 1 of 4: the rest of the code" |
| Quick review complete: 3 pieces of code remain · Continue · Finish… | Essential steps done. 4 optional steps walk through the rest of the code. · Keep going · Finish review… |
| Agent not listening / Agent listening | removed / Agent ready for comments |
| Your agent is not listening. Comments you send wait until it runs · `patchtour wait …` · Copy the instruction | Your agent isn't checking for comments. Sent comments wait until it does. · Copy instruction for the agent |
| Feedback · 0 (button and drawer title) | Comments / Comments · 2 unsent |
| Atlas (heading and button) | Files by goal / Files |
| Goal / File toggle | removed |
| 9 files · 2 ▲ · 0/7 opened | 9 files · 2 findings |
| H24, M234 | [High] chip; "High finding, line 24" when the row is expanded |
| superscript 1/2/3 | removed; "also in goal 2" when expanded |
| ○ ✓ 1/4, mech. | removed |
| *needs seed.json* | removed |
| ⋯ mechanical: styles.css, +2 | + 2 files with routine edits only |
| H pill | Housekeeping |
| mechanical, can be skimmed / Safe to skim: mechanical changes and housekeeping. | Routine edits, safe to skim. |
| Revert goal 1: 2 files, 7 shared · Clear filter · Shared files carry a superscript. | removed; on goal steps: "2 files belong to this goal alone; 7 are shared with other goals." |
| Start: 5 findings first → + N | Start with this finding → (with no findings: Start with goal 1 →) |
| What changes | removed (screen-reader-only heading "Goals") |
| repo · 21 changed files · … other +55 −21 | 21 files · code … · tests … · elsewhere +55 −21 |
| Components › | System map › |
| Comment on the whole change | Comment on the change |
| Second reader: not checked / confirmed / disputes this / could not check / stale | see the trust statement |
| Verified · How it was verified / More about this finding | How the agent checked › / More detail › |
| ● tested ◐ partly ○ untested | removed (in the sentence) |
| Seen running › | Shown in a capture › |
| Contradicted by its capture + ~~claim~~ | The agent wrote … / The capture shows … |
| Linked behaviour / No behaviour row links to this finding. | Affected behaviour / removed |
| Not pinned by a test / Tested behaviour | No test covers these / Covered by tests |
| Ask the agent to fix this / Fix requested | Request a fix / Fix requested (in Comments) |
| Not an issue / Dismissed. Undo | Dismiss / Dismissed · Undo |
| Comment on finding | Comment |
| High · disputed (chip on the finding step) | High (the dispute is stated in the top block) |
| High +1 | High and 1 more |
| Code / Capture / Run · Evidence ▾ | Code / Capture · capture title ▾ |
| Desktop · 1280 px / Phone · 457 px | Desktop / Phone |
| Now · Margins trimmed · actual pixels; lightbox "… actual pixels, margins included" | removed; when scaled: Shown at 80% · Open at actual size |
| exit 0 / exit 1 | ok / failed · exit 1 |
| Every line with text differs… / ▌ marks lines that only one side printed | The two outputs share no lines. / Highlighted lines appear on one side only. |
| B1, 1 (flow stage numbers) · code › · ②› | removed · Code › · Goal 2 › |
| Code at the marked line | Code at line 27 |
| Claim (phone tab) | Finding / Goal / Code (named after the step's kind) |
| Finding dismissed | Dismissed finding |
| P / N to move between steps · ← Prev | N next · P back · ← Back |
| Change request (comment kind) | Fix request |
| intent "…" (comment targets) | goal "…" |
| No comments yet. Comment on a line, a change, an intent… | No comments yet. Comment on any line, finding or goal; the agent's answers appear here. |
| Copy feedback for your agent | Copy comments for the agent |
| Keys: Cycle code, capture and run · Focus the atlas · Peek at a file / jump to its owning step · Compose a fix request · Comment on the focused anchor | Switch code and capture · Go to files · Open file / go to its step · Request a fix · Comment on what has focus |

## 5. What leaves the screen, and what reviewers lose

These cuts are the 20% of accuracy we give up:

- **"Opened" tracking** (circles, ✓, "0/7 opened", "1 of 20 pieces"). Reviewers lose a running view of which code they have covered. The Comments drawer keeps one line at finish time: "Not opened yet: 3 files ›".
- **The segmented progress bar.** Reviewers lose the shape of the queue at a glance and the disputed and boundary marks; All steps still lists everything.
- **The revert filter, shared-file superscripts and the File grouping.** Reviewers lose a one-click view of what reverting a goal would touch, and which goals overlap in each file. Only the sentence on goal steps and "also in goal 2" remain.
- **"needs" rows.** Reviewers lose the hints about which unchanged files a goal depends on.
- **Line numbers in the file list by default.** They are one focus or hover away.
- **The "not listening" signal in the top bar.** It now appears only in the Comments drawer.
- **The file list on the overview.**
- **Pixel widths and crop notes on captures,** and stage numbers on diagrams.
- **The exact meaning of "Not checked".** Without structured data, the wording can be wrong when the agent did check but left no note.

## 6. Most likely to still confuse a newcomer

1. **Who the "second reader" is**: a person or another model. The data doesn't say.
2. **Three before/now pairs** (goal sentences, captures, Before/Now/Diff in the code) use the same words for different things.
3. **What "High" is measured against,** especially on a finding a second reader disagrees with. The optional steps after step 8 may also feel like the end of the review.

**Two optional authoring fields** (the only new authoring I'm proposing):
- `finding.checkedBy: ran | test | read`. This makes the first sentence exact ("Reproduced by the agent", "Shown by a failing test", "Found by reading the code").
- `meta.secondReader` (a name). This turns the reader sentence into, for example, "Codex, as second reader, agrees" and resolves item 1.

Separately, filling in the existing `focus` crop on captures does the most for the storyboard pictures. None of the sample captures has one, so every panel currently falls back to the top of the trimmed frame, which is often the page header rather than the change.

**Limits of this pass:** The Impeccable context script didn't run because the read limits kept me out of the repo's own context files, so this rests on the three source files, the evidence file and what I saw. I didn't open the Comments drawer, All steps, or the System map overlay. The panel sizes are worked out from the current layout, not built and checked.