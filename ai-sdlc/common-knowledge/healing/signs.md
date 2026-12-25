# Signs that the process is sick

A repeated pattern:

- Three reviews of different items give the same finding.
- Three issues ask the same question.
- The same gate fails on three PRs for the same cause.
- An agent does the same action on one item three times, and the item does not change.
- Agents skip the same item in three sweeps.
- The claim on one item expires three times.
- A person rejects two model decisions on the same topic.

A deadlock:

- Two items wait on each other.
- One item goes between the same two states four times.
- A claim is extended for two hours, with no new commit and no new comment. The run that beats it is stuck.
- An item waits on a person, and no question is open on it.

A path that the files do not give:

- Two sessions read the same file off the path.
- Two trace notes name a guess, a search or a stop in the same file.
- A live file that no session read for a week.

An unknown state:

- An open issue whose stage record gives a stage, and whose stage label is missing or names another stage. An open issue with no stage label and no stage marker is in the backlog: it is no sign.
- An open issue holds two or more stage labels.
- A state lacks the marker that the state needs.
- An open PR has no issue.
- A closed issue has an open PR.
- An issue is in a state for which the route by state has no line.
- A claim ref with no claim marker of its state at all: a quarantined ref. Name it as a proposed repair. Only a person deletes it. A ref `claim/job-<job>` is the lease ref of a single-job slot: it is no sign.
