# Review categories

A plan review and a code review each have four categories. A person can take one category by hand. The runner takes a review only as a whole.

## The stages

- A category stage is written `<state>:<category>`. The list is `REVIEW_CATEGORIES` in `ze-factory/support/pick/src/categories.ts`.
- `plan-review` has `facts`, `criteria`, `standards` and `design`.
- `code-review` has `mechanics`, `tests`, `bugs` and `standards`.
- `claimRef` in `ze-factory/support/pick/src/model.ts` writes the colon as a dash: `claim/plan-review-facts-7`.

## The pick command

- It calls `choose` (`ze-factory/support/pick/src/choose.ts`), which gives one line for each open category.
- `--states` takes a whole state, for all its categories, or a category stage, for that one only.
- An approval closes its category. A request for changes closes it until the next ready marker of the author.
- A verdict of the whole state counts for each category.

## The runner

- It calls `chooseWhole`, which joins the category lines of an item into one line of the whole state.
- A verdict of one category is not the verdict of the review: while a category is open, the runner claims the whole review, with the ref of the whole state.
- A live claim of one category holds the item. `holderOf` in `ze-factory/domain/process-rules/src/markers.ts` finds it, and the runner logs `line-skipped`.

## Scenarios

The `PKC` cases are in `ze-factory/support/pick/test/pick-categories.spec.ts`. The `RVCT` cases are in `ze-factory/domain/claims/test/review-categories.spec.ts`.

| Scenario                                 | What happens                                                       | Case            |
| ---------------------------------------- | ------------------------------------------------------------------ | --------------- |
| No category has a verdict                | The pick command lists each category. The runner claims the whole. | PKC-01, RVCT-01 |
| One category has a verdict               | The pick command drops it. The runner claims the whole.            | PKC-03, RVCT-02 |
| One category has a live claim            | The pick command hides it. The runner leaves the item.             | PKC-07, RVCT-03 |
| A token that its state does not have     | The pick command prints the usage line.                            | PKC-11          |
| Each category has a verdict, one refuses | Neither gives a line.                                              | PKC-19, PKC-24  |
