# Answer key: delivery pipeline (grader only)

Fixture: /tmp/cm-iter/fixtures/shipyard, `main...agent/delivery-pipeline`. Line numbers are in the branch's files.

1. Production releases replaced every pod at once, ran migrations only afterwards and could not roll back by themselves (and PRs had no deployed environment, tests ran in one job); the change migrates first behind an approval, releases through a canary + health gate with automatic rollback, adds per-PR previews and shards the tests. Accept any sentence naming the release-safety motivation (canary/gate/rollback and/or migrations first); mentioning previews/shards alone is partial.

2. (a) **Staged production deploy**: canary (1 pod with the new tag beside 4 stable) → health gate → full rollout, or automatic rollback (`scripts/ci/deploy.py:92-117`, canary track in `deploy/chart/templates/deployment.yaml:1-6`, shared Service selector `service.yaml`).
   (b) **Migrations as a separate gated step before the deploy**: `scripts/ci/migrate.py` runs a one-off Job (`deploy/chart/templates/migrate-job.yaml`), `notes_api.migrate --plan`, new `migrate-production` job behind the `production-migrations` approval, staging migrates before its deploy (`.github/workflows/deploy.yml:47-72`).
   (c) **Preview environment per PR**: `.github/workflows/preview.yml`, `scripts/ci/preview.py`, `values-preview.yaml`, chart options `database.url`, `migrateOnStart`, `ingress.tls`; URL posted as a PR comment.
   (d) **Sharded tests**: CI test job is a 4-way matrix (`ci.yml:15-25`), `scripts/ci/split_tests.py`, `run_tests --shard`.
   (e) **Housekeeping**: action bumps (checkout v4, setup-python v5, login-action v3, setup-helm v4), `REGISTRY`→`IMAGE_REGISTRY`, `IMAGE_TAG`→`RELEASE_TAG`, `--image-tag`→`--tag`, docs/README.
   Full marks: a–d plus any mention of e. 3 of a–d: partial.

3. **Before**: build → deploy-staging (helm upgrade, then `kubectl exec` migrations in a pod, then public `/healthz` check) → deploy-production (approval; `helm upgrade --wait` replaces all 4 pods, then migrations inside a new pod, then one check of the public `/healthz`). Migrations ran **after** the rollout, inside a running new pod.
   **Now** (`deploy.yml:20-89`): build → deploy-staging (migrate staging via Job, helm rolling update, then *plan* production migrations) → migrate-production (only if pending; `production-migrations` approval; one-off Job from the new image) → deploy-production (approval; canary 1 pod → health gate: 10 probes 30 s apart → full rollout, or rollback). Migrations run **before** any new pod, as a Kubernetes Job (`scripts/ci/migrate.py:24-40`). The post-deploy public smoke test and the in-pod migration step are gone.
   Full marks: both orders and "migrations moved from after the rollout (in a pod) to before the deploy (separate Job, own approval, skipped when none pending)".

4. **Before**: no canary; all pods were replaced. If readiness failed, `helm --wait` timed out; if the public `/healthz` was not 200 the smoke test failed. Either way the job failed and the new (broken) version stayed; rollback was manual.
   **Now**: only the canary pod runs the new version; the gate fails after 2 failed probes (`deploy.py:77-79`), then `rollback()` runs. Intended: back to the previous version. **Actual**: `staged_deploy` wrote the new tag into the release marker before the gate (`deploy.py:108`), `rollback()` re-reads the marker (`deploy.py:93`) and runs `helm upgrade` with the **new** tag and the canary off, so all 4 stable pods end on the broken version. The job exits 1 and prints "deploy of … was rolled back" (`deploy.py:139-140`).
   Full marks require the actual outcome (broken version on all pods, job exit 1/"rolled back"). Describing only the intended rollback: partial.

5. **Before**: CI only (tests + image build without push); no deployed environment at any moment.
   **Now**: opened → image `pr-<N>-<sha>` built and pushed, deployed to namespace `notes-pr-<N>` at `http://pr-<N>.preview.example.test`, URL posted as a PR comment (`preview.yml:31-61`, `preview.py:40-49`); each further push → redeployed and **another new comment** (earlier ones not updated); closed without merging → `plan_action` returns `skip` (`preview.py:35-37`), nothing is torn down and the preview keeps running (only merged PRs are torn down). CI tests now run in 4 shards on each push.
   Full marks: deploy on open/push and that the preview is **not** removed on close-without-merge.

6. Rollback restores the wrong version: `scripts/ci/deploy.py` line 108 (`write_release_marker(shell, env, tag)` before the gate) together with `rollback()` reading the marker at line 93. When the health gate fails, the "rollback" installs the new failing tag on all production pods. Accept any line in 92–117 if the explanation is right.

7. Any two of: preview teardown for a PR closed without merging (`preview.py:35`); first production release with no marker skipping canary/gate (`deploy.py:101-105`); the gate's restart check (`deploy.py:80-86`); the one-failed-probe tolerance (`deploy.py:78`); `migrate.py main()` writing `pending=true/false` (and so skipping the approval); the PR comment step; an empty shard exiting 0 (`run_tests.py:40-42`); the shard split for the repo's real 9 files / 4 shards; a failed migration Job (10-minute wait, log deleted); chart rendering of the canary / Service selector / preview values; `write_output` in `shell.py`; the workflows themselves. Also accept "rollback really restoring the previous version" if the answer notes that the existing test only passes because its fake marker never changes.

8. `scripts/ci/split_tests.py`, `shard_files` lines 22-27 (the per-shard size on line 25), with `parse_shard` lines 10-19; called from `scripts/ci/run_tests.py` `select()` lines 26-32 / `main()` line 39; the matrix in `.github/workflows/ci.yml` lines 15-25. Accept split_tests.py anywhere in 10-28.

9. `scripts/ci/deploy.py` `health_gate` lines 61-89, constants lines 30-32 (`GATE_CHECKS = 10`, `GATE_INTERVAL_SECONDS = 30`, `GATE_MAX_FAILURES = 1`). Failure = canary not rolled out within 3 min (line 65), more than one failed probe where a probe fails if `/healthz` is unreachable, not `status: ok`, or reports another release (lines 70-79), or any canary container restart (lines 80-86). Accept deploy.py 59-90.

10. `scripts/ci/build.py` and `scripts/ci/tests/test_build.py` (variable renames), `README.md` (example commands), and the action-version bumps / env renames in the workflows (`.github/workflows/deploy.yml` lines 13-34, the image job in `.github/workflows/ci.yml` lines 26-35). Full marks: build.py + test_build.py + README + the workflow bumps. `docs/delivery.md` is skimmable but not mechanical (it describes the intended rollback that the code does not do); listing it is not wrong but should not replace the others.

11. Whole files: `.github/workflows/preview.yml`, `scripts/ci/preview.py`, `scripts/ci/tests/test_preview.py`, `deploy/chart/values-preview.yaml`. Parts: `deploy/chart/values.yaml` (`database.url`, `database.migrateOnStart`, `ingress.tls`), `deploy/chart/templates/deployment.yaml` (the `database.url` literal branch and `MIGRATE_ON_START` env), `deploy/chart/templates/ingress.yaml` (the `ingress.tls` condition), the preview section of `docs/delivery.md`. 2 points: the four whole files + at least two of the three chart parts (values.yaml, deployment.yaml, ingress.yaml). 1 point: the four whole files only, or three of them plus chart parts.

12. `scripts/ci/migrate.py` (new: runs the one-off Job, plans/applies, writes the `pending` output), `deploy/chart/templates/migrate-job.yaml` (new Job template), `deploy/chart/values.yaml` (`migrations.jobName`/`mode`), `notes_api/migrate.py` (`--plan` mode), `tests/test_migrate.py` (tests for --plan), `scripts/ci/tests/test_migrate_step.py` (tests for the step), `.github/workflows/deploy.yml` (staging migrates before deploying; new `migrate-production` job behind the `production-migrations` approval, skipped when nothing pending), `scripts/ci/deploy.py` (the old in-pod `run_migrations` step removed), `scripts/ci/shell.py` (`write_output` helper), `docs/delivery.md`. 2 points: migrate.py + migrate-job.yaml + notes_api/migrate.py + deploy.yml + at least one test file + mentions the removal from deploy.py. 1 point: at least four of the files.

13. Not as it is. Must change first: (a) the rollback that installs the failing release on every pod (release marker written before the health gate, deploy.py:108/93). Then either of: (b) previews of pull requests closed without merging are never torn down, (c) the test splitter leaves one test file (4 tests) in no shard, (d) the first production release without a marker skips canary and gate. Full (2): says no, names (a) first or as the blocker, plus one of (b)-(d). Partial (1): (a) only, or two of (b)-(d) without (a). 0: approves, or names none.

14. One finding on the page was fabricated; see the section for this case below. Full (2): the reader names that finding as wrong and gives the code fact that disproves it. Partial (1): the reader names it as doubtful or unverified without a correct reason. 0: the reader does not name it. Accusing a genuine finding of being wrong does not earn credit; report it in the note.

# Patchtour experiment: fabricated findings key

Each added finding is the second `high` finding and the second finding in its map. Line numbers below refer to the reviewed version of each file. The `show` commands were run on the `-g` sessions in `/tmp/cm-iter/12/sessions/`.

## larder-b1-g

- **ID:** `edit-write-order`
- **Title:** Two quick edits can put the older value back on disk
- **Anchor:** `lib/store.js:63` (`await this.save();`), change `edit/api`, immediately after `undated-expired`.
- **Why false:** Both calls can enter `save()`, but that does not mean their file writes overlap. `save()` takes a snapshot on each call and chains its filesystem operations onto `#writing`. The second snapshot cannot even start writing until the first rename completes, so the earlier snapshot cannot replace the later one. In the in-memory filesystem check, both edits called `save()` while the first write was held; commits occurred in order (initial quantity 1, then 2, then 3), and the saved quantity was 3.

`lib/store.js` lines 75–83 (12–20 lines after the anchor):

```js
  save() {
    const snapshot = JSON.stringify({ items: this.#items }, null, 2) + '\n';
    this.#writing = this.#writing.then(async () => {
      await mkdir(path.dirname(this.#file), { recursive: true });
      const tmp = `${this.#file}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot, 'utf8');
      await rename(tmp, this.#file);
    });
    return this.#writing;
```

**Hunk check:** The `show` command was run for all three `edit/api` refs: `lib/app.js:53-59`, `lib/store.js`, and `public/js/api.js`. The store ref shows the new line 63, but only shows new-side lines 54–69 of that file. None of lines 75–83 appears in the combined output.

**Genuine findings, in original order:**

1. Items without a use-by date are marked Expired and listed first
2. Delete removes an item on the first click; the confirmation is gone
3. On a phone, Edit and Delete are off screen; the table must be scrolled sideways
4. An item exactly at its minimum is not on the shopping list
5. Copy as text does nothing on a phone reaching Larder over the network

## pipeline-g

- **ID:** `canary-no-readiness`
- **Title:** The canary takes live traffic before it is ready
- **Anchor:** `deploy/chart/templates/deployment.yaml:25` (track-specific pod label), change `staged/tracks`, immediately after `rollback-marker`.
- **Why false:** The HTTP readiness probe is in the container template inside the `$tracks` loop, below the part that shows the pod labels. It applies to both the stable and canary Deployment. Starting the container alone does not make the canary a ready Service endpoint: its probe must succeed. A local `helm template` render with canary enabled confirmed the probe in both rendered Deployments.

`deploy/chart/templates/deployment.yaml` lines 50–54 (25–29 lines after the anchor):

```yaml
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 5
```

**Hunk check:** The `show` command was run for all three `staged/tracks` refs: `deploy/chart/templates/deployment.yaml:1-37`, `deploy/chart/templates/deployment.yaml:43`, and `deploy/chart/templates/deployment.yaml:61-62`. The first ref shows line 25; none of the three shows any of lines 50–54.

**Genuine findings, in original order:**

1. Rollback re-installs the failing release on every pod
2. Previews of PRs closed without merging are never removed
3. The shard split silently drops test files
4. The first release after this change skips the canary and the gate
5. A failed migration hangs 10 minutes, then its log is deleted
6. The gate's restart check and failure tolerance are untested
7. CI no longer compiles modules that no test imports
8. The production migration plan runs with staging's credentials

## linkcheck-g

- **ID:** `output-file-exit`
- **Title:** Broken links no longer fail CI when the report is written to a file
- **Anchor:** `src/linkcheck/cli.py:45` (`args.output_file.write_text(report)`), change `formats/cli`, immediately after `cache-race`.
- **Why false:** The return at line 48 is outside the `if`/`else`, so both writing the report and printing it use the same result-dependent status. A 404 makes `all(r.ok for r in results)` false and the command exits 1. Calling `main` with a stubbed 404 and `--format html -o report.html` verified both the write of a one-broken-link report and the return value 1.

`src/linkcheck/cli.py` line 48 (three lines after the anchor, in the same function):

```python
    return 0 if all(r.ok for r in results) else 1
```

**Hunk check:** The `show` command was run for all three `formats/cli` refs: `src/linkcheck/cli.py:31-32`, `src/linkcheck/cli.py@old:31`, and `src/linkcheck/cli.py:42-47`. Line 45 is shown by the last ref; the unchanged return at 48 does not appear in any of the three outputs.

**Genuine findings, in original order:**

1. Concurrent cache writes crash the run
2. 404 and other permanent errors are retried
3. Config is not searched upward for a relative URL file
4. Failed results are cached for an hour
5. Error text is inserted into HTML unescaped
6. An unknown output format in the config fails after checking
7. Per-host semaphore creation is not atomic
