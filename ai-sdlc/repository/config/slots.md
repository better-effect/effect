# Repository config: the slots

- A worker slot of the owner's machine: `worker-<n>`, numbered from 1.
- The slots with one job each: `sweep`, `watch`, `polish` and `heal`.
- A slot of another machine starts with the prefix of that machine, agreed in the sweep log: `<prefix>-worker-<n>`.
- An agent id is `<login>/<machine>/<slot>`.
- The session tool holds the schedule of each slot: which slots run, and how often. Only a person changes it.
