# Feature: migrate-run renames every spelling of a `_tag` key on a flipped failure to a `name` key (T-1377)

Specs: `packages/lint/test/rules/migrate-run-flip-tag-keys.spec.ts`. Unit tests are generated from this description.

Evidence (T-1251 differential harness, read only): `expect(e).toMatchObject({ ['_tag']: 'C' })` after `const e = await Effect.runPromise(Effect.flip(write))` came out as `expect(e).toMatchObject({ [name]: 'C' })`. The bracketed string was replaced by the bare word `name`, so the key now reads a variable `name`. The flipped value is a failure that carries `name` and no `_tag` (T-1173, T-1363), so the key must be the property name `name` in every spelling, and the value must stay what it was.

Background: the file under lint is the test file `src/sample.test.ts` with `Effect` imported from effect; each scenario starts with `const e = await Effect.runPromise(Effect.flip(write));`, which the rule turns into the tagless failure read `const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));` and reports `autoRun` once.

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a bracketed string key `['_tag']` becomes the bracketed string `['name']`
  Given the flipped failure `e` and `expect(e).toMatchObject({ ['_tag']: 'C' })`, and `expect(e).toEqual({ ["_tag"]: 'D' })` in double quotes
  When the rule runs with --fix
  Then the keys become `['name']` and `["name"]`, in the quotes they were written in, and the values stay
```

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a bracketed template key with no placeholder becomes `` [`name`] ``
  Given the flipped failure `e` and ``expect(e).toMatchObject({ [`_tag`]: 'C' })``
  When the rule runs with --fix
  Then the key becomes `` [`name`] `` and the value stays
```

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a template read `` e[`_tag`] `` of the flipped failure becomes `e.name`
  Given the flipped failure `e` and ``log(e[`_tag`])``
  When the rule runs with --fix
  Then the read becomes `e.name`, like the quoted string spelling `e['_tag']` already does
```

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a shorthand `{ _tag }` keeps its value under the key `name`
  Given the flipped failure `e`, a variable `_tag` and `expect(e).toMatchObject({ _tag })`
  When the rule runs with --fix
  Then the property becomes `name: _tag`, so the value is still read from the variable `_tag`
```

```gherkin
@rule:migrate-run @fix:auto @T-1377 @T-1363
Scenario: the plain and quoted keys keep the T-1363 output
  Given the flipped failure `e` and `expect(e).toMatchObject({ _tag: 'A' })` and `expect(e).toEqual({ "_tag": 'B' })`
  When the rule runs with --fix
  Then both keys become the plain `name`
```

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a key computed from a variable stays (invalid input for the rename)
  Given the flipped failure `e` and `expect(e).toMatchObject({ [someVar]: 'C' })`, and a template with a placeholder ``expect(e).toMatchObject({ [`_${t}`]: 'D' })``
  When the rule runs with --fix
  Then only the flip is rewritten and both keys stay as written, because the rule cannot know they name `_tag`
```

```gherkin
@rule:migrate-run @fix:auto @T-1377
Scenario: a template key with another text and a `_tag` key of another value stay (exceptional)
  Given the flipped failure `e`, ``expect(e).toMatchObject({ [`kind`]: 'K' })`` and `expect(other).toMatchObject({ ['_tag']: 'D' })`
  When the rule runs with --fix
  Then both expectations stay as written
```

```gherkin
@rule:no-underscore-tag @T-1377 @T-1363
Scenario: no-underscore-tag has nothing left to report on the migrated keys
  Given a test file that touches no Effect module, holding the migrated expectations `{ ['name']: 'C' }`, `` { [`name`]: 'C' } ``, `{ name: _tag }` and `{ name: 'A' }`
  When `no-underscore-tag` runs
  Then it reports nothing
  And a `_tag` key of another value, `expect(other).toMatchObject({ _tag: 'D' })`, is still reported as `underscoreTag`
```
