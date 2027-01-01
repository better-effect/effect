# Repository labels

Each prefix names one axis. A name without a prefix is a flag. Paths ending in a slash select a folder. The star selects root files after exact paths have matched.

| Label               | Set by               | Color  | Description                                                                                 | Paths                                                         |
| ------------------- | -------------------- | ------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| type:fix            | triage               | 006b75 | Correct wrong behavior                                                                      | -                                                             |
| type:feat           | triage               | 006b75 | Add behavior                                                                                | -                                                             |
| type:test-gap       | triage               | 006b75 | Cover missing behavior                                                                      | -                                                             |
| type:test-upkeep    | triage               | 006b75 | Maintain existing cases and fixtures                                                        | -                                                             |
| type:docs           | triage               | 006b75 | Edit reader-facing text                                                                     | -                                                             |
| type:restructure    | triage               | 006b75 | Restructure without changing behavior                                                       | -                                                             |
| type:cleanup        | triage               | 006b75 | Remove unused code or duplicate config                                                      | -                                                             |
| type:apply-rule     | triage               | 006b75 | Apply an existing rule                                                                      | -                                                             |
| type:deps           | triage               | 006b75 | Change dependencies                                                                         | -                                                             |
| type:gate           | triage               | 006b75 | Change a gate, CI step or hook                                                              | -                                                             |
| scope:cache         | triage author        | bfd4f2 | packages/cache/                                                                             | packages/cache/                                               |
| scope:cli           | triage author        | bfd4f2 | packages/cli/                                                                               | packages/cli/                                                 |
| scope:core          | triage author        | bfd4f2 | packages/core/                                                                              | packages/core/                                                |
| scope:kernel        | triage author        | ededed | packages/kernel/                                                                            | packages/kernel/                                              |
| scope:kit           | triage author        | bfd4f2 | packages/kit/                                                                               | packages/kit/                                                 |
| scope:lint          | triage author        | bfd4f2 | packages/lint/                                                                              | packages/lint/                                                |
| scope:schedule      | triage author        | bfd4f2 | packages/schedule/                                                                          | packages/schedule/                                            |
| scope:schema        | triage author        | bfd4f2 | packages/schema/                                                                            | packages/schema/                                              |
| scope:sql-pg        | triage author        | bfd4f2 | packages/sql-pg/                                                                            | packages/sql-pg/                                              |
| scope:sync          | triage author        | bfd4f2 | packages/sync/                                                                              | packages/sync/                                                |
| scope:test          | triage author        | bfd4f2 | packages/test/                                                                              | packages/test/                                                |
| scope:wire          | triage author        | bfd4f2 | packages/wire/                                                                              | packages/wire/                                                |
| scope:adapter-node  | triage author        | bfd4f2 | packages/adapter-node/                                                                      | packages/adapter-node/                                        |
| scope:ai            | triage author        | bfd4f2 | packages/ai/                                                                                | packages/ai/                                                  |
| scope:bench         | triage author        | bfd4f2 | packages/bench/                                                                             | packages/bench/                                               |
| scope:config        | triage author        | bfd4f2 | packages/config/                                                                            | packages/config/                                              |
| scope:opentelemetry | triage author        | bfd4f2 | packages/opentelemetry/                                                                     | packages/opentelemetry/                                       |
| scope:pilot         | triage author        | bfd4f2 | packages/pilot/                                                                             | packages/pilot/                                               |
| scope:runtime       | triage author        | bfd4f2 | packages/runtime/                                                                           | packages/runtime/                                             |
| scope:sql           | triage author        | bfd4f2 | packages/sql/                                                                               | packages/sql/                                                 |
| scope:stream        | triage author        | bfd4f2 | packages/stream/                                                                            | packages/stream/                                              |
| scope:specs         | triage author        | bfd4f2 | docs/specs/                                                                                 | docs/specs/                                                   |
| scope:architecture  | triage author        | bfd4f2 | docs/architecture/, docs/deployment-targets.md                                              | docs/architecture/, docs/deployment-targets.md                |
| scope:agent-guide   | triage author        | bfd4f2 | docs/agent-guide/                                                                           | docs/agent-guide/                                             |
| scope:migration     | triage author        | bfd4f2 | docs/migration/                                                                             | docs/migration/                                               |
| scope:conversion    | triage author        | bfd4f2 | docs/conversion/                                                                            | docs/conversion/                                              |
| scope:recipes       | triage author        | bfd4f2 | docs/recipes/, packages/recipes/                                                            | docs/recipes/, packages/recipes/                              |
| scope:rules         | triage author        | bfd4f2 | docs/rules/                                                                                 | docs/rules/                                                   |
| scope:naming        | triage author        | bfd4f2 | docs/naming/                                                                                | docs/naming/                                                  |
| scope:release       | triage author        | bfd4f2 | docs/release/, .changeset/                                                                  | docs/release/, .changeset/                                    |
| scope:site          | triage author        | bfd4f2 | docs/site/, apps/website/                                                                   | docs/site/, apps/website/                                     |
| scope:factory       | triage author        | bfd4f2 | ze-factory/                                                                                 | ze-factory/                                                   |
| scope:checks        | triage author        | bfd4f2 | tools/, packages/tools/                                                                     | tools/, packages/tools/                                       |
| scope:process       | triage author        | bfd4f2 | ai-sdlc/, AGENTS.md, CLAUDE.md, ai-plans/, .claude/, .gemini/                               | ai-sdlc/, AGENTS.md, CLAUDE.md, ai-plans/, .claude/, .gemini/ |
| scope:root          | triage author        | bfd4f2 | .github/, .husky/, .vscode/ and root files                                                  | .github/, .husky/, .vscode/, *                                |
| stage:decide        | runner               | 5319e7 | A decision issue that waits for two picks                                                   | -                                                             |
| stage:approval      | runner               | 0e8a16 | An agreed model decision that waits for a person                                            | -                                                             |
| stage:plan          | runner               | 1d76db | Agent team: plan missing or sent back                                                       | -                                                             |
| stage:plan-review   | runner               | 1d76db | Agent team: plan waits for review                                                           | -                                                             |
| stage:red           | runner               | 1d76db | Agent team: failing tests missing                                                           | -                                                             |
| stage:red-review    | runner               | 1d76db | Agent team: RED commit waits for review                                                     | -                                                             |
| stage:green         | runner               | 1d76db | Agent team: tests frozen, implementation missing                                            | -                                                             |
| stage:code-review   | runner               | 1d76db | Agent team: PR waits for code review                                                        | -                                                             |
| stage:merge         | runner               | 1d76db | approved at the current head, waits for its merge                                           | -                                                             |
| priority:hotfix     | owner triage         | b60205 | Above P0: breaks main or blocks every worker. Owner decision DL-405.                        | -                                                             |
| priority:P0         | owner triage         | b60205 | Critical path or CI failure                                                                 | -                                                             |
| priority:P1         | owner triage         | d93f0b | High priority or broad dependency blocker                                                   | -                                                             |
| priority:P2         | owner triage author  | fbca04 | Default priority (DL-254)                                                                   | -                                                             |
| priority:P3         | owner triage author  | c5def5 | Parked unless blocking open work                                                            | -                                                             |
| from:person         | runner triage        | c2e0c6 | Requested by a person                                                                       | -                                                             |
| from:plan           | runner triage        | c2e0c6 | Found in planning                                                                           | -                                                             |
| from:plan-review    | runner triage        | c2e0c6 | Found during plan review                                                                    | -                                                             |
| from:red            | runner triage        | c2e0c6 | Found while writing tests                                                                   | -                                                             |
| from:red-review     | runner triage        | c2e0c6 | Found during test review                                                                    | -                                                             |
| from:green          | runner triage        | c2e0c6 | Found during implementation                                                                 | -                                                             |
| from:code-review    | runner triage        | c2e0c6 | Found during implementation review                                                          | -                                                             |
| from:audit          | runner triage        | c2e0c6 | Found by an audit                                                                           | -                                                             |
| size:XS             | runner               | d4c5f9 | Up to 50 planned lines                                                                      | -                                                             |
| size:S              | runner               | d4c5f9 | 51–200 planned lines                                                                        | -                                                             |
| size:M              | runner               | d4c5f9 | 201–500 planned lines                                                                       | -                                                             |
| size:L              | runner               | d4c5f9 | 501–1000 planned lines                                                                      | -                                                             |
| size:XL             | runner               | d4c5f9 | Over 1000 planned lines                                                                     | -                                                             |
| wait:owner          | runner author triage | d93f0b | the owner acts next: a fully ready PR to merge, or a ruling (Q110, DL-189)                  | -                                                             |
| wait:batch          | runner               | d93f0b | Member waiting for its batch                                                                | -                                                             |
| kind:decision       | triage runner        | ededed | Decision requested                                                                          | -                                                             |
| kind:tracking       | triage runner        | bfd4f2 | a view or log issue (#730, #731), never taken in                                            | -                                                             |
| kind:sweep-log      | triage runner        | bfdadc | The one open issue that holds the sweep notes                                               | -                                                             |
| kind:question-queue | triage runner        | c5def5 | The one open issue that holds the question queue                                            | -                                                             |
| kind:process-polish | triage runner        | bfd4f2 | The issue of the polish worker: one PR of process fixes from trace notes                    | -                                                             |
| kind:person-built   | owner                | d4c5f9 | A person builds this issue. No worker takes it.                                             | -                                                             |
| kind:batch          | runner               | bfdadc | Combined work with individual acceptance criteria                                           | -                                                             |
| epic                | owner                | 5319e7 | Group of one-concern issues                                                                 | -                                                             |
| epic-merge          | owner                | 5319e7 | Owner only: lifts the pr-size limit for one epic pull request                               | -                                                             |
| system-change       | owner                | 5319e7 | Breaks the gates that check it: RED commits locally, GREEN carries and pushes once. DL-419. | -                                                             |
| epic:dogfood        | owner                | 5319e7 | Dogfood epic                                                                                | -                                                             |
| epic:lint           | owner                | 5319e7 | Lint epic                                                                                   | -                                                             |
| epic:parity         | owner                | 5319e7 | Parity epic                                                                                 | -                                                             |
| epic:strict-types   | owner                | 5319e7 | Strict types epic                                                                           | -                                                             |
| repo:benchmarks     | owner                | 0e8a16 | Code PR goes to better-effect/benchmarks, issue and plan stay here (Q106 cross-repo rule)   | -                                                             |
| repo:website        | owner                | 1d76db | Code PR goes to better-effect/website, issue and plan stay here (Q106 cross-repo rule)      | -                                                             |
| decided-by:models   | runner               | 1d76db | Two models decided this                                                                     | -                                                             |
| picked-by:anthropic | runner               | c5def5 | A pick from this vendor                                                                     | -                                                             |
| picked-by:deepseek  | runner               | c5def5 | A pick from this vendor                                                                     | -                                                             |
| picked-by:openai    | runner               | c5def5 | A pick from this vendor                                                                     | -                                                             |
| picked-by:xai       | runner               | c5def5 | A pick from this vendor                                                                     | -                                                             |

## Maintenance

Run `pnpm contribute --labels` to report drift. Run `pnpm contribute --sync-labels` as a configured maintainer to create missing labels and update the listed definitions using the GitHub CLI. Both commands name unknown labels and leave them for migration. Any remaining difference gives a nonzero exit.

Migration replaces: scope:tools, scope:repo, scope:docs, scope:guide, scope:plan, priority:P2

The migration replaces a legacy scope only with an evidenced folder scope and replaces P2 only with P3 for an independent non-defect review follow-up. Other flags and labels stay in place.
