# Pipeline per issue

Each author step is followed by a review from another vendor (`ai-sdlc/responsibilities/plan/hand-off-a-plan.md`–a removed step). What each RED and GREEN step may write:

- **`RED`**
  - Concern: acceptance criteria and upstream behaviour → failing better-effect spec (DL-216)
  - Reads: the issue, upstream Effect tests for the unit (behaviour only, described in our own words: clean room), its ledger rows, the API spec
  - Writes: `packages/<pkg>/test/<module>.spec.ts`: one `it('[B-id] …')` per behaviour with a plain-words title. An `@upstream:<file>:<line>` or `@D-xx` reference goes into that title or the ledger row, never into a comment. No header comment and no feature file. Type declarations and stub `src` exports with final signatures that throw `notImplemented()`, only in `src` or `tools/scripts/*.ts` files the plan lists for RED (see "RED scope" below). The spec compiles and **fails**
  - Must not touch: implementation logic
- **`GREEN`**
  - Concern: make the spec pass
  - Reads: the spec (read-only), the plan's 5W1H
  - Writes: any non-frozen path in the approved plan's per-file list, each with its 5W1H block, including `tools/scripts/**`, root configs, `package.json` scripts, `packages/*/rslib.config.ts` and `project.json`. Beyond the list only the two DL-256 changes (an EA-04 move-only split, stale generator output). A file the change needs that the plan misses is `ai-sdlc/responsibilities/green/report-a-plan-gap.md`, except a conversion file (`ai-sdlc/responsibilities/any-stage/report-a-lint-plan-gap.md`) and a DL-288 one-line addition. Any other file needs a `QUESTION` first. Commits `feat(<pkg>): <module>` or `fix(...)`
  - Must not touch: every frozen path (`ai-sdlc/common-knowledge/scope/`)

Scaffold and tooling issues without upstream behaviour use the same RED → GREEN split. The cases come straight from the issue's acceptance criteria.

Each behaviour is described once, in its spec. There is no BDD text: no `*.feature.md` file and no spec header comment. Code, tests and tools carry only the comments `ai-sdlc/common-knowledge/code/` allows: a `// workaround: <link>`, a tool directive with a reason, and the one `/** */` block a public export may carry (DL-217).
