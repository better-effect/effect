# Runner: the review categories

DL-479 splits a plan review and a code review into categories. This page says what the pick command does with them and what the runner does with their markers.

## The stages

- A category is one part of a review. Its stage is `<state>:<category>`.
- Plan review has `facts`, `criteria`, `standards` and `design`. Code review has `mechanics`, `tests`, `bugs` and `standards`. The list is `REVIEW_CATEGORIES` in `ze-factory/support/pick/src/categories.ts`. The other states have no categories.
- The claim ref of a category is `claim/<state>-<category>-<n>`, because git refuses `:` in a name. `claimRef` in `ze-factory/support/pick/src/model.ts` makes it.
- The `CLAIM` and `RELEASED` markers and the verdict of a category hold the stage: `stage=plan-review:facts`.

## The pick command

- The command lists categories only when `--states` names them: `--states plan-review:facts,plan-review:design`. A whole state in `--states` gives one line for the whole review. The default is whole states.
- When `--states` names a state and one of its categories, the whole state wins.
- The command prints one line for each open category. A category is open when it has no verdict, or when its newest verdict requests changes and a newer ready marker stands. An approved category stays closed in the next round. When all categories approve and a new round starts after that, all are open again. `MERGE WITHDRAWN` starts a new round of a code review too.
- A verdict for the whole review counts for each category. A live claim of the whole review hides its categories.
- The other rules are the rules of a whole review: the trusted authors, the end of a claim, the independence of the reviewer and the late round. The code is `chooseStages` in `ze-factory/support/pick/src/choose-stages.ts`. It calls `choose` for each category, with only the markers of that category.
- When each category approves and the label did not move, the command prints the whole review with the hint for an approved review.

## The runner

- The runner claims, orders and ends a review as a whole. It calls `choose`, and `choose` returns no category line. `checkLine` skips a category line with `unknown state`.
- The verdict of a category is no verdict of the whole review. It does not hide the item, and it does not approve it.
- The newest claim marker decides who holds an item. So a live claim of a category holds the item for the runner while it is the newest claim.

## Scenarios

| Scenario                                                      | Kind        | Handled by       | End state                                   | Test             |
| ------------------------------------------------------------- | ----------- | ---------------- | ------------------------------------------- | ---------------- |
| `--states` names categories                                   | valid       | `chooseStages`   | one line for each open category             | PKC-01 to PKC-06 |
| Another worker holds one category                             | valid       | `chooseStages`   | the other categories stay in the list       | PKC-07           |
| `--states` names a category that does not exist               | invalid     | `validStates`    | exit 2 and the usage line                   | PKC-11           |
| A whole verdict or a whole claim stands                       | valid       | `chooseStages`   | no category line                            | PKC-12           |
| All categories approve and the label did not move             | exceptional | `readCategories` | one line for the whole review with the hint | PKC-17           |
| `--states` names whole states, and one category has a verdict | valid       | `verdictAfter`   | one line for the whole review               | PKC-21           |
| The runner reads an item with the verdict of one category     | valid       | `verdictAfter`   | the runner claims the whole review          | ADRC-01, ADRC-02 |
| The runner reads an item with a live claim of one category    | invalid     | `holderOf`       | the line is skipped                         | ADRC-03          |
