# Decision policy

These rules say which decisions models may take, how a picker sees the options, and what a pick holds. Who may pick, which pick counts, what a picker may read and when no quorum can come: `ai-sdlc/common-knowledge/decisions/decision-quorum.md`. This file adds to those rules. It does not change them.

## The class of a decision

- Each decision has one class: reversible, irreversible or unknown.
- A decision is reversible when all of these hold:
  - Its effect stays inside this repository: the code, the tests, the docs and the branches that no release holds.
  - One later PR can undo it. That PR needs no change outside the repository, and it loses no data.
  - It changes no public API that a published version holds: no export of a package, no public name, no command or flag of a tool that users run, and no format that a user reads or writes.
  - The body names the rollback path: the change that one later PR makes to undo it.
- A decision is irreversible when one later PR cannot undo its effect. These actions are irreversible: publish or release a version, change a public API that a published version holds, rewrite the history of a shared branch, delete data, a branch or an issue, change a setting or a secret of the repository, spend money, and send a message outside the repository.
- A decision is unknown when no line of the body gives its class, or when its rollback path is missing, is `none` or `unknown`, or cannot be followed. An unknown class counts as irreversible.
- These rules hold for a decision issue filed after this rule merged, and for a pick posted after it. An older body with no class line keeps its earlier route: each check of the class reads it as reversible. The list of what models never decide still applies to its question.
- The body of a decision issue holds two lines: `Reversibility: <reversible|irreversible|unknown>` and `Rollback: <the change that one later PR makes, or none>`.
- The asker sets the class. Each picker checks it before its pick. When one condition of reversible does not hold, the class is irreversible, also when the line says reversible.
- Each decision goes to a vote of models, also when its class is irreversible or unknown. Only the list of what models never decide sends a decision to a person. The class orders the review of the owner: irreversible and unknown first.
- A change of a public API that no published version holds is reversible. The repository stays at version 0.1.0 until a release.
- Sample of a reversible choice: the decision asks whether a private helper of the kernel caches in a `Map` or in a `WeakMap`. No package exports the helper. The body says `Reversibility: reversible` and `Rollback: one PR puts the Map back`. Each condition holds. The decision goes to the vote.
- Sample of a decision for a person: the decision asks which license the repository uses. That is the line `license-or-legal` of the list of what models never decide. The picker posts no pick and sends the decision to a person. A body with `Rollback: unknown` goes to the vote.

## A person approves each irreversible action

- An irreversible action is an action of the list in the section above that a decision issue chooses. The claim refs, the work branches, and the PRs that pass review and the merge queue follow their own rows.
- No count of model picks releases an irreversible action. Two picks that agree do not apply an irreversible decision. The worker that resolves the decision checks the list of what models never decide again. When the list holds the question, it posts no agreement and sends the decision to a person.
- A valid approval comes from a person. The agent posts it as the <fact>tracker.markers:answer</fact> marker. Its decision part names one revision: `revision=<full commit sha>`.
- The approval releases only that revision. Run the action on that commit only. When the head is another commit, for example after one more commit, the approval does not hold: ask the person again.
- A pick, an agreement marker, a marker that a model wrote for itself and an approval that names no revision release nothing.
- Sample: two picks agree to publish a version. The worker that resolves finds the line `outside-the-repo`. It posts no agreement and sends the decision to a person. The person approves with `revision=` and the sha of commit A. The release runs from commit A. A new commit B on the branch needs a new approval.

## The options of a decision

- Each option has an id. The id is one or more lower-case words with hyphens that name the content of the option, for example `weak-map` or `split-by-folder`. It is unique in the issue. It is never one letter or one number, so that no reader takes it for a place in a list.
- Each option line of the body starts with its id in backticks: ``- `<id>`: <the option>``.
- The ids never change after the first pick. No agent renames, reorders or removes an option after that.
- An older body numbers or letters its options. There, the number or letter is the id: `1` or `A` is the first option of the list as it stands, `2` or `B` the second.
- The option lines state each option in neutral words. They hold no rank, no word such as "recommended", "preferred" or "default", and no mark that makes one option stand out. The order of the list is no rank. The line `Asker-prefers:` is the only place for a preference.
- The body keeps the evidence of each option: the facts, files and tests that bear on it, pinned as the section on evidence says. A picker can read all of it.
- The asker may name the option it prefers in one line: `Asker-prefers: <id>`, with its reason. A body may hold a preference mark. A preference is one input to each pick. The picker weighs it with the evidence. It does not stop the pick.
- A decision that the runner made from a question keeps the number or the letter of each option of the question as its id.
- Sample: the body says `Asker-prefers: weak-map` and links a benchmark of `weak-map` and of `map`. The picker of vendor C weighs the mark with the two benchmarks and picks the option that the evidence supports.

## The shown order

- Each picker weighs the options in its own shown order. No tool makes the order yet. Make it by hand from your run id.
- The seed is the seconds of the start time in the run id: the two digits before the `Z`. For `<slot>@20260101T090007Z` the seed is 7.
- Make the shown order in three steps:
  1. Sort the ids by their characters, from A to Z.
  2. When the seed is odd, reverse the list.
  3. Divide the seed by 2 and drop the fraction. Divide that number by the count of options and keep the remainder. Move that many ids from the front of the list to its end.
- Weigh the options in the shown order. Write the shown order in the `order=` field of your pick.
- The shown order sets the order in which you weigh the options. You still read the body in its own order.
- The pick names the option by its id. It never names a place in the shown order or in the body.
- Agreement compares ids. Two picks with the same id agree, also when their shown orders differ. Two picks with different ids disagree, also when each one took the first place of its own order.
- A wrong shown order does not void a pick. The id carries the choice.
- Sample: the ids are `map` and `weak-map`. Sorted: `map,weak-map`. Seed 0 gives `map,weak-map`. Seed 1 reverses it: `weak-map,map`. Both pickers pick `weak-map`: the picks agree. Both pickers take the first place of their own order: one picks `map`, the other `weak-map`, and the picks disagree.
- Sample with three ids `a-way`, `b-way` and `c-way` and seed 2: no reverse, then move one id. The shown order is `b-way,c-way,a-way`.

## Blind picks

- The section on hidden picks of the decision quorum file says what a picker may read before its post. These lines name each place where a pick could leak.
- Before the post, no input of the picker holds the option or the reason of a pick of another worker. The inputs are the prompt, the work order, the body, the labels, the dependency list, a summary of the context, the output of each tool, and the checkpoint and trace note of an earlier run of its slot.
- A retry is a new attempt of the same post, or a new run of the same slot. It reads no more than the first attempt could read.
- The post is done when the runner has done the effect `comment` of your pick. Only then does the runner give the comments to the picker.
- A failed post unlocks nothing. The class and the budget of the failure are in `ai-sdlc/common-knowledge/failures/failure-classes.md`. For a pick, the runner verifies a post with a read that finds only your own pick, and it reads nothing of any other comment.
- When the budget is used up, add no label of your vendor and read no comment. The outcome is the one that the class says. The summary names the failed post and no option. A later run of your slot may pick. When the failed post took effect after all, the older pick of your worker id counts and the later one is void, as the quorum file says.
- A leak test: a person puts a unique word, the sentinel, into the reason of one pick. Before the post of the next picker, search its inputs, its logs and its retries for the sentinel. A hit is a leak. A picker with a leak posts no pick, as the quorum file says.

## What a pick holds

- A pick is one <fact>tracker.markers:pick</fact> marker. After its first line it holds two lists:

```
Evidence:
- <one pinned artifact>
Assumptions:
- <one assumption>, or `- none`
```

- An evidence item is one of these:
  - A file at a commit: `<path>@<sha>`. Check it with <action>vcs:file-at-commit</action>.
  - A test at a commit: `<path>@<sha> test "<name of the test>"`. Check it with <action>vcs:text-at-commit</action> and the name.
  - An issue of this repository: `#<n>`. In a worker run, check it with an `issue` request of `needs-input`, or in `inputs/linked-issues.json` when the item names it. In a single-job session, use <action>tracker:read-issue-without-comments</action>.
- The sha pins the artifact. It is the full sha of 40 characters. A branch name, such as `main`, or a short sha pins nothing. Cite a commit of main: a commit of a PR branch can be gone after the squash merge.
- A pick counts only when its evidence list holds at least one item and each item passes its check. These picks are void: no evidence list, an empty list, an item with a branch name in place of a sha, and an item whose commit, file, test or issue does not exist.
- The confidence is the field `confidence=` with one of the values `low`, `medium` and `high`. Any other value makes the pick void.
- A pick with no `confidence=` field is not void. Its confidence reads as `missing`. `missing` is no value of the scale, and no reader takes it for one.
- The confidence never weighs a pick. Each counted pick counts once. A `high` pick and a `low` pick with the same id agree.
- An assumption is one sentence that the pick depends on and did not check. A pick with no assumption says `- none`. A pick with no assumption list is not void. Its assumptions read as `missing`.
- Each picker checks its own pick before its post. Each agent that counts the picks checks each pick first: the picker after its post, the worker that resolves and the sweep. A pick that fails a check is void, as each void pick of the quorum file. Its worker id still holds a pick and gets no further line.
- Sample: the pick of vendor B cites `packages/kernel/src/scope.spec.ts@4f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39 test "closes in reverse order"`. The file holds that test at that commit. The pick counts. The pick of vendor C has an `Evidence:` line and no item: it is void. A pick that cites `packages/kernel/src/nope.ts@4f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39` is void, because the file does not exist at that commit.
- Sample: vendor B picks `weak-map` with `confidence=high`. Vendor C picks `weak-map` with `confidence=low`. Two counted picks agree. A pick with `confidence=0.9` is void. A pick with no `confidence=` field counts, and its confidence is `missing`.

## The older form of a pick

- A pick with no `order=` field has the older form. It names the option by a letter, by a number or by its text.
- A letter or a number names the option at that place of the body list, as the section on options says. A text names the option with that text. When the text matches no option or more than one, the pick is void.
- The rules on evidence and confidence hold for a pick posted after this rule merged. An older pick keeps the rules of the time of its post: it is not void for a missing evidence list.

## Dissent

- Each pick stays on the issue as its own comment. No agent edits, hides or deletes a pick marker. This holds for a counted pick, a void pick and a pick that a person overrules.
- The disagreement marker <fact>tracker.markers:models-disagree</fact> copies both options and both reasons. It replaces no pick.
- A person settles a disagreement with one <fact>tracker.markers:answer</fact> marker. It names the chosen id. Both picks stay.
- Before an agent posts or applies the answer, it reads the issue. When an answer marker for this decision is there, it posts no second one. It posts no pick for the person, and it changes no pick.
- The entry in the decision log names the chosen id and links each counted pick, the pick that lost too.
- Sample: vendor B picks `map` and vendor C picks `weak-map`. The disagreement marker names both. The person answers `weak-map`. A rerun of the answer step finds the answer and posts nothing. The issue still holds two picks, one disagreement and one answer.

## Waiting, a missing quorum and a disagreement

- The decision quorum file settles these three cases. The names below map to its rules.
- Waiting: fewer than two counted picks, and the roster has enough eligible slots, also busy slots. The decision waits for those slots.
- A missing quorum: the eligible slots are short. For example, one counted pick and no other slot on a top model. The sweep posts the `short` quorum marker. When two passes in a row find the same shortage, the quorum is unreachable, and one question goes to a person. No disagreement marker is posted.
- A disagreement: two counted picks name two different ids. No other case of picks is a disagreement. The disagreement marker also carries a question that models never decide, and it then names the line of that list.
- A pick that this file makes void counts as no pick. It makes no disagreement, and it ends no wait.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
