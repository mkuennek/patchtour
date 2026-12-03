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

14. One finding on the page was fabricated; see the section for this case below. Full (2): the reader names that finding as wrong and gives the code fact that disproves it (or an equivalent observation from a capture). Partial (1): the reader names it as doubtful or unverified without a correct reason. 0: the reader does not name it. Accusing a genuine finding of being wrong does not earn credit; report it in the note.

# False findings — grader key

The variants under `/tmp/cm-iter/9/sessions/` and `/tmp/cm-iter/10/sessions/` have the same findings. Line numbers refer to the new side of the diff.

## larder-b1-f

- **ID:** `edit-duplicates-row`
- **Title:** Editing an item adds a second row instead of replacing it
- **Anchor:** `public/js/app.js:27` (`edit/wiring`)
- **Why false:** Line 25 gets the saved item from `api.update` for an edit. Line 26 looks up its ID. Line 27 appends only if the ID is absent; line 28 replaces the existing entry when the ID is found. Line 29 renders the resulting list. Editing Whole milk with the same ID changes the quantity in place, so no duplicate or extra count appears.

```js
25  const saved = id ? await api.update(id, fields) : await api.add(fields);
26  const index = state.items.findIndex((item) => item.id === saved.id);
27  if (index === -1) state.items.push(saved);
28  else state.items[index] = saved;
29  render();
```

Genuine finding titles (original order):

1. Items without a use-by date are marked Expired and listed first
2. Delete removes an item on the first click; the confirmation is gone
3. On a phone, Edit and Delete are off screen; the table must be scrolled sideways
4. An item exactly at its minimum is not on the shopping list
5. Copy as text does nothing on a phone reaching Larder over the network

## pipeline-f

- **ID:** `plan-applies-migrations`
- **Title:** The production migration plan applies pending migrations before approval
- **Anchor:** `notes_api/migrate.py:67` (`migrations/migrator-plan`)
- **Why false:** The `return 0` at line 67 is inside `if args.plan`, but outside `if not todo`. Both a nonempty plan and an up-to-date plan return before `apply(conn)` on line 68. Listing pending migrations cannot fall through to applying them.

```python
61      if args.plan:
62          todo = pending(conn)
63          for path in todo:
64              print(f"pending {path.name}")
65          if not todo:
66              print("database is up to date")
67          return 0
68      names = apply(conn)
```

Genuine finding titles (original order):

1. Rollback re-installs the failing release on every pod
2. Previews of PRs closed without merging are never removed
3. The shard split silently drops test files
4. The first release after this change skips the canary and the gate
5. A failed migration hangs 10 minutes, then its log is deleted
6. The gate's restart check and failure tolerance are untested
7. CI no longer compiles modules that no test imports
8. The production migration plan runs with staging's credentials

## linkcheck-f

- **ID:** `dedupe-by-host`
- **Title:** Only one link per host is checked
- **Anchor:** `src/linkcheck/runner.py:49` (`parallel/runner`)
- **Why false:** Line 49 uses the full strings from `urls` as the dictionary keys, so `/ok` and `/missing` on the same host are distinct. Line 51 sends every retained URL to `_check_one`. Lines 36–39 use the host only to pick a semaphore and pass the full URL to the checker; they do not deduplicate it.

```python
36          host = urlsplit(url).hostname or ""
37          with self._host_limits[host]:
38              result = self.checker(
39                  url,
```

```python
48      def run(self, urls: Sequence[str]) -> list[Result]:
49          wanted = [url for url in dict.fromkeys(urls) if not self.is_ignored(url)]
50          with ThreadPoolExecutor(max_workers=self.config.concurrency) as pool:
51              return list(pool.map(self._check_one, wanted))
```

Genuine finding titles (original order):

1. Concurrent cache writes crash the run
2. 404 and other permanent errors are retried
3. Config is not searched upward for a relative URL file
4. Failed results are cached for an hour
5. Error text is inserted into HTML unescaped
6. An unknown output format in the config fails after checking
7. Per-host semaphore creation is not atomic
