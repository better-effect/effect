# Failure classes

## Success

- A call is one run of an action of a setup file: a read or a write on the tracker, on the remote of version control, or of the pick tool.
- A call succeeds only when all of these hold: it exits with 0, its output has the form that the line of the action gives, and a call that reads pages read every page.
- Each other result is a failure. A failure has exactly one class of the list below.
- A failure never becomes a success. No class, no retry and no later read turns the result of a failed call into a success. Only a new call that succeeds is a success.
- A write is a call that changes the tracker or the remote: a comment, an edit, a label, a dependency, a claim ref, a push. Each other call is a read.

- A run that holds no claim on the item, for example the sweep, releases nothing and changes no outcome of another run. When its budget is used up, it skips the item and names it in its note.
- A refusal by a local hook (pre-commit or pre-push) is no failure of a call. It is the result of a check. Fix its cause as your step says. It has no class and no budget.

## The classes

Take the first line that is true. The class of the failure is its key.

- `setup-named`: the line of the action in its setup file names this response and says what it means. Do what that line says. When that line says to handle it as a refused write, go on to the next line of this list.
- `ownership-lost`: a read that succeeded shows that the newest `claim` or `released` marker of the item is not your claim with your run id. Or the remote refuses your claim create because the ref exists.
- `credentials-lost`: the call went without your token. The status is 401, or the text says that the rate limit is used up for an IP address, or a tool says that it has no token. Or the status is 403 with the text "Resource not accessible by integration", and the same action succeeded earlier in your run: the right did not go away, the call went with another credential.
- `rate-limited`: the status is 429. Or the status is 403 and the text holds the words "rate limit". Or the response names a time to wait before the next call.
- `permission-denied`: the status is 403, and the text does not hold the words "rate limit". Or the remote refuses a push for a right or a rule of the branch, not because the branch moved.
- `invalid-transition`: the status is 422. Or the write would move an item from a state that its stage label does not hold.
- `stale`: the remote refuses a push because the branch moved. Or the status is 409. Or a read before the step shows that the copy that the step uses is older than its authority: a pick line, a head sha, a snapshot of the item, a local copy of main.
- `outage`: the call got no response, and the request was not sent: the name of the host did not resolve, or the connection was refused. Or a read got no response: a timeout or a reset of the connection. Or a read got the status 500, 502, 503 or 504.
- `ambiguous-write`: a write got a timeout, a reset of the connection, or the status 500, 502, 503 or 504, after the request was sent. Or a write ended in a way that no line above names. Or the process of the write was killed before it printed its result. The write can have taken effect, or not.
- `unrecognized`: a read ended in a way that no line above names. Examples: an exit 0 with no output where the action prints a line, an exit 0 with output in another form, a non-zero exit with a text that no line names.

Two 403 responses:

- A 403 with the text "secondary rate limit" is `rate-limited`. It gets a wait and a retry.
- A 403 with the text "Resource not accessible" is `permission-denied`. It gets no retry. One exception: the same action succeeded earlier in your run. Then it is `credentials-lost`: export the token, then attempt once more with the action of the setup file, not a tool of your session.

A refusal by a connector:

- A connector is a tool that the harness of your model brings. It is not an action of a setup file. Write to the tracker only with the actions of its setup file.
- A refusal by a connector is no failure of your step and gets no class. Do the same write with the action of the setup file. A 403 from a connector is no `permission-denied`.

## The retry budget

- Each class has a budget: <fact>limits:retry</fact>. The budget is the total number of attempts of one operation on one item, the first attempt included.
- An operation is one action of a setup file on one item, for example the push of the branch of issue 42, or the post of a comment on issue 42.
- An attempt is a request that the call sent. A call that you do not make, because a breaker is open, is no attempt.
- The budget counts across runs. A pause, a resume by the next run of your slot, and a takeover of an expired claim do not reset it.
- The count lives in the ledger of the host: <action>host-state:count-attempt</action> adds one attempt and prints the new count, and <action>host-state:read-attempts</action> prints it.
- The count is also in the trace note. A run that ends before its operation succeeds writes one `retry` line for it: `retry in handle-a-refused-write: <class> <action> attempt <k> of <budget>`.
- At the start of a step, the count of an operation is the larger of two numbers: the ledger, and the newest such `retry` line on the item for that action. So a resume on another host keeps the count too.
- The count of an operation ends in two cases only. The operation succeeds: run <action>host-state:clear-attempts</action> for it. Your run posts a `released` marker for the item: run <action>host-state:clear-item-attempts</action>.
- When the count reaches the budget, make no more attempts of that operation. Follow the line "used up" of the recovery of its class.
- A budget of 1 is no retry: the first attempt is the only attempt.

## The recovery of each class

Each class has exactly one recovery line below, with the key `recover-` and the key of the class. Do the line of the class. Do nothing else.

- `recover-setup-named`: do what the line of the action says. Its numbers count against the budget of the class that this list gives the response when the setup line is ignored.
- `recover-ownership-lost`: no retry. The outcome of the run is `ownership-lost` at once, and for good. Push nothing and write nothing more to the item. The run never takes the item back, also when a later read shows no other owner.
- `recover-credentials-lost`: run <action>tracker:export-token</action> in the same shell, then attempt again. Used up: handle it as `permission-denied`.
- `recover-rate-limited`: open the breaker of the scope of the call, with the time that the response names. Wait as the rules of the outage breaker say. When the setup of the tracker gives another form of the action in another scope, use that form while the breaker is open: it is a new call in that scope. Examples: <action>tracker:find-own-claim-comment-graphql</action>, <action>tracker:edit-comment-graphql</action> and <action>tracker:delete-claim-graphql</action>. Used up: keep the claim and its worktree, write the `retry` line in the trace note, and end the run. The lease or the next run of your slot continues the item. A rate limit never makes the outcome `blocked`, never asks a person and never stops the slot.
- `recover-permission-denied`: no retry. The outcome is `blocked`. Release as the release of a claim says for a call that only a person makes: post the owner question with the denied action and its response, and add the label <fact>tracker.labels:waiting-on-a-person</fact>. When the denied call is the release itself, end the run with no write, as `outage` used up says.
- `recover-invalid-transition`: no retry. Verify your ownership with a read, as the rules of failed reads say. Ownership lost: as `ownership-lost`. Otherwise the outcome is `failed`: release with the reason `stopped`, and write a `stop` line that names the write and its response.
- `recover-stale`: refresh. Read the copy again from its authority, for example a pick run with no cache, a fetch, or a new read of the item. Then decide the step again from the fresh read. Never send the old request again unchanged. Used up: the outcome is `failed`, release with the reason `stopped`.
- `recover-outage`: open the breaker of the scope of the call. Wait as the rules of the outage breaker say, then attempt again. Before a write, verify your ownership first. Used up: when the tracker takes writes and your ownership is verified, the outcome is `blocked`: release with the reason `blocked`, and name the scope and the class in the marker. Otherwise the outcome is `failed` with no write: post nothing on the item, keep the worktree, and let the lease end.
- `recover-ambiguous-write`: verify first, always. Read the authority of the fact that the write sets: the comments of the item for a marker (its first line and your run id; for a `pick` marker use <action>tracker:find-own-pick</action>, never the comments), the labels for a label, <action>vcs:read-remote-head</action> for a push, <action>vcs:list-remote-claims</action> for a claim ref. The write is there: it succeeded. The write is not there: verify your ownership, then attempt again. The verification read fails: it is a failed read of its own class. Do not send the write again until a verification read succeeds. Used up: as `outage` used up.
- `recover-unrecognized`: it is a failed read, never a success, and never an empty result. Attempt again. Used up: as `outage` used up.

## Completeness

- The list of classes, the list of recoveries and the budgets of <fact>limits:retry</fact> name the same classes, each exactly once.
- A class with no recovery line or no budget, or a recovery line or a budget with no class, is a defect of the process. A later change adds the check that fails on it. Until then, the change that adds a class adds its recovery and its budget in the same change.
- A new kind of failure gets the class of the first line of the list that is true for it. When it needs another recovery, add a class, its recovery line and its budget in one change.

## Samples

- A pick run fails with a 403 and the text "You have exceeded a secondary rate limit". The class is `rate-limited`: the text holds "rate limit". The breaker of its scope opens.
- A label swap fails with a 403 and the text "Resource not accessible by integration". The class is `permission-denied`. No retry. The run asks a person.
- A beat of the claim comment fails with a 403 and the text "Resource not accessible by integration". The run edited the same comment 6 minutes before. The class is `credentials-lost`. The run exports the token and edits once more. Only when that edit fails too, the class is `permission-denied`.
- A read of the dependencies exits with 0 and prints a page of HTML. The output has another form. The class is `unrecognized`. The read failed: it is no empty list.
- A post of a `RED READY` marker gets a timeout after the request was sent. The class is `ambiguous-write`. The run reads the comments of the issue first. It finds the marker with its run id: the post succeeded, and the run posts no second marker.
- A push is refused because the remote branch moved. The class is `stale`. The run fetches, reads the newest claim marker and the branch again, and decides the step again.
- A run on issue 42 has an outage on a push, with a budget of 4. It attempts 3 times and pauses with the line `retry in handle-a-refused-write: outage vcs:push-branch attempt 3 of 4`. The next run of the slot resumes. It reads the count 3 and has one attempt left. That attempt fails too. The budget is used up, and the run releases with the reason `blocked`.
- Someone adds the class `quota-exceeded` with no recovery line. The change is incomplete until it adds `recover-quota-exceeded` and its budget.

<setup>

- `ai-sdlc/setup/host-state.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
