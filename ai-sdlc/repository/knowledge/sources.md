# Sources of this repository

## Sources of truth

- The work queue is the issues of the tracker. Nothing else is a queue.
- Google Drive is the master of decisions and prose. Agents never edit Drive.
- `docs/architecture/**` is a copy of Drive. Never edit it in a PR.
- The specs are in `docs/specs/`: `api-spec-all.md`, `behaviour-spec-all.md`, the ledger and `api-sources/`. This folder is the master of the specs. A plan that cites a path under `docs/architecture/specs/` names the old place: read the same file under `docs/specs/`.
- Platform standards are in `docs/architecture/arc42/G8-platform-conventions.md`; the index and shared rules are in `docs/architecture/arc42/G0.md`.
- The decision records are in `docs/architecture/arc42/D1.md`. `ai-sdlc/` holds no decision records.
- The copy of `D1.md` can lag Drive. A decision id newer than its last row is not in the repo yet. Take its wording from the `ANSWER` comment, the issue or the PR that cites it, and do not search further. When none of them holds the wording, ask a question.
- The conversion docs moved from `docs/architecture/conversion/` to `docs/conversion/`. An issue can still name the old folder.
- The process text moved to `ai-sdlc/`: `docs/process.md`, `docs/agent-guide/runbooks/` and the numbered sections of `AGENTS.md` are gone. Search `ai-sdlc/` for the words of the cited section.
- `docs/api-map/` and its generator are gone, and nothing replaces them. Drop a step or a criterion that asks for them. `docs/naming-audit/` is gone too: `tools/scripts/vocabulary.json` holds the names.
- An issue can cite a list that the repository does not hold, for example a count of review cases. Search the repository and the linked issues once. When the list is not there, plan the cases that the acceptance criteria and the specs name, drop the count, and say so under Caveats. Ask no question.
- An old question can have no issue that you find: search `docs/architecture/arc42/D1.md` for `Q<n> A`, the answer that a decision row names.
- A cited `R5 D-<n>` is a row of `docs/architecture/decisions/R5-decision-list.md`. The folder `docs/architecture/arc42/` has no `R5.md` and no `G5.md`.
- A spec that looks wrong, or a missing decision, is a question. Do not work around it. Do not decide it yourself.

## Standards

`docs/architecture/arc42/G8-platform-conventions.md` (PC-xx, EA-xx, ST-xx rows).

- The repository holds no table of the ST-xx rows. The arc42 files and `docs/specs/` cite each row by its id and name, for example "ST-21 Issues" in `docs/architecture/arc42/G0.md`. Search `docs/` for the id, and use the name and the text of the citing line.

## Sync files

- The start: the Drive doc "G0 Index" and the newest handoff.
- The mirror: `docs/architecture/**`, one Markdown file for each doc.
- The first line and the state paragraph of `docs/architecture/README.md` hold the handoff, the date and the highest decision id.
- The decision index: `docs/decisions/`, a folder of this repository. It is no part of the mirror, and it is not `docs/architecture/decisions/`. The rules of a sync for the index apply only when the folder already exists on the base of the sync. A sync never creates it. The index keeps its own page and link conventions.
- A new decision id: the id of a row of `docs/architecture/arc42/D1.md`, or a spec Q id in its source, that the sync introduces relative to its base. A reference in prose adds no id. The number of an owner question adds no id.
- The project of the sync test: `tools`.
- Code is not on Drive. Sync never writes `docs/conversion/` or `docs/specs/`.
- The priority of new spec work: P0 for a break of `main` or CI. P1 for dogfood work and for lint work. Otherwise intake decides.

## Key issues

- The question queue: the open issue with the label <fact>tracker.labels:question-queue</fact>.
- The polish issue: the open issue with the label <fact>tracker.labels:kind-process-polish</fact>.
- The sweep log: the one open issue with the label <fact>tracker.labels:sweep-log</fact>.
- The dogfood epic: the open issue with the labels <fact>tracker.labels:epic</fact> and `epic:dogfood`.
- The lint epic: the open issues with the labels <fact>tracker.labels:epic</fact> and `epic:lint`. The first of them is the master. The others hold the children beyond the limit of 100 sub-issues.
- The parity epic: the open issue with the labels <fact>tracker.labels:epic</fact> and `epic:parity`.
- The lint and types epic: the open issue with the labels <fact>tracker.labels:epic</fact> and `epic:strict-types`.
