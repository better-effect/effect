# Repository config: the slots

- A worker slot of a machine: `<prefix>-worker-<n>`, numbered from 1. The prefix is necessary on every machine, also on the owner's machine: two sessions with one agent id read the claims of each other as their own.
- The prefix of a machine is agreed in the sweep log, and it is in the start line of its runner.
- The slots with one job each: `<prefix>-sweep`, `<prefix>-triage`, `<prefix>-watch`, `<prefix>-polish` and `<prefix>-heal`. One machine at a time holds the lease of each job.
- An agent id is `<login>/<machine>/<slot>`.
- The runner of each machine holds its slots. A person chooses them at its start.
