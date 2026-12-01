# Feature: the upgrade report describes an automatic provide rewrite as applied, not as a fallback (T-1415, router upgrade run 9: `fallback 2`, `low 2`, group IL for two rewritten sites)

Background
  Given a project with a service module, an adapter layer, a command `job.pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)))` and a test `writeOnly.pipe(Effect.provide(awsSecretsLayer))` (the router shape of T-1361)
  And the real codemod and the real report stage

Scenario: the provide sites are applied rows of the migrate-run rule
  When the codemod runs
  Then `applied` holds a `migrate-run/autoRunFactoryDeps` site for `src/command.ts` and one for `src/secrets.test.ts`
  And the key of each is the key MESSAGE_KEYS gives that message id, not `Effect.provide`

Scenario: the report rows carry the rewrite outcome
  When the upgrade writes report.json
  Then the two provide rows have group MG-01, outcome `exact` and confidence `high`
  And no row has group IL, and the summary counts `fallback` 0 and confidence `low` 0

Scenario: no Fallbacks section is written while nothing is left over
  Given the codemod residual is empty
  When the upgrade writes report.md
  Then report.md has no `## Fallbacks` section and its summary says `fallback 0`

Scenario: a data-first provide reported on `Effect.provide` text is keyed by its message (exceptional)
  Given `export const both = Effect.provide(job, awsSecretsLayer)` outside any runner
  When the codemod runs
  Then its `autoRunProvide` site is applied with the key of the message, not `Effect.provide`

Scenario: a provide the codemod cannot rewrite keeps the manual row (invalid)
  Given `Effect.provide(awsSecretsLayer)` and `Effect.provide(...layers)` that no rule rewrites
  When the upgrade writes report.json
  Then both rows keep the `Effect.provide` row (group IL, outcome `fallback`, confidence `low`) and the summary counts exactly those 2 fallbacks

Scenario: a second run changes nothing and lists nothing again (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then `applied` is empty and no file changes

Unit tests are generated from this BDD description.
