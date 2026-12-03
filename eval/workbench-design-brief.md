I couldn't ask you clarifying questions here, so this brief works only from your assignment. I looked at all three sample changes at 1440×900 and 390×844: the Summary, a finding step, a disputed step, the "rest of its code" step, Files and Map. I also read the tokens, type sizes and keyboard handler in `app.css`/`app.js`. I edited and submitted nothing, and the browser session is closed.

## 1. Concept

The workbench is one fixed three-pane layout: an **atlas** of the change on the left, the **claim** in the middle and the **evidence** (code, capture or run) on the right. The review queue drives all three panes. The Summary becomes Step 0 of the queue, so it is never a page the reader leaves behind. Every goal, file, line range, finding and "already seen" mark stays visible the whole time, so "where does this live" is answered by looking, not by navigating.

## 2. Wireframes

**First screen (Step 0, Overview), 1440×900**
```
┌ Use-by dates, a shopping list…   Overview · 0/12  ▰▱▱▱▱┊▱▱▱┊▱▱▱┊▱   ○ Agent not listening  [Feedback · 0] ┐
├ ATLAS        goal | file ──┬ WHY ─────────────────────────────┬ WHAT CHANGES ─────────────────────────────┤
│ 1 Use-by date, soonest…    │ Use-by dates, a shopping list     │ 1 Each item shows its use-by date…        │
│   9 files · 2▲ · 0/7       │ and editing items                 │   Before  No dates; sorted by name        │
│   …/js/expiry.js  1–37  H24│                                   │   Now     By date, badges; undated show   │
│   …/js/render.js  4–5,29–49│ Nothing in the pantry list warned │           Expired, at the top             │
│   lib/items.js 8,14–22 +2 ²│ about food going off…             │ 2 A second tab lists what has run low     │
│   ⋯ mechanical: seed.json  │                                   │   Before … / Now …                        │
│ 2 Shopping list tab        │ TOP FINDING                       │ 3 Items can be edited…                    │
│   9 files · 2▲ · 0/6       │ [High] Items without a use-by     │ H README, version 0.2.0…   mechanical     │
│ 3 Edit in the add dialog   │ date are marked Expired…          │───────────────────────────────────────────│
│   10 files · 1▲ · 0/6      │ Second reader: not checked        │ WHAT IT DOES NOT DO                       │
│ H Housekeeping · 5 files   │                                   │ …                                         │
│                            │ [Start: 5 findings first →]  n    │ Components ›  (the old Map)               │
└────────────────────────────┴───────────────────────────────────┴───────────────────────────────────────────┘
```

**Finding step**
```
┌ …   Step 2/13 · 4 findings left (2 High) · quick review ends after 6   ▰▰▱▱▱┊…        [Feedback · 1] ┐
├ ATLAS ─────────────────────┬ CLAIM ───────────────────────────┬ [Code app.js:27] [Capture: edit-save] ────┤
│ 1 Use-by date… 2▲ ✓1/7     │ ┃ Second reader: disputes this    │ public/js/app.js  lines 22–33             │
│ 2 Shopping list… 2▲ 0/6    │ ┃ app.js:24–30 replaces the row…  │ 22 + const dialog = createItemDialog({    │
│ 3 Edit in the add dialog   │ [High · disputed] Editing an item │ …                                         │
│   Before  never edited     │ adds a second row…                │▌27 + if (index === -1) state.items.push(… │
│   Now     one dialog…      │ The dialog calls api.update…      │ 28 + else state.items[index] = saved;     │
│ ▌…/js/app.js 22–33 H27 ○   │ Verified · How it was verified ›  │ …                                         │
│   …/js/dialog.js  1–88   ○ │ [Ask the agent to fix this]       │ ── also in this change ──                 │
│   lib/store.js   57–66   ○ │ [Not an issue]  Comment           │ public/js/app.js  lines 4, 9, 74–99       │
│   ⋯ 2 mechanical          │ WHEN / BEFORE / NOW / TESTED      │                                           │
│ H Housekeeping · 5         │ (linked rows, compact)            │                                           │
└────────────────────────────┴───────────────────────────────────┴───────────────────────────────────────────┘
```

**"Rest of the code" step**
```
├ ATLAS ─────────────────────┬ GOAL 1 · THE REST OF ITS CODE ───┬ The Use by cell of a row ─────────────────┤
│ 1 Use-by date, soonest…    │ Before  No dates; sorted by name  │ public/js/render.js  lines 29–49          │
│ ▌…/js/render.js 29–49  ○   │ Now     By date, badges…          │ 29 + …                                    │
│ ▌public/index.html  32 ○   │ ▸ The Use by cell of a row   ✓   │ …                                         │
│ ▌lib/items.js  8,14–22 ² ○ │   The list is sorted by expiry ○  │                                           │
│ ▌data/seed.json 3–14  ²  ○ │   The server checks the date  ²○ │                                           │
│   ⋯ mechanical: 1          │   Expiry and validation tests ○   │                                           │
│ 2 … collapsed              │ Revert goal 1: 7 files, 2 shared  │                                           │
└────────────────────────────┴───────────────────────────────────┴───────────────────────────────────────────┘
```

**390×844**
```
┌ ‹ 2/13  ▰▰▱▱▱…   [Atlas] [⋯]┐
│ [High·disputed] Editing an…  │  ← one pinned claim line
├ Claim | Code | Capture ──────┤  ← sticky switch
│ ┃ Second reader: disputes…   │
│ The dialog calls api.update… │
│ [Ask the agent to fix] [Not…]│
│ …                            │
├──────────────────────────────┤
│ [‹ Prev]            [Next ›] │
└──────────────────────────────┘
```

## 3. The atlas

**Layout.** It is 296px wide with its own scroll. The layout never scrolls. It groups by goal, 1…n, with Housekeeping last; a `goal | file` switch regroups it by file.

**Goal header.** It shows the number disc, a one-line title, then `N files · findings ▲ · opened/total`. When the current step belongs to that goal, the header also shows its **Before / Now** from the goal table. That puts the manager's summary for the active goal on screen at all times.

**File row (22px).** The basename is never truncated. The directory is cut from the left (`…/js/`). Next come the line ranges for this goal (at most 3, then `+2`), the severity tag and line of any finding (`H27`), a superscript for how many other goals share the file (`²`), and a seen mark: `○` not opened, `✓` all pieces opened, `1/3` partly opened. Seen state comes from the existing `review.opened` record. Mechanical changes don't count, as today.

**Mechanical.** Files whose changes for a goal are all `mechanical` collapse into one dimmed row: `⋯ mechanical: seed.json, +2`. A file the goal "also needs" without changing it shows as an italic `needs shell.py`, with no ranges.

**Locating the current step.** The rows the current step covers get a 3px `--ink` bar on the left and bold text. The finding line is shown in `--heat`.

**Density rules.**
1. If every row fits, expand every goal.
2. If not, expand only the current goal plus any goal with an unseen High finding. Others become two lines: header plus `files · ▲ · seen`.
3. Housekeeping is always collapsed to one line.
4. Never draw a minimap. No text below 12px.
5. Rows longer than the width truncate their ranges, never the filename.

**Interaction.**
- Clicking a file row opens a **peek** of that file's diff in the evidence pane without changing the step. `Esc` returns.
- Clicking a goal header jumps to that goal's next unseen step.
- The goal header shows `Revert goal 2: 9 files, 3 shared`.

## 4. What happens to each existing page

| Page | Becomes |
|---|---|
| **Summary** | Step 0. Why and the top finding go in the claim pane; the goals' before/now and the limits go in the evidence pane. "Where each goal lives" becomes the atlas. |
| **Review** | The workbench itself. The numbered segment strip becomes a **readout only, not clickable**; navigation moves to the labelled atlas rows. |
| **Tour** | Dropped. Each capture appears in the evidence pane's Capture tab, at full pane width with before and now stacked, at the step that cites it. Captures nothing cites attach to their goal's "what else behaves differently" step. |
| **Files** | The atlas `file` grouping. |
| **Map** | Demoted to a "Components" link on Step 0. Sequence pictures stay inside their findings. |
| **Intent pages** | Dropped. A goal is its atlas group plus its behaviour step and its "rest of its code" step. |

**5-minute vs thorough review.** It is the same queue. A `┊` marks the point after the finding and behaviour steps. On reaching it, the band says "Quick review complete: 14 pieces of code remain" and offers Continue or Finish.

**Comments.** The composer opens inline, next to its anchor: under the actions for a finding, under the line in the code pane, under the row for a behaviour row. "Ask the agent to fix this" stays the main action on a finding. Atlas rows with comments get a `--changed` count. The Feedback drawer keeps its count and holds Finish review.

## 5. Keyboard model

| Key | Action |
|---|---|
| `n` / `→`, `p` / `←` | Next / previous step |
| `o` | Overview (Step 0) |
| `]` / `[` | Next unseen step in the next / previous goal |
| `a` | Focus the atlas; `j`/`k` move, `Enter` peeks, `Shift+Enter` jumps to the owning step |
| `j` / `k` | In the claim pane, move through the change rows and open each in the evidence pane |
| `e` | Cycle the evidence pane: Code → Capture → Run |
| `f` | Open a "fix this" composer |
| `c` | Comment on the focused anchor |
| `⌘↵` | Send |
| `Esc` | Close the composer or peek |
| `?` | Show the keys |

There are no digit keys, because readers already lose screens to number buttons hit by mistake.

**At 390px:** the atlas becomes a full-height sheet showing the current goal, opened from the band. The panes become a sticky Claim | Code | Capture switch, with the claim line pinned above it. The before/now column stacks under each goal.

## 6. The three riskiest parts

1. **The atlas at 40 files and 8 findings.** Collapsed goals could hide exactly the "goal 2 lines" answer.
   - **Early test:** build a 40-file fixture and the 26-file pipeline. Without clicking, readers should answer "which files and lines are goal 2" and "what is mechanical" from the atlas in under 10 seconds, at least 5 of 6 times.
   - **Fails if:** the answers don't improve over the current end-of-Summary list.
2. **A 480px claim pane.** Long findings, behaviour rows and sequence pictures will scroll inside it, which could push the code-beside-claim benefit off screen.
   - **Early test:** render pipeline step 1. Title, verdict and actions must sit above the claim pane's fold, and the finding line must be visible in the code pane.
   - **Fails if:** the fabricated-finding catch rate falls below 4 of 6.
3. **Captures behind a tab.** A capture behind a Code/Capture tab may go unopened, and then it stops overriding the claim.
   - **Early test:** count capture views on steps that cite one.
   - **If under half:** default the evidence pane to Capture when the finding or row is "contradicted by its capture" or seen running.

**For the implementation worker:** keep the existing tokens, the 11–19px scale, the `--display`/`--body`/`--mono` fonts, the `.severity` and verdict styles, and the 3–5px radii. Panes are separated by `--rule` lines only, never cards.

**Still open:** whether a second reader's dispute should reorder the queue, and whether there is a usable floor between 390px and 1440px. I propose two panes at 1024px, with the atlas as an overlay.

Impeccable found setup issues in your project. Run `/impeccable doctor` to see them. Fixing them lets Impeccable catch design problems as you build.