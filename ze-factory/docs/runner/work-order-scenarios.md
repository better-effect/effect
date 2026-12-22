# Runner: scenarios of the work order

The text of the work order is in [work-order.md](work-order.md). Kind: V is a valid case, I is an invalid case that the model or the item can fix, X is an exceptional case. The test ids are in `ze-factory/domain/work-order/test` unless a path is given.

| Step          | Scenario                                                | Kind | Handled by                         | End state                                                       | Test id           |
| ------------- | ------------------------------------------------------- | ---- | ---------------------------------- | --------------------------------------------------------------- | ----------------- |
| target branch | green, local branch with own commits, detached worktree | V    | `finishOrder`, `branchOf`          | `targetBranch` is `issue-<n>`                                   | ADWO-92, ADWO-93  |
| target branch | adopted PR in this repository                           | V    | `branchOf`                         | `targetBranch` is the head branch of the PR                     | ADWO-95           |
| target branch | local commits and no remote branch                      | X    | `branchOf`                         | `issue-<n>`, detached worktree                                  | ADWO-94           |
| target branch | review order on a fork PR                               | V    | `branchOf`                         | `issue-<n>`, never the branch of the fork                       | ADWO-91, ADWO-96  |
| fork          | red or green order, PR head in another repository       | I    | `forkEnd`                          | `pull-head-in-fork` before the worktree, event logged           | ADWO-90           |
| fork          | head repository differs from the config only in case    | X    | `inForkOf`                         | not a fork, ordered                                             | ADWO-90B          |
| inputs        | list file under 200000 bytes                            | V    | `cutJSONList`                      | whole list, `truncated` false                                   | WOIC-01           |
| inputs        | list over the bound, bodies cut                         | I    | `cutJSONList`                      | `truncated` true, every item kept                               | WOIC-02           |
| inputs        | list too big even with short bodies                     | I    | `newestThatFit`                    | first item and the newest items, `totalCount` set               | WOIC-03           |
| inputs        | 300 comments of 1500 bytes, 150 of 2000 bytes           | X    | `nestedCost`                       | real file under the bound                                       | WOIC-06, ADIN-27  |
| inputs        | JSON list file written                                  | V    | `writeInputs`                      | never cut by bytes, valid JSON                                  | ADIN-27, ADIN-28  |
| inputs        | text file over the bound                                | I    | `cutTail`                          | ends with the `[cut: ...]` line                                 | ADIN-25           |
| inputs        | body history over the bound                             | I    | `boundHistory`                     | first entry and the newest edits that fit the real file         | WOIB-06           |
| inputs        | linked issue with markers of untrusted authors          | I    | `linkedRefsOf`, `readOne`          | only trusted markers feed the row and the verdict links         | ADLI-15           |
| inputs        | title of 400 characters                                 | X    | `cutText`                          | cut at 300 characters                                           | ADLI-14           |
| rules         | write order                                             | V    | `orderRulesOf`                     | commit rule, gate rule, `Do not push.`                          | ORK-01            |
| rules         | review order                                            | V    | `beforeRulesOf`                    | no commit rule, `Push is not an effect of this state.`          | ORK-02            |
| rules         | read order                                              | V    | `beforeRulesOf`                    | no push sentence, scratch worktree only                         | ORK-03            |
| answer part   | order that allows a push                                | V    | `pushSentence`                     | the `sha` of `RED READY` and the push-before-marker sentence    | ADWX-26           |
| answer part   | order that allows no push                               | X    | `pushSentence`                     | no sentence about a push or about commits that are not pushed   | ADWX-26B          |
| follow-up     | gate follow-up, no effect done                          | I    | `gatePart`, `gateEffectsText`      | says that no effect is done, names `<run folder>/work-order.md` | ADWX-09           |
| follow-up     | gate follow-up after effects of an earlier round        | I    | `gateEffectsText`                  | the first `<n>` effects are done and come first again           | ADWX-29B, GPD-05B |
| follow-up     | refused follow-up                                       | I    | `refusedPart`, `effectsText`       | names the refused effect and the done effects                   | ADWX-11           |
| follow-up     | gate follow-up with 25 findings                         | X    | `gatePart`                         | 20 shown and the count of the rest                              | ADWX-29           |
| plan-base     | saved body with a header, 65536 characters of 4 bytes   | V    | `planBaseStep`, `SAVED_BODY_LIMIT` | read and checked                                                | GPD-06B           |
| plan-base     | body file the model wrote, over 65536 bytes             | I    | `planBaseStep`                     | follow-up that names the file                                   | GPD-06            |
