# Feature: an automatic migrate-run provide rewrite is keyed to a row that describes the rewrite (T-1415)

Router upgrade run 9 listed the two automatic `provide(op, factoryMap)` -> `wire(map).deps` rewrites as `IL fallback low`, because the message ids `migrate-run/autoRunProvide` and `migrate-run/autoRunFactoryDeps` were keyed to `Effect.provide`, the manual migrate-imports row.

Background
  Given the MAPPING table, MESSAGE_KEYS and the set MESSAGE_KEY_WINS of `@better-effect/lint`

Scenario: the two provide messages resolve to an automatic migrate-run row
  When `migrate-run/autoRunProvide` and `migrate-run/autoRunFactoryDeps` are looked up in MESSAGE_KEYS
  Then both name a MAPPING row owned by `migrate-run` with fix `auto`
  And that row has group MG-01, outcome `exact` and confidence `high` (the migrate-run rule default)
  And the row is not the `Effect.provide` row

Scenario: no automatic message is keyed to a manual row
  Given every MESSAGE_KEYS entry whose message id starts with `auto`
  Then the row it names has a fix other than `manual`

Scenario: the manual provide row stays as the guide describes it
  When the `Effect.provide` row is read
  Then it is still the manual migrate-imports row with group IL, outcome `fallback`, confidence `low`

Scenario: the message key wins where a report sits on `Effect.provide` text
  Given a data-first `Effect.provide(op, deps)` that the rule rewrites reports on text that names `Effect.provide`
  When the site key is chosen
  Then the key of the message is taken, not the key of the source text
  And the source text still decides for every message id outside MESSAGE_KEY_WINS

Scenario: MESSAGE_KEY_WINS holds only live message ids (exceptional)
  Given an id of MESSAGE_KEY_WINS
  Then it is a key of MESSAGE_KEYS and names a message of the catalogue
  And an id that names no message is not in the set

Unit tests are generated from this BDD description.
