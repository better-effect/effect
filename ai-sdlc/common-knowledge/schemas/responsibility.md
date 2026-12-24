# Schema: a responsibility

- A responsibility only does work. It is a file in `ai-sdlc/responsibilities/<folder>/`.
- The folder is the state in which the responsibility starts, or the area when no state fits.
- The name starts with a verb and names one outcome.
- Each section is inside a pair of tags. A section has no Markdown heading.
- `<when>`: the conditions that must be true. When one is false, you are in the wrong file.
- `<contract>`: what the file needs, may change, gives and keeps. Optional. The section "The contract" below gives its fields.
- `<do>`: the steps, in order, in plain terms.
- `<do-not>`: what is forbidden. Optional.
- `<then>`: the next file for each outcome, or "go back to your task".
- `<knowledge>`: exact knowledge files. Never a folder.
- The order is: when, contract, do, do-not, then, knowledge.
- It holds no command, no label name, no marker format, no tool name and no number.
- It names no role. Any agent can hold it.
- Some repetition between files is allowed.

## The contract

- Each line of the contract is one field: `- <field>: <value>`. A field with more than one item has an empty value, and one nested list line for each item, indented by two spaces.
- A value names things: an artifact, a marker by its fact code, an action, a row of the transition table, or a knowledge file. It never repeats a step of `<do>`.
- A value never names a responsibility or a task by its path. Name the next file in `<then>`.
- Each field is optional. A field that the file leaves out has its default below. So each file has a whole contract, also with no contract section.
- Write a field only when the file differs from its default, or when a case needs the field in plain sight.
- A file with no contract section is not migrated yet. Until it gets one, the defaults of `changes`, `retry` and `judgment` do not hold for it. It may make the changes that its steps name, within its role. Each change takes the read-back of `recover-ambiguous-write`. A step that needs a semantic judgment may use a model. The other defaults hold for it now.
- The fields are only these: `inputs`, `changes`, `outputs`, `invariants`, `on-failure`, `retry`, `done-when` and `judgment`. Another field is a defect of the file.

## inputs: the required artifacts

- Default: the inputs of its state in `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`, and the results of the earlier files on its path.
- An item names one artifact and its authority, as `ai-sdlc/common-knowledge/tracker/authorities.md` gives it.
- Read each input before the first step. An input is missing when a read that succeeded does not show it. A read that fails is a failed read of its class, not a missing input.
- A missing input that the `inputs` field names stops the file before its first step. Write the trace line `stop in <file>: input missing: <input>`. Then take the first line of the hand-off list of a stopped item in `inputs-before-execution.md` that names this input. When only its last line fits, release with the reason `blocked`, and record it with a `comment` with the marker <fact>tracker.markers:needs-a-person</fact> that names the missing input, and after it the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>.
- A path is complete when each input of each file on it is an output of an earlier file on the flow of the item.
- An input that a file of the process writes counts only when an earlier file on the flow of the item names it in `outputs`. The flow is the same run, or an earlier state that hands the item off by a row of the transition table. The event of that row counts as an output. An unmigrated file gives the outputs of its row.
- Only a fact that no process file writes comes from a plain read, for example an answer of a person or main.

## changes: the permitted changes

- Default: none. The file only reads. The runner posts the claim, beat, released and trace markers of a worker run, and a single-job pass posts the report that its task names. A report changes no state of an item.
- In a worker run, each change of this field is an effect of the result file: `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- An item starts with the kind of the change, then its scope: `artifact`, `commit`, `push`, `merge`, `pull-request`, `pr-body-line`, `marker`, `verdict`, `label`, `dependency`, `comment`, `issue` or `close`. `none` states the default. No change kind starts, wakes, messages or stops a session.
- Local work in a scratch worktree, and a run of a check, are no change. A file on the work branch that a later push carries is an `artifact`.
- A step may make only a change that this field names. `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md` sets what the role may do at all. This field narrows it and never widens it.
- A step that makes a change that the field does not name is a denied operation. The run writes a `stop` line and does not make the change. Sample: a file with a contract section but no `changes` field has a step that merges main into a branch. The merge is denied, also for an observer, whose role may update a branch. The same file may still read the item and post its report.
- An observer file may merge main only when its `changes` field names that merge. Today only `ai-sdlc/responsibilities/open-pr/update-a-branch-that-is-behind.md` names it. An observer file whose `changes` field lacks `merge` and that calls a branch update fails validation.

## outputs: what the file gives

- Default: none beyond the results that the next file reads. A file that moves the stage label gives the event of its row in `ai-sdlc/common-knowledge/states/transition-table.md`.
- An item starts with its kind, then the output and each field that a later file reads. The kinds are the kinds of a change, and `finding`, `result` and `report`.
- A `finding` goes into the verdict of the same run. A `result` is a value that a later step of the same run reads. Neither leaves the run alone.
- An output kind that is not on these lists is a defect of the file.

## invariants: what the file never changes

- Default: none of its own. The scope file of its state still holds.
- An item names one fact and how to compare it. Read it before the first step and again after the last step. The two reads must be equal.
- A fact that differs fails the exit check of the file. That is a failure: post no output that hands the item off.

## on-failure: the failure outcomes

- Default: each failed call takes the recovery of its class in `ai-sdlc/common-knowledge/failures/failure-classes.md`. A failed check of a step stops the steps. A missing input is handled as the field `inputs` says.
- An item names one failure and its outcome, for example the marker that the run does not post. It adds to the default, and it never replaces a recovery of a class.
- A failure stops the steps. Post no output of a later step. A ready marker or a verdict comes only when each step before it succeeded. The outcome is never `handed-off` or `completed` after a failure.
- A failure that no item and no class covers is a missing failure branch. Write the trace line `stop in <file>: no failure branch: <class or check>`. Post no output of a step. Add the effect `comment` with the marker <fact>tracker.markers:question</fact> that names the missing branch, and the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. The outcome is `blocked`.

## retry: the retry safety

- Default: safe to repeat, but only when the file makes no change. A file whose `changes` field names a change must give this field.
- An item starts with `read-back` or `stable-key`, then names the change that it covers.
- `read-back`: before a new attempt, read the authority of the change. The change is there: skip the attempt. This is the read of `recover-ambiguous-write` in the failure classes file.
- `stable-key`: the change holds a key that a second attempt finds, for example the run id in a marker. Look for the key before a new attempt.
- A repeated change with neither is a defect. Sample: a queue operation needs a read-back of the queue state or a stable key. A check that only reads repeats with no receipt.

## done-when: the completion

- Default: the last step is done and a line of `<then>` holds. A file that moves the stage label is done when each postcondition of its row in the transition table holds.
- An item names one fact and the authority that a read takes it from.
- A local copy never proves a fact of the remote or the tracker. A local commit is no pushed commit.
- Read each item after the last step and before the next file. One item is false: the file is not done. Follow `on-failure`.

## judgment: the steps that need a model or a person

- Default: none. A rule or a tool does each step with no model call: a count, a compare, a read, a run of a check.
- An item starts with `model` or `person`, then names the step. `none` states the default in plain sight.
- `model`: a semantic judgment, for example whether the tests cover a criterion.
- `person`: each kind of decision in `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`. Such a step is never `model`, also when two models agree. Sample: a license choice is a reserved decision. A line that marks it `model` is a defect.
