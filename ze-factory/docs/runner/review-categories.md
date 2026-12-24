# Runner: the review categories

DL-479 splits a plan review and a code review into categories. This page says what the pick command does with them and what the runner does with their markers.

## The stages

- A category is one part of a review. Its stage is `<state>:<category>`.
- Plan review has `facts`, `criteria`, `standards` and `design`. Code review has `mechanics`, `tests`, `bugs` and `standards`. The list is `REVIEW_CATEGORIES` in `ze-factory/support/pick/src/categories.ts`. The other states have no categories.
- The claim ref of a category is `claim/<state>-<category>-<n>`, because git refuses `:` in a name. `claimRef` in `ze-factory/support/pick/src/model.ts` makes it.
- The `CLAIM` and `RELEASED` markers and the verdict of a category hold the stage: `stage=plan-review:facts`.

## The pick command

- The command calls `choose`. It prints one line for each open category of a plan review or a code review. With `--states plan-review:facts` it prints only that category.
- A category is open when it has no verdict, or when its newest verdict requests changes and a newer ready marker stands. An approved category stays closed in the next round. When all categories approve and a new round starts after that, all are open again. `MERGE WITHDRAWN` starts a new round of a code review too.
- A verdict for the whole review counts for each category. A live claim of the whole review hides its categories.

## The runner

- The runner claims, orders and ends a review as a whole. It calls `chooseWhole`, which gives one line with the whole state for an item with an open category. Do not call `choose` in the runner: `checkLine` skips a category line with `unknown state`, so no review would start.
- The verdict of one category does not close the review for the runner. The item stays in the list while a category is open.
- The newest claim marker decides who holds an item. So a live claim of a category holds the item for the runner while it is the newest claim.

## Scenarios

| Scenario                                                        | Kind    | Handled by    | End state                                    | Test             |
| --------------------------------------------------------------- | ------- | ------------- | -------------------------------------------- | ---------------- |
| The pick command lists a plan review or a code review           | valid   | `choose`      | one line for each open category              | PKC-01 to PKC-06 |
| `--states` names a category that its state does not have        | invalid | `validStage`  | the usage line                               | PKC-11           |
| The runner reads a plan review with no category verdict         | valid   | `chooseWhole` | the runner claims `claim/plan-review-<n>`    | RVCT-01          |
| The runner reads a plan review with the verdict of one category | valid   | `chooseWhole` | the runner claims the whole review           | RVCT-02          |
| The runner reads an item with a live claim of one category      | invalid | `holderOf`    | the line is skipped                          | RVCT-03          |
| The dry run reads a plan review                                 | valid   | `chooseWhole` | the item is named once, with its whole state | ADDR-13          |
