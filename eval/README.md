# Evaluating Patchtour

The [blind study](blind-study/README.md) contains eleven completed reviews of public Git changes. Each numbered directory includes a map, the upstream diff, recorded evidence, and a `source.txt` identifying the original project and revisions. The upstream material retains the license notices in that case directory (`LICENSE`, `COPYING` or their variants). The study predates the Patchtour rename. Its screenshots, transcripts, CLI output, and scratch paths show the project’s name at the time, ChangeMap.

To inspect a case offline, run these commands from the repository root.

```sh
node bin/patchtour.js check eval/blind-study/06
node bin/patchtour.js export eval/blind-study/06 -o "$(mktemp -d)/review.html"
```

With `agent-browser` and its browser installed, `node test/density.mjs` measures visible words and controls in the bundled Jinja and p-queue reviews. Pass a session directory to use a different sample containing at least one goal with a finding. Add `--all` to walk every review step.

## Running a reader study

The [reader protocol](reader.md) gives a fresh reader a browser, a limited number of screenshots and a closed-book questionnaire. The [study log](results.md) and [design history](design-history.md) record earlier experiments. Some of those experiments used local fixtures outside this checkout.

Use a separate run ID and port for each reader. The scripts keep study material under `work/eval/` by default. You can set `PATCHTOUR_EVAL_DIR` to an existing directory to run a study elsewhere. This example prepares one run with the bundled Jinja review.

```sh
export PATCHTOUR_EVAL_DIR="$(mktemp -d)"
variant="$PATCHTOUR_EVAL_DIR/variants/current"
mkdir -p "$variant/sessions" "$PATCHTOUR_EVAL_DIR/questions"
ln -s "$PWD" "$variant/patchtour"
ln -s "$PWD/eval/blind-study/06" "$variant/sessions/jinja"
echo 'How did assignments to namespaces change?' > "$PATCHTOUR_EVAL_DIR/questions/jinja-questions.md"
eval/setup.sh reader1 current jinja 46123
eval/watch.sh 600
```

Give the reader the `readers/reader1` directory printed by setup and the reader protocol with its port and ID filled in. The watcher stops the server and delivers `questions.md` once the reader creates `EXPLORED` in that directory. If you end a run early, use `node bin/patchtour.js stop "$PATCHTOUR_EVAL_DIR/sessions/reader1"`.

Supply `questions/<case>-questions.md` in the workspace or use a case name from the [bundled question sets](questions). Keep the [grading instructions](grader-prompt.txt) and answer keys with the grader. For authoring evaluations, give a separate agent a fixture branch and the Patchtour skill, then compare its validated map to the planted defects in the answer key.
