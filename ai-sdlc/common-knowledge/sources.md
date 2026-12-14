# Sources of truth

- The work queue is the issues of the tracker. Nothing else is a queue.
- Google Drive is the master of decisions and prose. Agents never edit Drive.
- `docs/architecture/**` is a copy of Drive. Never edit it in a PR.
- The specs are in `docs/specs/`: `api-spec-all.md`, `behaviour-spec-all.md`, the ledger and `api-sources/`. This folder is the master of the specs. A plan that cites a path under `docs/architecture/specs/` names the old place: read the same file under `docs/specs/`.
- Platform standards are in `docs/architecture/arc42/G8-platform-conventions.md`; the index and shared rules are in `docs/architecture/arc42/G0.md`.
- The decision records are in `docs/architecture/arc42/D1.md`. `ai-sdlc/` holds no decision records.
- The copy of `D1.md` can lag Drive. A decision id newer than its last row is not in the repo yet. Take its wording from the `ANSWER` comment, the issue or the PR that cites it, and do not search further. When none of them holds the wording, ask a question.
- A spec that looks wrong, or a missing decision, is a question. Do not work around it. Do not decide it yourself.
