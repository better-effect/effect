# General

- Release the claim ref when you hand off, when you are blocked, and when you stop.
- Do not touch another agent's claim. Only the sweep frees a claim whose lease has expired.
- Your agent id is unique among all running sessions. A subagent never claims and never posts a `CLAIM`; it works under its parent's claim. Duplicates: `ai-sdlc/responsibilities/sessions/retire-a-duplicate-session.md`.

- fix a failed check, a conflict with `main` or a queue ejection,
- answer review findings or a dispute,
- review tests or code that wait for review,
- queue a merge-ready PR,
- plan, test or build an issue that the PR waits on through a `Depends on` line (DL-398).

A agent that finds such a PR takes it, even when another agent started it. The test writer and the implementer may also take each other's repair work on a PR whose tests they did not write. New issues wait until every open PR is either moving or waiting on a person.

```sh
gh issue list -R $R --state open --limit 500 --label "<stage label>" --search "-label:wait:owner sort:created-asc" --json number,title,body
```

- Expired leases: `ai-sdlc/responsibilities/any-stage/free-an-expired-claim.md` and `ai-sdlc/responsibilities/any-stage/escalate-a-repeated-expired-claim.md`. Only the sweep frees them.
