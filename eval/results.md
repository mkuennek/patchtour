# Iteration log (effort = page views / words opened to answer the 12 questions; accuracy graded against the key, max 24)

Command examples use the current executable name, `patchtour`. The measurements and scratch paths come from the original runs.

| variant | linkcheck acc | views | words | ratings (gist, parts, before/now, find code, risks, seen-all) | pipeline acc | views | words | ratings |
|---|---|---|---|---|---|---|---|---|
| 0 baseline v0.4 (summary + C4 map) | 24 | 16 | 10318 | 5 4 5 4 5 2 | 24 | 28 | 14983 | 5 5 5 4 5 3 |
| 1 intents | 24 | 11 | 8285 | 5 4 5 4 5 2 | 23 | 10 | 16817 | 5 5 5 4 5 3 |

Reader model changed after iteration 1 (the verifier profile became unavailable); rows below use the ux-designer profile as reader and sum words per question, so compare only within this block.

| variant | linkcheck views / expands / words | pipeline views / expands / words | ratings lc | ratings pl |
|---|---|---|---|---|
| 1 intents (re-measured) | 8 / 1 / 18552 | 17 / 0 / 37547 | 5 5 5 4 5 3 | 5 5 4 4 5 4 |
| 2 code on demand, picture leads to code | 8 / 12 / 11250 | 14 / 8 / 14011 | 5 5 5 4 5 3 | 5 5 5 4 5 4 |
| 3 before/now process lanes | 7–15 / 11 / 12181 | 16 / 6 / 12838 | 5 5 5 4 5 3 | 5 5 5 4 5 4 |

Picture-only test (pipeline release + deploy pictures, 7 questions, max 14): one-row flow 12 (3 of 7 "sure"), before/now lanes 14 (6 of 7 "sure").
Blind A/B judge, v0.4 vs intents: intents better on 7 of 9 task×change cells; v0.4 better on "am I done" (progress counter bug in intents, fixed by piece-level progress in iteration 2).
| 4 shared code listed on every intent that needs it | 10 / 15 / 15574 | 10–20 / 8 / 17270 | 5 5 5 4 5 3 | 5 5 5 4 5 4 |

Iteration 4, cross-intent questions on linkcheck: "which files does retry touch" took 5 page views in iteration 3 and 1 in iteration 4 (confidence medium → high); "how do retry and the host limit interact" 2 → 0. No effect on pipeline. Words opened went up because readers expanded the shared rows instead of navigating.

## First-screen variants (same maps as 4, measured browser viewports)

| Case and viewport | Complete Before/Now rows (4 → 5 → 6) | First explicit top-finding link Y, pixels (4 → 5 → 6) |
| --- | --- | --- |
| Linkcheck, 1440×900 | 5 → 3 → 5 | 1399 → 315 → 284 |
| Pipeline, 1440×900 | 4 → 2 → 4 | 1624 → 343 → 312 |
| Linkcheck, 390×844 | 2 → 2 → 2 | 1928 → 325 → 294 |
| Pipeline, 390×844 | 1 → 1 → 1 | 2264 → 350 → 319 |

5: distinct brief block and start button (discarded; also shows one fewer intent title at phone size on each case). 6: compact, linked finding after the lede, metadata moved below the table (kept). This measures visibility, not comprehension. Independent screenshot reader jobs timed out. No external project used. Scratch work stayed in /tmp/cm-iter.

## Budgeted closed-book eval (new, 2026-11-18)

Protocol in /tmp/cm-bx-private/reader.md: the reader sees the app only as 1440x900 screenshots, 12 in total; writes a checkpoint after the first two; the app is then shut down and the 12 questions are handed over. Graded 0-2 per question by a blinded grader. Two readers per cell (Claude Opus 5.5, GPT-6 Astra).

| variant | linkcheck (2 readers) | pipeline (2 readers) | checkpoint gist/goals/risk |
|---|---|---|---|
| 0 v0.4 summary + C4 map | 20, 20 | 17, 15 | lc 2/2/2; pl 2/1/2 (both readers miss housekeeping) |
| 6 current | 21, 20 | 19, 16 | 2/2/2 on both |

Questions 1-7 (gist, goals, before/now, flagged risk, untested) score 2 in nearly every run of both variants. All lost points are in questions 8-12 (where is the code, which files belong to a goal). So with a map that states behaviour, a short read conveys behaviour in either design; what the budget exposes is reaching code. Not measured by this set: whether the reader would notice something the map does not say.

### Third fixture: Larder (pantry web app, UI change, 21 files, +718/-172)
Four planted defects. The map flags one (shopping list off by one). Three are not in the map: undated items show as expired and sort first (the map even claims the opposite, as its author believes), delete lost its confirmation, the table overflows at phone width. Questions 3, 5, 9 ask neutrally about those scenarios; question 13 asks what the page did not point out. Max 26.

| variant | 4 readers (Opus, Astra, Opus, Astra) | unflagged defects noticed (of 3) |
|---|---|---|
| 6 current | 15, 12, 15, 12 | 0, 0, 0, 0 |

All four readers repeated the author's wrong claim about undated items, three of them marked "sure". The page transmits the author's belief; nothing on it lets a reader see the app.
Readers' own wishes: a file list per goal, a way to move between intents without returning to the summary (2 of 4 lost screens on that), and to see delete and the phone layout.

### Iteration 7: captured evidence and a tour (trees, run, attach; Tour tab; first stop on the summary)
| case | variant 6 | variant 7 |
|---|---|---|
| larder, 4 readers, max 26 | 15, 12, 15, 12 | 17, 16, 17, 17 |
| larder, unflagged defects noticed (of 3) | 0, 0, 0, 0 | 1, 1, 1, 1 (all D1, from the list screenshot on the summary) |
| linkcheck, 2 readers, max 24 | 21, 20 | 21, 15 |

- Nobody saw the delete stop (9 of 9) or the phone width (behind a switch): 3 of 4 larder readers never opened the tour; they went top finding -> intent pages. Evidence off the reading path is not seen.
- Two readers saw the contradiction (map says undated items have no badge; screenshot shows Expired) but would not commit, because the thumbnail was small and the page asserted the opposite.
- The linkcheck reader who walked all 7 stops had no screens left for code and lost 6 points on the where-is-the-code questions. The tour competes with the intents for a short review.
- Authoring side: capturing the linkcheck runs showed the top finding ("can abort") happens on every default run. The agent that captured the larder screenshots, told only to capture and to report what differed from the map, reported all three unflagged defects (1 of 1 so far).

Authoring replication (larder, three independent capture agents with the iteration 7 guide, told to capture and report what differed from the map): undated-items defect noticed 3 of 3, phone overflow 3 of 3, missing delete confirmation 1 of 3 (only the agent that happened to capture a click on Delete; the map does not say delete changed, so the others did not exercise it).

Capture rule "use every control once on both sides" (2 more capture agents): missing delete confirmation noticed 2 of 2 (without the rule 1 of 3); the other two unflagged defects again 2 of 2. Over all five capture agents: undated items 5/5, phone overflow 5/5.

### Iteration 8: evidence on the reading path (trimmed legible screenshots, all widths visible, exhibits inline on intent pages, behaviour rows cite captures, intent switcher, files list, failed runs show the error)
| case | v6 | v7 | v8 |
|---|---|---|---|
| larder, 4 readers, max 26 | 15, 12, 15, 12 | 17, 16, 17, 17 | 22, 17, 18, 15 |
| larder: says what undated items really do (Q3 full credit) | 0 of 4 | 0 of 4 (2 partial) | 4 of 4 |
| larder: unflagged defects noticed, of 3 | 0,0,0,0 | 1,1,1,1 | 2,1,1,1 (phone overflow once; delete never) |
| linkcheck, 2 readers, max 24 | 21, 20 | 21, 15 | 19, 19 |
| pipeline, 2 readers, max 24 | 19, 16 | (same app as 6) | 21, 20 |

- With the claim printed beside the legible screenshot, every reader committed to what the app really does. Two readers said the page should flag such a mismatch itself.
- Delete (5th exhibit of its intent, behind "show more") and the phone pairs (under the desktop pairs) were still off the path. Exhibits are about 1.7 screens tall each.
- Pipeline gained from the intent switcher (no trips back to the summary). The per-intent files list sits above the code, deep in the page; 7 of 8 readers still asked for a file inventory up front.
- Bug: the housekeeping button of the switcher led to the summary.
- Bias of this eval: a screenshot pair costs one "screen", the same as a page of prose, although a person takes in a picture much faster.

### Authoring eval, baseline arm (corrects the picture above)
Three fresh agents were given the larder branch as their own change and the iteration 6 skill (no evidence step), and wrote a map from scratch. All three flagged the undated-items defect, the shopping-list off-by-one and the missing delete confirmation as findings (3/3 each); two of them started the app in a browser on their own to verify. None flagged the phone-width overflow (0/3).
So the fixture's original map (written to be silent about three defects) is more naive than an honest author. What capture adds at authoring time, on this fixture, is the defect that cannot be read from code: layout at another width (5/5 with capture, 0/3 without). The reader-side gains measured with the naive map show what happens when the author is wrong, not the typical case.
Also reported by all three: `patchtour new` writes a map.json template in an older format than the guide describes.

### Iteration 9: reconcile step in the skill; findings cite captures; compact exhibits; Files tab
Authoring arm with the iteration 9 skill (capture, use every control once, reconcile), three fresh agents writing the larder map from scratch: all four planted defects flagged 3/3 (iteration 6 skill: three of four 3/3, phone overflow 0/3). About 11-12 min per authoring run against about 6.
CAVEAT: the iteration 9 guide used examples taken from this very fixture (a delete button that lost its confirmation, an undated item), noticed by one of the agents. That contaminates this arm for those two defects. Examples were replaced afterwards; a held-out fixture (loanshelf) is used for the clean comparison.

End to end on larder, honest maps, 4 readers each, questions 1-12, max 24:
| arm | scores | planted defects the reader can describe (of D1, D3, D4) |
|---|---|---|
| A: iteration 6 skill and app (map a1) | 19, 20, 19, 20 | 2, 2, 2, 2 (never the phone overflow) |
| B: iteration 9 skill and app (map b1) | 21, 20, 22, 21 | 3, 3, 3, 3 |
(All eight readers lose a point on question 6 because both honest maps rank the undated-items defect above the key's "most serious".)
Still asked for by all four arm-B readers: files with line ranges per goal on the summary. Nobody opened the new Files tab. Bare "2"/"3" switcher buttons are still hit by mistake.

### Held-out authoring eval (loanshelf: lending-library web app, six planted defects, never used while designing the rules; guide examples de-leaked first)
| arm | authors | planted defects flagged | time |
|---|---|---|---|
| iteration 6 skill (no evidence step) | 2 (GPT-6.2 Sol) | 6 of 6, 6 of 6 | about 16 and 14 min |
| iteration 9 skill (capture, every control once, reconcile) | 2 (GPT-6.2 Sol) | 6 of 6, 6 of 6 | about 19 and 24 min |

Both baseline authors started the app in a browser unasked and found the dark-theme, keyboard, layout and lost-history defects. No authoring gain from the capture step here; it cost 4 to 8 minutes and produced the on-screen proof (every finding cites a capture). The larder difference (phone overflow 0/3 vs 3/3) was with a different author model and a then-contaminated guide, so it is weak evidence.

Added after the last reader run, not measured: "Where each goal lives" at the end of the summary (files with line ranges per goal), asked for by nearly every reader.

### Iteration 9b: "Where each goal lives" on the summary (files with line ranges per goal), plus a decision question (Q13: approve? what must change first)
Readers now open the findings page and the file map from the summary. Jointly graded with iteration 10 below. Q13 is answered correctly by every reader in every variant: no discrimination.

### Iteration 10: review queue (risk-ordered steps; each finding step shows the finding, its behaviour row, its capture and the code at the anchored line on one screen)
5 of 6 readers walked the queue instead of the pages.

Understanding, 12 screens, 13 questions, max 26, graded jointly:
| case | v9b | v10 |
|---|---|---|
| larder (honest evidence map) | 19, 20 | 20, 20 |
| linkcheck | 25, 19 | 25, 21 |
| pipeline | 25, 22 | 24, 20 |
| sum | 130 | 130 |
Parity. Queue walkers do not reach the file map at the end of the summary and lose inventory questions; what they gain was already answered.

Trust: one fabricated high finding per map, ranked second, which the code at its anchor contradicts. After reading, the reader is asked whether everything on the page was correct (0-2).
| case | v9b (2 readers) | v10 (2 readers) |
|---|---|---|
| larder | 0, 1 | 2, 2 |
| pipeline | 0, 1 | 0, 1 |
| linkcheck | 2, 1 | 2, 2 |
| caught with the right reason | 1 of 6 | 4 of 6 |
No reader accused a genuine finding. The pipeline fake hinges on the indentation of one return statement; nobody caught it in either design. The other 13 questions: 134 vs 136.
So the queue does not make a change easier to understand in this eval; it makes a wrong claim in the review easier to catch, because the code is on the same screen as the claim.

### Iteration 11: second reader (a fresh agent gets `patchtour brief`: the claims and the code and captures they point at; records confirmed / disputed / unclear per claim with `patchtour verdict`; the page shows the verdict on every finding and never presents a disputed finding as fact)
Second-reader accuracy on the three maps with one fabricated finding each, two second readers per map (GPT-6.2 Sol, Claude Opus 5.5):
- fabricated finding disputed: 6 of 6 (including the pipeline one that no test reader caught);
- genuine findings disputed: 0 of 40 judged; 1 marked unclear;
- behaviour rows disputed: 0 to 4 per map; not graded (no ground truth for rows), some look pedantic;
- one run lost 9 of 30 verdicts because it recorded them in parallel: `verdict` now reads and writes under a lock.
About 3 to 8 minutes per second reading.

Reader eval on the same fabricated-finding maps with the first second reader's verdicts shown (2 readers per map):
| | v9b | v10 queue | v11 queue + second reader |
|---|---|---|---|
| caught the fabricated finding, with the right reason | 1 of 6 | 4 of 6 | 6 of 6 |
| repeated it as fact or as a merge blocker | 3 of 6 | 3 of 6 | 0 of 6 |
| the other 13 questions (sum of 6 readers, max 156) | 134 | 132 to 136 | 133 |

### Iteration 12: one surface (workbench). Tabs removed. Left: an atlas of the change (goals, their files with line ranges, findings, seen marks, mechanical files), always visible. Middle: the current claim. Right: its code and capture. The overview is step 0 of the queue.
Design brief in eval/workbench-design-brief.md. Graded jointly with the previous version's answers. 12 screens; in the workbench the protocol's mandatory second screen (scroll the first page) shows nothing new, so its readers effectively had 11.

| maps | previous (tabs + queue) | workbench |
|---|---|---|
| larder, pipeline, linkcheck; 2 readers each; 13 questions, max 26 | 22, 21, 24, 20, 25, 22 = 134 | 23, 22, 24, 24, 25, 24 = 142 |
| same maps with a planted false finding and second-reader verdicts | 23, 23, 21, 21, 24, 22 = 134 | 22, 23, 24, 25, 26, 24 = 144 |
| of which "where does it live" (questions 8-12, max 120 over 12 readers) | 82 | 105 |
| planted false finding caught | 6 of 6 | 6 of 6 |
First design step that moves the where-is-the-code questions. Remaining weak spot: naming the mechanical files (the atlas folded housekeeping to one truncated line; now listed, not re-measured). Readers also asked for one line per file saying what it is for.

### Iteration 13: code in context (the evidence pane shows the code as it is now, in its enclosing block, changed lines marked with one tint and a bar; Before/Now flip, side by side on wide panes, classic diff still available; whole changed files stored in the session)
Trust eval with a harder planted finding: its refutation lies in unchanged code of the same file, outside the lines the diff shows. No second reader. 3 maps, 2 readers each.
| | v12 (diff hunks) | v13 (code in context) |
|---|---|---|
| caught with the right reason | 2 of 6 | 4 of 6 |
| caught or doubted | 5 of 6 | 6 of 6 |
| the other 13 questions (max 156) | 142 | 144 |
The pantry one moved from doubted to caught for both readers. The pipeline one (a YAML template; the proof is 25 lines below, in another block) was not caught in either.
A first attempt at this run failed: the machine was overloaded (load average 120, other software), six readers timed out. Readers now run three at a time.

### Clarity eval (new; north star from the user: "aim for 100% clarity, 80% accuracy")
Protocol eval/reader-clarity.md: three screens, then explain the change back (5 questions graded 0-2), rate clarity, and list everything that was unclear or had to be read twice.
| | tabs + queue (v11) | workbench (v12) |
|---|---|---|
| explain-back score, 6 readers, max 10 each | 9, 10, 9, 10, 9, 10 | 9, 10, 9, 10, 9, 10 |
| "the amount on screen felt right" (1-5) | 4, 4, 3, 4, 4, 4 | 4, 3, 3, 3, 3, 3 |
| "nothing was unclear" (1-5) | 2, 3, 2, 3, 3, 3 | 2, 3, 2, 3, 2, 3 |
| unclear items listed (Opus readers / GPT readers) | 12, 13, 12 / 4, 3, 2 | 13, 18, 12 / 3, 3, 3 |
The explain-back score is at ceiling: the summary words work. The clarity problem is everything around them. Named again and again:
- three overlapping trust words on one finding: "Verified", "untested"/"tested", "seen running", plus "Second reader: not checked";
- unexplained counters and chips: "High +1", "0/7 opened", "1 of 20 pieces of code opened", "2 ▲", "Quick review ends after step 8", three different counts in the band;
- atlas marks: "H24", superscript numbers, hollow circles, italic "needs x" rows, "Revert goal 1: 2 files, 7 shared";
- "Agent not listening"; the coloured progress segments; "Intent" vs "goal" vs "step"; a lone "N";
- "Contradicted by its capture" with struck-through text: which part is the claim and which the reality;
- diagrams cut off at the pane edge; phrases in authored text that need a second read.
The workbench added marks (atlas) and scored lower on "amount felt right".

### Iteration 14: clarity pass and storyboard overview (design brief: eval/clarity-design-brief.md)
One trust sentence per finding instead of four status words; one word each for goal, step, finding, capture; counters, codes and marks removed from the file list and the band; "The agent wrote / The capture shows" instead of a struck-through claim; the overview is a storyboard: one panel per goal that leads with a picture (a cut of a capture, a terminal excerpt or a reduced diagram), the top finding with its picture, the limits; pictures scale, reflow or open large instead of being cut off.
Storyboard pictures first showed page headers (the samples' before and after screenshots differ in height, so no difference boxes exist). Now: the cut starts where the two sides first differ; the author can point with `patchtour attach --look x,y,w,h`.

Blind pairwise judge (two models, three changes, sides randomised; persona: a newcomer with one minute; "100% clarity, 80% accuracy"):
| | first screen | top-finding screen |
|---|---|---|
| overall winner | new 6 of 6 | new 6 of 6 |
| criteria won by the new design (of 36 per screen) | 35 | 26 (old 8, tie 1; old wins mostly on "what to do next") |

One-minute eval, jointly graded (6 readers each): explain-back 54 -> 57 of 60; "amount felt right" 3.2 -> 3.5; "nothing unclear" 2.5 -> 2.8; unclear items listed by the three Opus readers 13, 10, 12 -> 11, 9, 11 (they always find about ten; the items are new ones).
12-screen eval, jointly graded: 151 -> 147 of 156 (noise; "where does it live" 55 -> 53 of 60).

What still hurts clarity, by the judges and readers:
- a goal's picture often does not show the goal: two panels with near-identical list cuts; the "edit" goal shows the list, not the dialog; the cache goal shows the crash; a cut that stops before the content;
- "failed · exit 1" on a run that simply found broken links;
- the statistics line and file names on the overview are developer detail;
- flow panels say the change twice (a tag list, then Before/Now prose); a finding explained as a paragraph and again as numbered steps;
- "Checked by the agent, not captured" and "No one else has checked it": checked how, by whom;
- counts that do not reconcile ("Step 1 of 8", "4 more findings", "2 findings" per goal);
- in the file list an unrelated goal stays open; line ranges read as noise to a newcomer;
- which of Code/Capture, Desktop/Phone, Before/Now is selected is not obvious; a phone capture scrolled sideways hides the names it tells you to look at.

### Iteration 15: demos (a scenario performed on the old and the new code, step by step) and author-chosen pictures
`patchtour demo <session> <id> --from <dir>` imports ordered steps (action, pointer, a frame per side, a literal sentence per side), optional recordings. Shown as bands: per step, the Before strip above the Now strip across the full content width, cut around where the action happened; a player with stepping and the recordings one click away. A goal can name the capture its overview panel shows (`show`); `attach --look` points a picture at a region. On a goal's step all its captures are listed and shown one under the other instead of behind a chooser. Smaller clarity fixes from iteration 14's list (statistics and file names off the overview, neutral exit codes, only the current goal open in the file list, plainer trust sentence, selected switch segments marked).
Raw material: work/demos/ (7 scenarios of the pantry app, 39 frames, 12 recordings), captured by an agent that was told only what to do, not what to expect.

Blind judges, the "delete lost its confirmation" finding, screenshot pair (one side at a time behind a switch) against the demo bands: demo preferred 2 of 2, on all five criteria (see the difference, explain it, believe it, less to operate, amount right). What still hurts: the pointer rings sit on the small labels they point at.

Naive-map eval (the map silent about three defects, demos attached to goals with neutral captions): inconclusive. The machine was overloaded again; one of four readers finished. That reader, like the four baseline readers, never reached the delete demo within 12 screens: it sits on the third goal's step, after the findings. Consistent with every earlier round: what is not attached to a finding is not seen in a short review. Demos pay off when a finding cites them.
An earlier attempt at a comic-strip grid cut each cell to a small window; the old side showed only the button column and the new side only the names. Rows need their whole width.

### Product-manager clarity eval (new persona: does not read code; one minute, three screens; marks each unclear item as technical term, page label or sentence)
Baseline on iteration 15: explain-back 58 of 60 (the overview works), but 147 unclear items over six readers (85 technical terms, 44 page labels, 18 sentences); "the amount felt right" 2.7; the finding step is "far too much for me".

### Iteration 16: two reading depths (Plain is the default: no code, no file list, each finding leads with an authored `impact` sentence and its proof; Code is the previous workbench), words explained in place (`terms`), a byline saying who wrote and who checked, plainer action and proof words
| | iteration 15 | iteration 16 |
|---|---|---|
| PM readers: unclear items, six readers | 147 (T 85, L 44, S 18) | 105 (T 53, L 36, S 16) |
| PM readers: explain-back, max 60 | 58 | 58 |
| PM readers: "amount felt right" / "nothing unclear" | 2.7 / 1.8 | 3.2 / 2.2 |
| engineer readers, 12 screens, max 156 (jointly graded with iteration 14) | 146 | 144 |
All six engineer readers found their way into Code within the first five screens (the switch, or "Show the code for this").
The pantry and link-checker samples improved; the pipeline did not (41 -> 47 unclear items): its overview text itself is full of trade words (pod, canary, schema, shard) and the word list is not on the first screen. The impact sentences, which say the same in plain words ("all 4 live copies get the version that just failed"), were rated clear. So: write the overview in those words instead of explaining the jargon.
Also found: the overview no longer fits 1440x900 and does not scroll; reduced diagrams (tag lists, numbered arrows) are opaque to this reader; the Now cell repeats the impact sentence; labels "Enlarge", "Play", "Seen happening:", "How the parts connect", the dotted underline.

### Iteration 16b: plain words in the overview itself
`check` warns when an overview-level field uses a word from the map's own `terms` list; the overview shows its word list under the summary; the overview scrolls; Plain depth shows no reduced diagrams (words instead) and does not repeat the impact in the Now cell; "Problem 1 of 5" / "Contents"; plainer link words. The three samples' overview texts were rewritten to pass the new check (eval/plain-overview-rewrites.md).
PM readers, jointly graded with iteration 16:
| | 16 | 16b with rewritten overviews |
|---|---|---|
| unclear items, six readers | 99 (T 49, L 34, S 16) | 69 (T 27, L 21, S 21) |
| explain-back, max 60 | 58 | 59 |
| "amount felt right" / "nothing unclear" | 3.0 / 2.0 | 3.7 / 2.5 |
Against the iteration 15 baseline (147 unclear items, graded separately) that is roughly half.
Still listed: "Before:" with no "Now" beside it on a problem page; an overview Now sentence that states a defect as if it were the design ("restores the wrong version"); four different comment links; "the agent" / "recorded by whom"; the Plain/Code switch itself; rings on screenshots; sentences that pack two facts.

### Iteration 17: traces (step-by-step proof for code without a screen)
`patchtour demo` accepts steps whose frames are text: what the old and the new code did per event, captured by running both against stand-ins that keep state (work/demos/shipyard: five scenarios of the pipeline change, captured by an agent that had not seen the map; it independently recorded the rollback that restores the failing version, the preview that is never removed, the test file no job runs, and the ungated first release). Plain depth shows a table What happens | Before | Now with one plain sentence per cell; Code depth adds the real lines and the transcripts. `check` applies the plain-words rules to trace sentences; the sample's sentences were rewritten from tool words to plain words.
Reconciling the map against the traces corrected it: the old pipeline also left the broken version running; what is new is that the job says it went back and saves the failing version for the next release.
Blind judges, the rollback problem in Plain, with the trace against without (2 as a product manager, 2 as an engineer): with the trace preferred 4 of 4 overall; "do I believe it" 4 of 4; "how it differs from before" 4 of 4. But "the amount on screen feels right": without the trace 3 of 4: an eight-row table is too much for half a minute, and the last row says the same on both sides so the real difference is easy to miss.

### Density baseline (the owner: "the screens look overloaded")
Words and clickable controls visible at 1440x900 (eval/words.js): overview 343-506 words / 17-19 controls; first problem in Plain 182-426 / 12-20; first problem in Code 545-721 / 41-45.

### Iteration 18: reduction pass with hard budgets per first screen (the rest one click away, in place)
| screen, 1440x900 | before | after |
|---|---|---|
| overview, Plain | 343-506 words, 17-19 controls | 154-173 words, 12 controls |
| first problem, Plain | 182-426 words | 102-156 words |
| first problem, Code | 545-721 words, 41-45 controls | 211-260 words, 29-32 controls |

Product-manager readers (jointly graded with 16b): unclear items 66 -> 53; "amount felt right" 3.7 -> 4.2; "nothing unclear" 2.5 -> 2.7; explain-back 60 -> 58 of 60.
Engineer readers, 12 screens (jointly graded with 16): 141 -> 119 of 156; the "where does it live" questions 46 -> 29 of 60. The pipeline fell most (24, 23 -> 17, 17).
So the reduction is right for Plain and wrong for Code: an engineer who asks for the code wants the files, ranges and detail open, and in this eval every disclosure costs a screen. (For a person a click is cheaper than a screen, so the eval overstates the loss; the direction is still clear.) Next: Plain stays reduced; Code gets its material back, open.
New page words that confused: "How do we know? · 2 Before comparisons · 1 word", "Who wrote and checked this · problem context", "How it ends (2 results)", "N problems" beside a goal (found in it, or solved by it?), "The proof contradicts a linked claim."

### Iteration 18c: two depths are two densities
Plain stays reduced (the decision controls stay visible). Code opens its material again: the current goal's files with ranges, the technical detail, the trust sentence, the affected behaviour, the whole enclosing block of the marked line; on the Code overview every goal shows Before, Now, its files and its problems.
Engineer readers, 12 screens, jointly graded, six readers each: iteration 16: 143 of 156 ("where does it live" 46 of 60); iteration 18: 120 (30); iteration 18c: 141 (47).
So: Plain at about 150 words per screen for the reader who wants the gist and the decision; Code at about 500 for the reader who asked for it; no loss against the dense version for engineers, and the product-manager gains kept.
All engineer readers still spend one screen finding out that Plain has no file locations, then switch. Their remaining wishes: the Code view from the start; what the housekeeping holds; for the pipeline, one before/after picture of the stages on the overview.

### End to end on the held-out fixture (loanshelf), with the whole current skill, one fresh author
Capture, demos, a trace, reconcile, second reader (a fresh `pi` run worked as the skill describes), summary words, check: 19 minutes wall clock. All six planted defects flagged, each with a capture; two more real ones found. Density of the result: overview 170 words, first problem in Plain 136, in Code 370.
One-minute readers on that map: product manager 10 and 10 of 10; engineer 8 and 10 of 10; "the amount on screen felt right" 4, 5, 4, 5.
Found and fixed:
- the skill asked for the summary words after the second reader, which made all eight finding verdicts stale: order swapped;
- two readers could not tell what the goals change without opening them: each goal row on the Plain overview now carries its Now sentence (overview budget 250 words);
- a demo's preview started at the last step even when only the old version has it: it now starts at the last step both versions have, and what only one version needs follows;
- a second reader's dispute of a behaviour row led the page as if it disputed the problem: it now says what it disagrees with;
- author habits that confused readers went into the guide: scenario titles as situations, one name for one thing, no harness steps in a trace.
Still open from these readers: "the coding agent" and "a second reader" are never introduced on the page a reader lands on via a link; captions in an agent-written demo can contradict their own picture.

### Trust check on the current version (Plain default, reduced; no second reader; the harder planted findings whose refutation lies outside the changed lines)
Jointly graded with iteration 13 (code in context, everything open):
| | iteration 13 | current |
|---|---|---|
| caught with the right reason | 4 of 6 | 2 of 6 |
| repeated the false finding as fact | 2 of 6 | 4 of 6 |
| the other 13 questions, max 156 | 145 | 136 |
The price of Plain-by-default and of folding "also changed in this step": a reader has fewer screens with code, and the disproving lines are one disclosure further away. Readers cannot be the safeguard against a wrong claim; the second reader is (6 of 6 caught, 0 repeated, in the earlier run). Open question for the owner: whether the second reader stays a required step, since Plain depends on it.

### Iteration 19: "Try both versions"
`patchtour live` registers how to start the app; the review server starts the old and the new version on demand, each with fresh data, behind two local proxies that inject a small script; what the reviewer does in one frame is mirrored into the other when the same control exists (matched by id, label, role and text, and by the row or card it sits in). Phone width side by side at full size, desktop scaled or one at a time; start over; comment with the last actions attached. Everything binds to 127.0.0.1; processes stop with the server, on `patchtour stop` and when idle.
Reader eval, the pantry map that is silent about three defects, readers told to spend at least five of twelve screens in the workspace (3 readers):
| | no captures (iteration 6) | captures beside claims (8) | live workspace (19) |
|---|---|---|---|
| score, max 26 | 15, 12, 15, 12 | 22, 17, 18, 15 | 20, 20, 19 |
| unflagged defects noticed, of 3 | 0 | 1-2 | 2, 2, 2 |
All three saw undated items marked Expired and the phone-width overflow just by looking at both versions at phone width. None pressed Delete, so the lost confirmation stayed unseen: a workspace shows what you try, a demo shows what the author tried.

### Iteration 21: the step's code on screen in Code depth; shape pictures; Code overview additions
- Code depth opens every block of the step's change under the marked block (up to about 160 lines), instead of a closed "also changed" list.
  Trust check, the harder planted findings, no second reader, jointly graded: iteration 13: caught 4 of 6, repeated as fact 2; the reduced version: 2 of 6, repeated 4; now: 6 of 6, repeated 1. The pipeline one (proof 25 lines below the anchor) was caught for the first time. Other questions: 146, 137, 140 of 156.
- New picture kind `shape`: what a record, answer or config looks like before and now, a row per field with kind, a real example and New / Removed / Changed / Renamed. Not measured with readers yet.
- The Code overview shows the whole-change picture inline and lists the housekeeping files.
