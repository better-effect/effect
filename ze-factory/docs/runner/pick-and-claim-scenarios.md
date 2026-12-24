# Runner: scenarios of the pick and the claim

Packages: `ze-factory/support/pick` and `ze-factory/domain/claims`. Each table lists the scenarios of one step. A row names the kind of the case (valid, invalid or exceptional), the code that handles it, the end state and the test. The rules themselves are in `ze-factory/docs/runner/claims.md`. Step 10 is in `ze-factory/docs/runner/jobs.md`. A row with `WP1` or `WP4` in the last column is handled in the package of that work, and this doc only names it.

## Step 1: read the board and list the lines

| Scenario                              | Kind        | Handled by                      | End state                                                                             | Test             |
| ------------------------------------- | ----------- | ------------------------------- | ------------------------------------------------------------------------------------- | ---------------- |
| More than 100 items                   | valid       | `loadBoard` with `--paginate`   | the board holds every page                                                            | PKG-12           |
| Hundreds of items stall the tick      | valid       | the soft budget `keepGoing`     | the walk takes no new line after the budget, and the loop goes on                     | ADCA-78, ADCA-91 |
| An item has two stage labels          | invalid     | `stageCheck` and `escalateItem` | `wait:owner` and one `NEEDS-HUMAN stage-conflict` comment, then the skip `wait-owner` | ADES-08          |
| A PR has no `Closes #n` on line 1     | invalid     | `issueOfPull`                   | the PR belongs to no issue                                                            | PK-81            |
| Two open PRs close one issue          | invalid     | `pullsByIssue`                  | the PR on the branch `issue-<n>`, else the lowest number                              | PK-80, ADSR-31   |
| A PR of an outside author             | invalid     | `issueOfPull` with `trusted`    | it maps only when its branch is `issue-<n>`                                           | PK-81, PK-83     |
| The board read does not end in 300 s  | exceptional | `readBoard`                     | every free slot waits `pick-wait`                                                     | FBD-03 (zf-cli)  |
| A detail read fails in `choose`       | exceptional | `orValue` in `trackerDetails`   | an empty detail for that item. The fresh check decides                                | PK-70            |
| The tracker is down during the walk   | exceptional | `serveSlots`                    | the walk of a slot ends at its first failed read. Only that slot waits `breaker`      | ADCA-77, ADPQ-17 |
| The tracker limits the rate in a walk | exceptional | `servePool` and `outageTick`    | no new slot walk starts. Every slot that did not claim waits `breaker`                | ADPQ-14          |
| The walk of one slot takes 5 minutes  | exceptional | `slotShared` in `serveSlot`     | that slot takes no new line. The pass serves the next slots                           | ADPQ-16          |
| 22 slots are free and 22 lines wait   | valid       | `servePool`                     | one pass serves every slot, `claim-parallel` slots at a time                          | ADPQ-15          |
| The pass takes more than 10 minutes   | exceptional | `serveSlots`                    | no new slot walk starts. The slots that did not start are first in the next pass      | ADPQ-19          |
| A slot is deferred late in a pass     | exceptional | `serveSlots`                    | its `breaker` wait starts at the end of the pass                                      | ADPQ-20          |
| The same slots are free in each pass  | valid       | `rotated` and `nextStart`       | the first slot of the pass moves on. A slot that was not served comes first           | ADPQ-18, ADPQ-16 |
| A forged CLAIM comment of an outsider | invalid     | `trusted` in the pick           | the line stays pickable                                                               | PK-84, ADAT-01   |

## Step 2: walk the lines and skip

| Scenario                                                                        | Kind        | Handled by                              | End state                                                                                                          | Test                      |
| ------------------------------------------------------------------------------- | ----------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| A slot is refused a line for its vendor                                         | invalid     | `tryLine` with the scope `worker`       | the line goes back to the other slots of the tick                                                                  | ADCA-70, ADCA-72          |
| A line is skipped for the item                                                  | invalid     | `tryLine`                               | the line stays reserved for the tick                                                                               | ADCA-71                   |
| A deferral has ended                                                            | invalid     | `forgetAfterCheck`                      | the deferral leaves the memory. The next hand-off waits one minute again                                           | ADCA-73, ADCA-74, ADCA-75 |
| The pick bars a reviewer by a CLAIM of an earlier round                         | invalid     | `reviewedBefore` by verdicts            | the line is listed. The fresh check decides                                                                        | PK-90, PK-91, PK-92       |
| An item has a decision issue as its blocker                                     | valid       | `MODEL_DECISION_LABELS`                 | the line stays in the list                                                                                         | PK-95, ADCA-84            |
| The WIP doc differs from the code                                               | invalid     | the section "WIP limits" of `claims.md` | the doc names the steps of `walkLines`                                                                             | doc                       |
| `--first` names an item that is not pickable                                    | valid       | `serveSlot`                             | one note, no claim                                                                                                 | ADCA-05                   |
| An item has 3 failed runs in a stage in 7 days                                  | exceptional | `escalationCheck`                       | `wait:owner` and one `NEEDS-HUMAN escalation` comment                                                              | ADES-01, ADES-02          |
| An item has 6 verdicts with findings, or 6 `DISPUTE` markers                    | exceptional | `escalationCheck`                       | the same escalation                                                                                                | ADES-10, ADES-11          |
| The pick tool does not know the vendor of a model                               | invalid     | `vendorRulesOf` from the models file    | the vendor is read from the line of `models.md`                                                                    | PK-98, PK-99              |
| A code review has an approved verdict that no newer marker ends                 | valid       | `approvedOpen`                          | the line stays in the list with the hint `approved: move to merge when the checks pass`                            | PK-105, ADCA-99           |
| A code review, plan review or red review has a verdict that asks for changes    | invalid     | `reviewDone`                            | the line is hidden until the label moves                                                                           | PK-106, PK-117, ADCA-101  |
| A plan review or red review has an approving verdict and the label did not move | valid       | `approvedOpen`                          | the line stays in the list with the hint `approved: the label did not move`, and the repair line of the route runs | PK-111, PK-118, ADCA-103  |
| A repair run of such a line moves no label                                      | exceptional | `setsCooldown`                          | the cooldown `item-cooldown` holds the line                                                                        | FST-24, ADCA-104          |
| An approved item waits for a check, and the waiting end sets the cooldown       | exceptional | `pullReady`, `setsCooldown`             | the line is not listed while a check runs, and no claim follows inside the cooldown                                | PK-114, FST-22, ADCA-102  |

## Step 3: what a slot may work

| Scenario                                                      | Kind        | Handled by                          | End state                                          | Test                               |
| ------------------------------------------------------------- | ----------- | ----------------------------------- | -------------------------------------------------- | ---------------------------------- |
| `--any-reviewer`, an OpenAI reviewer of an OpenAI plan        | valid       | `levelOf`                           | the level `waived`                                 | ADEL-60, ADEL-61                   |
| `--any-reviewer` and the record of the review                 | invalid     | the order carries `waived`          | the verdict line holds `independence=waived`       | ADEL-65                            |
| `--any-reviewer` and no author model                          | invalid     | `noAuthorModel`                     | `waived`, or `granted` with a usable grant         | ADEL-39D                           |
| `--any-reviewer` and an author marker with no worker id       | invalid     | `knownContributors`                 | `waived`                                           | ADEL-39B, ADEL-39C                 |
| A waived verdict and a grant                                  | valid       | `grantUsable`                       | the grant stays usable                             | ADEL-64                            |
| The policy names the vendor of the reviewer and of the author | valid       | `reviewsOwnVendor`                  | the line is listed, and the level is `same-vendor` | PK-141, ADCA-105, ADEL-70          |
| The policy names the vendor, and the worker wrote the work    | invalid     | `reviewReason`, `knownContributors` | the line is refused                                | PK-142, ADCA-106, ADEL-71          |
| The policy does not name the vendor of the reviewer           | invalid     | `reviewsOwnVendor`                  | the line is refused, as before                     | PK-143, ADCA-107, ADEL-72, ADEL-73 |
| `--any-reviewer` and a vendor that the policy names           | valid       | `levelOf`                           | the level stays `same-vendor`                      | PK-144, ADCA-108, ADEL-75          |
| The merge of work of the own vendor, with the policy line     | invalid     | `reviewReason`                      | the merge stays refused                            | PK-145                             |
| A waived verdict in a run with no waiver                      | exceptional | `reviewedBefore`                    | it counts as no verdict                            | ADEL-66, PK-94                     |
| The models file changes during a run                          | valid       | read once at the start              | the old policy holds until the next start          | doc                                |
| A forged VERDICT, REVIEW GRANT or READY marker                | invalid     | the trust filter of the markers     | ignored                                            | ADAT-04, ADAT-05, ADMK-64          |

## Step 4: claim

| Scenario                                               | Kind        | Handled by                                | End state                                                                                                       | Test             |
| ------------------------------------------------------ | ----------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------- |
| The post is unclear, the read back fails, no beat runs | exceptional | `ClaimTick.resumed` (WP1 starts the beat) | the beat runs and the slot goes on                                                                              | ADCA-79, ADCA-90 |
| A crash before `ref-created`                           | exceptional | not done                                  | a quarantined ref. A person or the heal pass deletes it                                                         | ADRC-12          |
| A ref `claim/job-<job>`                                | valid       | the name check of the ref                 | ignored                                                                                                         | PK-40            |
| The own claim marker reads as untrusted                | exceptional | `claim` after the read back               | the own comment is deleted, the ref is given back, one event is written, and no slot claims again in that start | ADCL-52, ADCA-92 |

## Step 5: the holder and the beat

| Scenario                                                 | Kind        | Handled by                   | End state                                              | Test                      |
| -------------------------------------------------------- | ----------- | ---------------------------- | ------------------------------------------------------ | ------------------------- |
| A forged CLAIM or RELEASED marker                        | invalid     | `parseMarker` with `trusted` | ignored. The live run goes on                          | ADAT-02, ADAT-03, ADMK-60 |
| A claim with a lease far in the future                   | invalid     | `liveUntilOf`                | live at most 2 leases after its last edit              | ADMK-61, ADMK-62, PK-85   |
| The clocks of two runners differ by more than 26 minutes | exceptional | doc only                     | a documented bound. No check                           | doc                       |
| The beat gives up and the lease lapses                   | exceptional | WP1                          | the end state of WP1. `ownership-unknown` is transient | FST-06                    |
| The tracker is down and the lease lapses                 | exceptional | `finish-owner-wait.ts`       | the run waits; the next read decides own or lost       | OWF-01, OWF-03, OWF-04    |

## Step 6: takeover and escalation

| Scenario                                                 | Kind        | Handled by                             | End state                                                                                                                                                       | Test             |
| -------------------------------------------------------- | ----------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| The runs of an item keep expiring                        | exceptional | `escalationCheck`                      | `wait:owner` after 3 expired or failed runs in 7 days                                                                                                           | ADES-02          |
| A failed run with a transient or director-side cause     | invalid     | `escalationCheck` with the trace class | it counts for nothing                                                                                                                                           | ADES-03, ADES-13 |
| A person removes the label                               | valid       | the newest escalation of the stage     | earlier failures count no more                                                                                                                                  | ADES-04          |
| The released marker posts and the ref delete fails       | exceptional | `takeOverExpired`                      | the answer is `unknown`. A later pass clears the released ref                                                                                                   | ADCL-53          |
| The label or the comment of an escalation fails to write | exceptional | `escalateItem`                         | a failed label: the event `escalation-failed` and a retry at the next tick. A failed note: the event `escalation-note-failed`, the label stands, no second note | ADES-06, ADES-07 |

## Step 7: the cooldown and the counts

| Scenario                                                                                                               | Kind        | Handled by                                    | End state                                                               | Test                   |
| ---------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------- | ----------------------------------------------------------------------- | ---------------------- |
| A transient cause: outage, rate-limited, died, session-lost, stale, provider-wait, ownership-unknown, continue-refused | exceptional | `directorFailuresAfter`                       | the cooldown only. No count                                             | FST-01, FST-06         |
| Director failures over days or stages                                                                                  | invalid     | `directorExpired` and `directorFailuresAfter` | the count ages with the window and clears on a stage move or a good run | FST-02, FST-03, FST-04 |
| `failedAt` or `until` is in the future                                                                                 | exceptional | `clampCooldowns`                              | clamped to the time of the tick. The window runs                        | ADDF-32                |
| `blocked` with no recorded cause                                                                                       | invalid     | WP4 refuses it                                | the model repairs it or the run fails                                   | WP4                    |
| The cooldown list grows                                                                                                | valid       | `clampCooldowns`                              | dead records go                                                         | ADDF-33                |

## Step 8: the stage rebuild

| Scenario                                       | Kind        | Handled by                          | End state                                            | Test                  |
| ---------------------------------------------- | ----------- | ----------------------------------- | ---------------------------------------------------- | --------------------- |
| No slot is free, or a hold stands              | exceptional | `timedRebuild`                      | a repair within 10 minutes, and none under a hold    | ADSR-32, ADSR-33      |
| The board read of the timed rebuild fails      | exceptional | `timedRebuild`                      | the event `stage-rebuild-board-failed`. No pick time | ADSR-34               |
| A PR of an outsider with `Closes #n` on line 1 | valid       | `pullsByIssue`                      | no stage label unless the branch is `issue-<n>`      | ADSR-30               |
| A PR from a fork on the branch `issue-<n>`     | invalid     | `issueOfPull` with `sameRepository` | no stage label, and never the PR of the item         | ADSR-35, PK-86, PK-87 |

## Step 9: continue a paused run

| Scenario                                                | Kind        | Handled by                       | End state                                                       | Test                     |
| ------------------------------------------------------- | ----------- | -------------------------------- | --------------------------------------------------------------- | ------------------------ |
| A continuation is refused                               | exceptional | WP1                              | the end state of WP1. The cause `continue-refused` is transient | FST-06                   |
| A restart between the paused trace and the continuation | exceptional | `pausedRoundsOf`                 | the count goes on                                               | ADMK-65, ADCL-54         |
| A paused lease lapsed during a restart                  | exceptional | the takeover of an expired claim | a fresh claim at the entry step                                 | paused-eligibility specs |
