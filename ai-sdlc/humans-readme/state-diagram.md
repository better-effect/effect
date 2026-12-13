# State diagram

One row per (state, event); where two rows could match, the row says which wins. "→" is the next state.

Kind switch, sync PR (its tracking issue carries `kind:tracking`, `sync.md`): every row that would move it to green (I10, I19, I20, I24, I34, I35) posts its comment as usual (I10: the verdict on the PR), then posts `SYNC RETURN <row>: <the marker, or for I10 a link to the verdict>` on the tracking issue and removes the stage label instead of setting `stage:green`. `SYNC RETURN` is the one marker the sync role looks for. It repairs the same PR and puts `stage:code-review` back. I30 skips a tracking issue whose newest marker is `SYNC RETURN`. Its review needs no plan (`code-review.md`, step 2).

```mermaid
stateDiagram-v2
    direction LR
    [*] --> plan: I01 intake, I30 orphan PR
    plan --> plan_review: I06
    plan_review --> red: I08
    plan_review --> green: I09 no RED files
    plan_review --> plan: I10, I11, I38
    red --> red_review: I13, I16
    red_review --> green: I14
    red_review --> red: I10, I11, I38
    green --> red: I15 DISPUTE
    red --> green: I17
    green --> code_review: I18
    code_review --> green: I10, I11, I19, I20, I35
    code_review --> merge: I21, I22
    merge --> code_review: I04, I23, I33
    merge --> green: I24, I34
  merge --> merge: I40 queue retry
  green --> plan: I37 plan gap
  green --> plan: I41 changed-lint gap
  plan --> green: I42 files added
  plan --> plan_review: I43 verified
  plan_review --> [*]: I44 verified
  green --> red_review: I45 RED carried
  code_review --> plan: I37
    merge --> [*]: I25
    green --> plan_review: I36 plan amendment with additions
    note right of code_review
        wait:owner can sit on any stage (I03, I12, I22, I27, I32)
        and stops every pick until it is removed (I04, I05; I23, I33, I34 for a merge hand-off).
    end note
```
