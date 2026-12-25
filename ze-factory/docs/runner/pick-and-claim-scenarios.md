# Runner: scenarios of the pick and the claim

Packages: `ze-factory/support/pick` and `ze-factory/domain/claims`. Each table lists the scenarios of one step. A row names the kind of the case (valid, invalid or exceptional), the code that handles it, the end state and the test. The rules themselves are in `ze-factory/docs/runner/claims.md`. Step 10 is in `ze-factory/docs/runner/jobs.md`. A row with `WP1` or `WP4` in the last column is handled in the package of that work, and this doc only names it.

## Step 1: read the board and list the lines

| Scenario                              | Kind        | Handled by                      | End state                                                                             | Test             |
| ------------------------------------- | ----------- | ------------------------------- | ------------------------------------------------------------------------------------- | ---------------- |
| More than 100 items                   | valid       | `loadBoard` with `--paginate`   | the board holds every page                                                            | PKG-12           |
| Hundreds of items stall the tick      | valid       | the soft budget `keepGoing`     | the walk takes no new line after the budget, and the loop goes on                     | ADCA-78, ADCA-91 |
| An item has two stage labels          | invalid     | `stageCheck` and `escalateItem` | `wait:owner` and one `NEEDS-HUMAN stage-conflict` comment, then the skip `wait-owner` | ADES-08          |
| A PR has no line `Closes #n`          | invalid     | `issueOfPull`                   | the PR belongs to no issue                                                            | PK-81            |
| The line `Closes #n` is not line 1    | valid       | `closesLineOf`                  | the PR belongs to the one issue that such lines name outside code blocks              | PK-149, PK-152   |
| Such lines name two issues            | invalid     | `closesLineOf`                  | the PR belongs to no issue                                                            | PK-150           |
| Two open PRs close one issue          | invalid     | `pullsByIssue`                  | the PR on the branch `issue-<n>`, else the lowest number                              | PK-80, ADSR-31   |
| A PR of an outside author             | invalid     | `issueOfPull` with `trusted`    | it maps only when its branch is `issue-<n>`                                           | PK-81, PK-83     |
| The board read does not end in 300 s  | exceptional | `readBoard`                     | every free slot waits `pick-wait`                                                     | FBD-03 (zf-cli)  |
| A detail read fails in `choose`       | exceptional | `orValue` in `trackerDetails`   | an empty detail for that item. The fresh check decides                                | PK-70            |
| The tracker is down during the walk   | exceptional | `walkFree` and `outageTick`     | the walk ends at the first failed read. Free slots wait `breaker`                     | ADCA-77          |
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
| A PR in code review or merge has a head with no check yet                       | exceptional | `snapshotDetails`                       | the line is skipped as `not-pickable` with the text `checks pending: ...`                                          | ADCA-130, ADCA-132        |
| A PR with a conflict has no check                                               | exceptional | `pullReady`                             | the line stays in the list, and a worker returns the PR                                                            | PCK-02, ADCA-131          |
| A code review, plan review or red review has a verdict that asks for changes    | invalid     | `reviewDone`                            | the line is hidden until the label moves                                                                           | PK-106, PK-117, ADCA-101  |
| A plan review or red review has an approving verdict and the label did not move | valid       | `approvedOpen`                          | the line stays in the list with the hint `approved: the label did not move`, and the repair line of the route runs | PK-111, PK-118, ADCA-103  |
| A repair run of such a line moves no label                                      | exceptional | `setsCooldown`                          | the cooldown `item-cooldown` holds the line                                                                        | FST-24, ADCA-104          |
| An approved item waits for a check, and the waiting end sets the cooldown       | exceptional | `pullReady`, `setsCooldown`             | the line is not listed while a check runs, and no claim follows inside the cooldown                                | PK-114, FST-22, ADCA-102  |

## Step 3: what a slot may work

| Scenario                                                                           | Kind        | Handled by                      | End state                                                                                                       | Test                               |
| ---------------------------------------------------------------------------------- | ----------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| The models file names Anthropic as a same-vendor reviewer and every line is Claude | valid       | `sameVendorReviewersOf`         | the reviews of Claude work are in the list with no flag, and the merges too                                     | PK-141, PK-145, ADCA-105           |
| The repository holds its limit of open PRs                                         | invalid     | `flowCheck`                     | plan, plan review and red with no PR are skipped as `flow-limit`, and the latest stage comes first              | ADCA-123 to ADCA-134               |
| At most `stall.maxRuns` slots hold a run for 10 minutes at the limit of open PRs   | exceptional | `noteStall`                     | one event `flow-stalled` names the reasons and the largest roots, and `flow-moving` follows when the stall ends | FST-01 to FST-09, FCH-01 to FCH-04 |
| `--any-reviewer`, an OpenAI reviewer of an OpenAI plan                             | valid       | `levelOf`                       | the level `waived`                                                                                              | ADEL-60, ADEL-61                   |
| `--any-reviewer` and the record of the review                                      | invalid     | the order carries `waived`      | the verdict line holds `independence=waived`                                                                    | ADEL-65                            |
| `--any-reviewer` and no author model                                               | invalid     | `noAuthorModel`                 | `waived`, or `granted` with a usable grant                                                                      | ADEL-39D                           |
| `--any-reviewer` and an author marker with no worker id                            | invalid     | `knownContributors`             | `waived`                                                                                                        | ADEL-39B, ADEL-39C                 |
| A waived verdict and a grant                                                       | valid       | `grantUsable`                   | the grant stays usable                                                                                          | ADEL-64                            |
| A waived verdict in a run with no waiver                                           | exceptional | `reviewedBefore`                | it counts as no verdict                                                                                         | ADEL-66, PK-94                     |
| The models file changes during a run                                               | valid       | read once at the start          | the old policy holds until the next start                                                                       | doc                                |
| A top model of the vendor of the asker wants a decision                            | valid       | `decideRefusal`                 | the line is in the list, because the body names another worker as the asker                                     | DR-01, EDT-01, ADTD-09             |
| The asker is a top model and wants its own question                                | invalid     | `decideRefusal`                 | no line: `worker asked the question`                                                                            | DR-02, DR-03, ADTD-10              |
| A model that is no top model wants a decision                                      | invalid     | `statesOf`, `decideRefusal`     | no line in decide. Its other states stay                                                                        | DR-04, PTD-03, ADTD-08             |
| A decision has no known asker                                                      | exceptional | `decideRefusal`                 | no slot gets the line: `asker unknown`                                                                          | DR-06, ADTD-07                     |
| An older decision holds one pick of the rule `vendors`                             | valid       | `countedPicks`                  | the pick counts, and one top model gives the second pick                                                        | DR-10, DR-11, EDT-03, ADTD-11      |
| One worker id picks twice                                                          | invalid     | `countedPicks`, `ownPickStands` | the second pick is void, and the worker gets no line                                                            | DR-09, DQR-04                      |
| One family picks twice                                                             | valid       | `countedPicks`, `decideFirst`   | the quorum is there. Such a line comes last in the list                                                         | DR-08, PTD-04                      |
| Two picks stand and no result follows                                              | exceptional | `decideRefusal`, `topUnstaffed` | no slot gets the line, and `decide-unstaffed` names it                                                          | EDT-03, ADTD-06                    |
| The team has one top-model slot                                                    | exceptional | `topUnstaffed`                  | `decide-unstaffed` with `too few top-model slots`                                                               | ADTD-02                            |
| The key says `top-models` and the models file names none                           | exceptional | `vendorPolicyOf`                | the rule `vendors` holds, and the start summary says so                                                         | EDT-06, AD-SUMD-05                 |
| A forged VERDICT, REVIEW GRANT or READY marker                                     | invalid     | the trust filter of the markers | ignored                                                                                                         | ADAT-04, ADAT-05, ADMK-64          |

## Step 4: claim

| Scenario                                               | Kind        | Handled by                                | End state                                                                                                       | Test             |
| ------------------------------------------------------ | ----------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------- |
| The post is unclear, the read back fails, no beat runs | exceptional | `ClaimTick.resumed` (WP1 starts the beat) | the beat runs and the slot goes on                                                                              | ADCA-79, ADCA-90 |
| A crash before `ref-created`                           | exceptional | not done                                  | a quarantined ref. A person or the heal pass deletes it                                                         | ADRC-12          |
| A ref `claim/job-<job>`                                | valid       | the name check of the ref                 | ignored                                                                                                         | PK-40            |
| The own claim marker reads as untrusted                | exceptional | `claim` after the read back               | the own comment is deleted, the ref is given back, one event is written, and no slot claims again in that start | ADCL-52, ADCA-92 |
| The label `wait:owner` arrives before the marker       | exceptional | `verdictOf` after the create              | the ref is given back and the line is skipped as `wait-owner`                                                   | ADCL-55, ADCL-56 |
| Two takeovers of one expired claim                     | exceptional | `standingOf` after the post               | the newest marker holds the item. The other claim is lost and deletes no ref                                    | CNM-01, CNM-02   |
| The delete of an own ref with no marker fails          | exceptional | `applyDrop` in the recovery               | the run record stays, one event is written, and the next tick deletes the ref                                   | ADRC-27, ADST-90 |
| The runner ends while a slot keeps such a ref          | exceptional | `settledSlot` at the end                  | no finish runs, no live claim is named, and the record stays for the next start                                 | ADST-91..93      |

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
