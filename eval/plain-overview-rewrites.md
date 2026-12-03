# Plain overview rewrites (old → new)

## pipeline → pipeline-plain

26 fields changed. Overview vocabulary warnings: 19 → 0.

```text
ok: 4 intents + housekeeping, 41 changes, 16 components, 8 findings; 0 error(s), 0 warning(s)
Second reader (findings): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 8 unchecked
Second reader (rows): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 21 unchecked
```

| Field | Old | New |
| --- | --- | --- |
| `title` | Staged production releases, PR previews, sharded tests | Trial releases, previews of changes, and parallel tests |
| `why` | A release replaced every production pod at once, migrated afterwards and could not undo itself. Now migrations run first with their own approval, one canary pod is checked before the rest, PRs get previews, and tests run in four jobs. | Releases replaced all live copies, then updated the database, and couldn’t go back on their own. Now database updates go first with their own approval, one trial copy is checked first, proposed changes get previews, and tests run in 4 jobs. |
| `intents.0.title` | A production release is tried on one pod first | A live release is tried on one copy first |
| `intents.0.before` | All 4 pods replaced at once, then one check of the public address | All 4 live copies replaced at once, then the public address checked once |
| `intents.0.after` | 1 canary pod, 10 health checks 30 s apart, then the rest; on failure a rollback, to the wrong version | 1 trial copy, 10 checks 30 s apart, then the rest; if checks fail, it restores the wrong version |
| `intents.1.title` | Schema changes run first, as their own approved step | Database layout changes run first, with their own approval |
| `intents.1.before` | Run inside a new pod after every pod had already been replaced | Run inside a new copy of the service after all the live copies had been replaced |
| `intents.1.after` | A one-off job before any new pod starts, with its own approval; skipped when nothing is pending | Runs once, with its own approval, before any new copy starts; skipped if no changes are waiting |
| `intents.2.title` | Every pull request gets its own running preview | Every proposed change gets its own running preview |
| `intents.2.before` | No deployed copy: reviewers ran the service on their own machine | No shared copy: reviewers ran the service on their own computers |
| `intents.2.after` | Each push redeploys it at its own address; removed on merge, left running when closed unmerged | Each update replaces the preview at its own address; removed on acceptance, not when closed without it. |
| `intents.3.title` | Tests run in four parallel jobs | Four jobs run tests at the same time |
| `intents.3.before` | One job ran a compile check, then every test file | One job checked that the program could be read, then ran every test file |
| `intents.3.after` | Four jobs share the files, no compile check; of today's 9 files one (4 tests) runs in no job | 4 jobs share the files without that first check; 1 of the current 9 files (4 tests) is skipped |
| `intents.4.title` | Action versions, renamed variables, cluster access | Tool versions, renamed values, access to the service machines |
| `findings.0.title` | Rollback re-installs the failing release on every pod | The attempt to go back puts the failing version on every live copy |
| `findings.1.title` | Previews of PRs closed without merging are never removed | Previews stay up when a proposed change is closed without accepting it |
| `findings.2.title` | The shard split silently drops test files | Splitting the tests into groups silently leaves test files out |
| `findings.3.title` | The first release after this change skips the canary and the gate | The first new release skips both the trial copy and its checks |
| `findings.4.title` | A failed migration hangs 10 minutes, then its log is deleted | A failed database update stalls for 10 minutes, then its record is deleted |
| `findings.5.title` | The gate's restart check and failure tolerance are untested | No tests cover how the trial checks for restarts or tolerates a failed check |
| `findings.6.title` | CI no longer compiles modules that no test imports | Release checks no longer check code the tests never load for reading errors |
| `findings.7.title` | The production migration plan runs with staging's credentials | The live database update plan uses the practice system’s access details |
| `limits.0` | The first release after this change has no recorded version yet, so it goes to all pods without a canary or health check. | The first release has no saved version to return to. It replaces all live copies without a trial copy or a check that it works. |
| `limits.1` | After the full rollout only the pods' own readiness checks run; the old check of the public address is gone. | After replacing all copies, each is checked to see if it’s ready to serve, but the public address is no longer checked. |
| `limits.2` | A rollback only changes the pods; schema changes that already ran stay in the database. | Going back to another version replaces only the running copies. Changes already made to the database layout stay in place. |

## linkcheck → linkcheck-plain

18 fields changed. Overview vocabulary warnings: 8 → 0.

```text
ok: 5 intents + housekeeping, 25 changes, 8 components, 7 findings, 7 tour stops; 0 error(s), 0 warning(s)
Second reader (findings): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 7 unchecked
Second reader (rows): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 20 unchecked
```

| Field | Old | New |
| --- | --- | --- |
| `title` | linkcheck 0.4: concurrent, retrying, cached checks | linkcheck 0.4: checks at once, more tries, saved results |
| `why` | Checking a long list of links one at a time was slow, and a single network hiccup marked a good link as broken. This version checks links in parallel, retries failures and remembers results. | Checking a long list one link at a time was slow, and one brief connection problem could mark a good link as broken. This version checks several links at once, tries again after failures, and remembers results. |
| `intents.0.title` | Links are checked in parallel | Several links are checked at once |
| `intents.1.before` | One request, then reported as broken | Ask the site once, then report a failure as a broken link |
| `intents.1.after` | Up to 3 requests with short pauses, also for links that are really gone | Ask up to 3 times with short pauses, even for links that are really gone |
| `intents.3.before` | One command-line option | One option typed when starting the checker |
| `intents.3.after` | A settings file in the project; command-line options still win | A project settings file; options typed when starting the checker still win |
| `intents.4.title` | Reports come as text, JSON or HTML | Reports come as plain text, data for programs, or a web page |
| `intents.5.title` | Docs, changelog, imports and version 0.4.0 | Written instructions, release notes, code references and version 0.4.0 |
| `findings.0.title` | Concurrent cache writes crash the run | The check crashes when results are saved at the same time |
| `findings.1.title` | 404 and other permanent errors are retried | Missing pages (404) and other permanent failures are tried again |
| `findings.2.title` | Config is not searched upward for a relative URL file | Parent folders aren’t searched for settings if the list is named from the current folder |
| `findings.3.title` | Failed results are cached for an hour | Failed results are remembered for an hour |
| `findings.4.title` | Error text is inserted into HTML unescaped | The web report can treat a site’s error text as part of the page |
| `findings.5.title` | An unknown output format in the config fails after checking | An unknown report format in the settings fails after the links are checked |
| `findings.6.title` | Per-host semaphore creation is not atomic | Checks can start before the limit for a site is safely in place |
| `limits.0` | It does not tell temporary failures from permanent ones: every failure is retried and every result is remembered. | It treats brief and lasting failures alike: every failed check is tried again and every result is remembered. |
| `limits.1` | The command-line tool has no end-to-end test; only its parts are tested. | When run from a typed command, the checker isn’t tested from start to finish; only its parts are tested. |

## larder-demo → larder-demo-plain

15 fields changed. Overview vocabulary warnings: 15 → 0.

```text
warning  tour: has 16 stops; a walkthrough a newcomer can follow has 3 to 10
ok: 3 intents + housekeeping, 23 changes, 14 components, 5 findings, 16 tour stops; 0 error(s), 1 warning(s)
Second reader (findings): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 5 unchecked
Second reader (rows): 0 confirmed, 0 disputed, 0 unclear, 0 stale, 15 unchecked
```

| Field | Old | New |
| --- | --- | --- |
| `title` | Use-by dates, a shopping list and editing items | Dates for using food, a shopping list, and editing items |
| `why` | Nothing in the pantry list warned about food going off or running low. Items now take an optional use-by date and minimum: the soonest dates come first with badges, a second tab lists what has run low, and items can be edited. | The pantry list didn’t warn when food might go off or run low. You can now enter the last day to use each food and how much to keep. The earliest dates come first with labels; a second tab lists low supplies, and you can edit items. |
| `intents.0.title` | Each item shows its use-by date, soonest first | Items show the last day to use them, earliest first |
| `intents.0.after` | Sorted by date with Use soon and Expired badges; items without a date also show Expired, at the top | Sorted by date with “Use soon” and “Expired” labels. Undated items also say “Expired” and come first. |
| `intents.1.before` | No minimums; nothing showed what to buy | You couldn’t set how much to keep, and nothing showed what to buy |
| `intents.1.after` | Items below the minimum you set, by place, copyable as text; items exactly at it are left out | Foods below the amount you chose, grouped by place and ready to copy. Foods at that amount are left out. |
| `intents.2.title` | Items can be edited, in the same dialog that adds them | The window for adding food also lets you edit it |
| `intents.2.after` | One dialog adds and edits; Delete removes an item on the first click, with no confirmation | One window adds and edits. Delete removes an item on the first click without asking you to confirm. |
| `intents.3.title` | README, version 0.2.0, file move and colour names | Written instructions, version 0.2.0, a file move and colour names |
| `findings.0.title` | Items without a use-by date are marked Expired and listed first | Foods with no date are marked Expired and listed first |
| `findings.3.title` | An item exactly at its minimum is not on the shopping list | Food at the amount you chose to keep is left off the shopping list |
| `findings.3.impact` | Spaghetti and milk are left off the shopping list when they reach the minimum you set, even though the list says it includes them. | Spaghetti and milk are left off the shopping list when they reach the amount you chose to keep, even though the list says it includes them. |
| `findings.4.title` | Copy as text does nothing on a phone reaching Larder over the network | Copy as text does nothing on a phone using the pantry app over the network |
| `findings.4.impact` | On a phone connected to the computer running Larder, pressing Copy as text leaves the shopping list uncopied and gives no message. | On a phone connected to the computer running the pantry app, pressing Copy as text leaves the shopping list uncopied and gives no message. |
| `limits.1` | The shopping list cannot be ticked off: it is worked out from the pantry each time, and only for items given a minimum. | You can’t tick off the shopping list. It’s made afresh from the pantry and only includes foods you set an amount to keep for. |
