# Feature: the upgrade report lists every site any pass fixed or left (T-1412, router upgrade run 8: 3 rewritten `Effect.runSync` sites missing, sites 135 -> 132)

Background
  Given a project with `src/key.ts` exporting `requireKey = Effect.fn('requireKey')(function* (value) { ... yield* new Refused(...) ... })`
  And `src/key.test.ts` importing it and calling `Effect.runSync(requireKey(...))` in three synchronous positions (the cross-file hint makes these fixable only in pass 2, after pass 1 wrote `op(...)` in `src/key.ts`)
  And `src/legacy.ts`, a sync function that calls `Effect.runSync(requireKey(value))` and can never become async

Scenario: a site that first becomes fixable in pass 2 is applied exactly once
  When the real codemod runs
  Then `applied` holds the three `migrate-run` sites of `src/key.test.ts` with the key `Effect.runSync` and the message id `autoRun`
  And none of them is also in `residual`
  And `residual` of `src/key.test.ts` is empty

Scenario: the report totals equal the real number of sites
  When the upgrade runs with the real codemod and writes report.json
  Then `summary.sites` is 6: the two sites of `src/key.ts`, the three of `src/key.test.ts` and the one of `src/legacy.ts`
  And the three runSync sites of `src/key.test.ts` carry a rewrite outcome (not `fallback`) and the one of `src/legacy.ts` is the only `fallback`

Scenario: a site fixed in pass 1 and a site left as residual still count once each
  When the real codemod runs
  Then `applied` holds the two `src/key.ts` sites (`autoTaggedError`, `autoGen`) once each
  And `residual` holds only the `src/legacy.ts` `fallbackRunSync` site once
  And no site of `applied` is in `residual`

Scenario: a single-pass project is unchanged
  Given only `src/key.ts` (everything fixable in pass 1)
  When the real codemod runs
  Then `applied` holds exactly the two pass-1 sites, `residual` is empty and nothing is listed twice

Scenario: a second run reports the same totals and changes nothing (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then no file changes, `applied` is empty and `residual` is the same one `fallbackRunSync` site of `src/legacy.ts`

Scenario: two identical sites in one file are both counted (exceptional)
  Given a file with two textually identical fixable calls
  When the real codemod runs
  Then `applied` holds both (the identity check only drops a site that an earlier pass already listed, never a twin from the same pass)
