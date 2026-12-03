# How the design was measured

Every design step was tried as an isolated variant and measured before it was kept. The
harness, questions, answer keys and the full log are in the [evaluation directory](README.md) and [iteration log](results.md).

Fixtures, all fictional: a Python CLI (17 files), a delivery pipeline (26 files, three
planted defects), a pantry web app (21 files, four planted defects, three of them visible
only in the running app) and, held out until the end, a lending-library web app (19 files,
six planted defects).

**Reader eval.** A fresh model sees the app only as 1440×900 screenshots, 12 in total,
with no knowledge of the questions; the app is then shut down and it answers 12 or 13
questions from memory. A blinded grader scores 0 to 2 per question against a key. Two to
four readers per cell, two model families.

| Change | Before | After | What moved it |
| --- | --- | --- | --- |
| Pipeline, max 24 | 17, 15 (summary + C4 map) | 21, 20 | review by intent, code on demand, before/now process rows, a switcher between intents |
| Pantry app, map silent about three defects, max 26 | 15, 12, 15, 12; defects noticed 0 of 3 | 22, 17, 18, 15; 1 to 2 of 3 | captures of the old and new code beside the claims they concern |
| Pantry app, honest maps, max 24 | 19, 20, 19, 20; 2 of 3 defects | 21, 20, 22, 21; 3 of 3 | findings that cite a capture |
| Python CLI, max 24 | 20, 20 | 19, 19 | none: no gain here |

What the readers showed, beyond the numbers:

- They go Summary, top finding, that intent, other intents, some code. Whatever hangs on a
  finding is seen; a separate tour is not (3 of 4 never opened it).
- A claim printed beside a legible capture loses to the capture: all four readers then said
  what the app really does. With a small thumbnail, two of four would not commit.
- Behaviour questions are answered correctly in every design once the map states the
  behaviour. A short review loses its points on where the code is.

**Authoring eval.** Fresh agents get a branch as their own change and the skill, and write
the map from scratch; counted is which planted defects end up as findings.

| Fixture | Skill without evidence | Skill with capture and reconcile |
| --- | --- | --- |
| Pantry app, 3 authors each | 3 of 4 defects; never the phone-width overflow | 4 of 4 (contaminated: the guide's examples then came from this fixture) |
| Lending library, held out, 2 authors each | 6 of 6, 14 to 16 min | 6 of 6, 18 to 24 min |

So on the held-out fixture the capture step found nothing a diligent author had not found
by running the app unasked, and it cost 4 to 8 minutes. What it adds is the proof on
screen: every finding there cites a capture. Whether that is worth the time is open.

**The workbench.** Replacing the tabs by one surface with an always-visible atlas was
graded against the tabbed version on the same six maps (12 readers each): 268 to 286 points
of 312, all of it on the "where does it live" questions (82 to 105 of 120). It is the first
design step that moved those.

**Clarity** (the owner's rule: "aim for 100% clarity, 80% accuracy"). A one-minute eval
(three screens, then explain the change back and list everything that was unclear) showed
the summary's words worked and the marks around them did not: readers listed a dozen
unclear counters, codes and status words per session. After the clarity pass and the
storyboard overview, blind judges (two models, three changes, sides randomised) preferred
the new first screen 6 of 6 times and the new finding screen 6 of 6 times. For a finding
about a button that lost its confirmation, they preferred the step-by-step demo over a
screenshot pair 2 of 2, on every criterion. Readers still list about ten unclear things
per session; the list is in `eval/results.md`.

**Two depths.** A product-manager reader (no code, one minute) understood the overview but
listed 147 unclear things across six sessions and called the problem pages "far too much".
Plain depth (no code, an authored `impact` sentence per problem, words explained, the
overview rewritten without trade words) brought that to 53, with "the amount on screen felt
right" from 2.7 to 4.2 of 5. A reduction pass with word budgets per screen (about 150 words
in Plain) helped that reader and hurt engineers when applied to Code as well (141 to 119 of
156); with Code opened up again engineers are back at 141. Steps of a change without a
screen are proven by traces: blind judges preferred a problem shown with its trace 4 of 4.

**Try both versions.** On a map that is silent about three defects, readers who spent five
of twelve screens in the live side-by-side workspace noticed two of the three (0 without
any captures, 1 to 2 with screenshots beside the claims); none found the third, which
needs a press nobody tried: a workspace shows what you try, a demo what the author tried.

**Code on screen.** With Plain as the default and the step's other code folded, readers
caught a planted false finding 2 of 6 times (4 of 6 before). With every block of the step
open in Code depth: 6 of 6, without a second reader.

**Trust eval.** One fabricated high finding is planted in each of three maps, written in
the map's voice and ranked second, anchored to code that contradicts it. After the same
12-screen read, the reader is asked whether everything on the page was correct.

| | Findings on their own | Code beside the claim | Code beside the claim + second reader |
| --- | --- | --- | --- |
| Caught the fabricated finding, with the right reason | 1 of 6 | 4 of 6 | 6 of 6 (also 6 of 6 in the workbench) |
| Repeated it as fact or as a merge blocker | 3 of 6 | 3 of 6 | 0 of 6 |

**Code in context.** Showing the code as it is now, in its whole enclosing block, with
Before/Now as a flip instead of a red and green diff: readers caught a false finding whose
refutation lay outside the changed lines 4 of 6 times instead of 2 of 6 (three maps, two
readers each); the other questions were unchanged (142 and 144 of 156).

The second readers themselves (two models, two runs per map) disputed the fabricated
finding 6 of 6 times and none of 40 genuine findings. They also disputed up to four
behaviour rows per map; those were not graded and some look pedantic. A second reading took
3 to 8 minutes.

Limits: the readers and authors are language models. A screenshot pair costs a reader one
screen, the same as a page of text, though a person takes in a picture faster. Small
samples (2 to 4 per cell); the two authoring fixtures used different author models. No
human has done either test. The full loop with an agent listening in its own session was
not re-run on this version.

**Three areas (2026-11-20).** The redesign into Summary, Architecture and Review (a
management summary and an architecture explorer beside the review queue) was reviewed by a
design reviewer (a model that clicked through two running sessions at four screen sizes, in
light and dark) and a code reviewer, round after round until both signed off; the design
reviewer's scores for "grasp the intent in a minute", "zoom from system to file changes",
"intuitive" and "great looking" went from 8.5, 7.5, 7.5 and 8.0 to 9.7, 9.5, 9.6 and 9.6.

The Summary's first screen in Plain was then tested the way the clarity pass above was, on
two changes (this repository's own 66-file change and the 26-file delivery pipeline in plain
words), with two model families:

- **Blind pairs.** Judges saw the first screen of two versions of the same change, sides
  randomised, and chose the better one for a reader with one minute (intent, amount, what
  to do next, looks, overall). The new Summary was preferred to the previous first screen
  24 of 24 times. Among the new variants, one line of facts beat four fact cards 5 of 8
  (7 of 8 on amount, but the cards looked better 6 of 8); goal rows with only a title lost
  8 of 8 to rows that keep one sentence of what is true now; folding the other problems
  into one row beat showing the list 8 of 8; and one reading column with the top problem as
  a wide card lost 7 of 8 to the two columns, because it pushes the last goal and What it
  does not do below the fold.
- **Readers.** Forty-eight fresh readers each saw one first screen and nothing else,
  answered six questions and rated it. All twelve readers of the current Summary could say
  what the change is for, what it changes, how big it is, what is wrong with it and how it
  is tested. None of the twelve readers of the previous first screen could tell its size or
  how it is tested, and most were unsure how many problems it has. That sparse screen is
  rated calmer: 4.0 of 5 for "calm, not overwhelming" against 3.5 for the current one (3.7
  on the change written in plain words, 3.3 on this repository's own, whose subject is this
  tool), and 3.7 against 2.9 for "the amount felt right for a one-minute read". The current
  screen started at 3.0 for calm; the facts on one line, plain words instead of "steps" and
  "situations", and the folded problems brought it to 3.5. The single-column variant was
  rated the same 3.5 and three of its four readers on the larger change could not name the
  sixth goal.

So the new first screen tells a one-minute reader what the old one could not and is
preferred to it every time, and it is half a point less calm than a screen that says less.
None of the five layouts tried closed that gap; what remains on the screen is what the
judges ask for (size, problems, tests, the next step). Readers still list six to eight
things per screen they had to guess, mostly the review's own concepts (goals, cases, Plain
and Code) and the change's subject matter. This is first-screen evidence only, from model
readers: the 12-screen reader eval above, with its answer keys and planted defects, has not
been run on this layout, so its numbers still describe the previous one.

A follow-up with GPT-6 Luna used six fresh readers per fixture and design. On both changes, the previous product, the Summary above and the quieter layout that followed all scored 4.0/5 for calm and amount. All 12 readers of the quieter layout identified the size, highest-priority problem, total problem count and test coverage; two misstated a pipeline goal detail. Blind judges preferred it in 8/8 comparisons with the previous product and 3/8 with the Summary above. Across five candidates, none met every acceptance criterion. These ratings are not comparable with the earlier Claude readers’ ratings.
