# Feature: the bracketed spellings `['_tag']`, `` [`_tag`] ``, `['kind']`, `` [`kind`] `` and `` [`error`] `` are the plain keys for no-effect-data-shape and for the failure guards (T-1385)

Specs: `packages/lint/test/rules/tag-key-reuse-data-shape.spec.ts`. Unit tests are generated from this description.

Evidence (T-1384 follow-up): `no-effect-data-shape` keeps its own `_tag` key checks. They skip a computed key (`{ ['_tag']: 'Some' }`) and a template (`` { [`_tag`]: 'Some' } ``, `` x[`_tag`] === 'Left' ``), so an Effect data shape written with brackets is not reported. Kit `keyName` in `packages/lint/src/kit/failure-provenance.ts` reads `r['kind']` but not `` r[`kind`] `` or `` r[`error`] ``, so a failure guard written with a template does not prove the failure, and `no-underscore-tag` / `migrate-tagged-error` leave the read alone.

Background: the file under lint is `src/sample.ts`; hosts are ESLint 10 and oxlint.

```gherkin
@kit:failure-provenance @T-1385
Scenario: the kit key reader reads a member key in every plain spelling
  Given the member accesses `r.kind`, `r['kind']` and `` r[`kind`] ``
  When `keyName` is asked
  Then it answers `kind` for each
```

```gherkin
@kit:failure-provenance @T-1385
Scenario: the kit key reader refuses keys it cannot know (invalid input)
  Given the member accesses `r[kind]` (a computed identifier) and `` r[`${k}`] `` (a template with a placeholder)
  When `keyName` is asked
  Then it answers undefined for each
```

```gherkin
@kit:failure-provenance @T-1385
Scenario: the kit key reader survives malformed nodes (exceptional)
  Given a member with no property, a computed template with no quasis and a computed template whose quasi has no cooked text
  When `keyName` is asked
  Then it answers undefined and does not throw
```

```gherkin
@rule:no-effect-data-shape @fix:none @T-1385
Scenario: a bracketed string or template `_tag` key of an object literal is an Effect data shape
  Given `{ ['_tag']: 'Some', value }` and `` { [`_tag`]: 'None' } ``
  When the rule runs
  Then each tag value is reported as `effectDataShape`, like `{ _tag: 'Some' }`
```

```gherkin
@rule:no-effect-data-shape @fix:none @T-1385
Scenario: a template `_tag` read in a comparison or a switch is an Effect data shape
  Given `` x[`_tag`] === 'Left' ``, `'Right' !== x['_tag']` and `` switch (exit[`_tag`]) `` with `case 'Success':`
  When the rule runs
  Then `'Left'`, `'Right'` and `'Success'` are reported as `effectDataShape`
```

```gherkin
@rule:no-effect-data-shape @fix:none @T-1385
Scenario: a bracketed `_tag` key of a type literal keeps the shape alive
  Given `type Maybe = { readonly ['_tag']: 'Some' } | { readonly [`_tag`]: 'None' }`
  When the rule runs
  Then `'Some'` and `'None'` are reported as `effectDataShape`
```

```gherkin
@rule:no-effect-data-shape @T-1385
Scenario: keys the rule cannot know or that are not `_tag` stay silent (invalid input)
  Given `{ [tag]: 'Some' }`, `` { [`_${t}`]: 'None' } ``, `` x[`kind`] === 'Left' ``, `x[_tag] === 'Right'` and a project tag `` { [`_tag`]: 'NotFound' } ``
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:no-effect-data-shape @T-1385
Scenario: a bracketed `_tag` key with a value that is not a plain literal stays silent (exceptional)
  Given `` { [`_tag`]: tag } `` and `` x[`_tag`] === `${s}` ``
  When the rule runs
  Then it reports nothing and does not throw
```

```gherkin
@rule:no-underscore-tag @fix:auto @T-1385
Scenario: a template or quoted `kind` guard and a template `error` read prove the failure
  Given in a function over an `Outcome`: `` r[`kind`] === 'failure' && r.error._tag === 'Gone' ``, `r['kind'] === 'failure' ? r.error._tag !== 'Gone' : false` and `` r.kind === 'failure' && r[`error`]._tag === 'Gone' ``
  When the rule runs with --fix
  Then each `_tag` read is reported as `underscoreTag` and becomes `name`, the rest of the expression unchanged
```

```gherkin
@rule:no-underscore-tag @fix:auto @T-1385
Scenario: `case 'failure'` of `` switch (r[`kind`]) `` is a failure branch
  Given `` switch (r[`kind`]) { case 'failure': return r.error._tag === 'Gone'; default: return false; } ``
  When the rule runs with --fix
  Then the read becomes `r.error.name === 'Gone'`
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1385
Scenario: migrate-tagged-error follows a template `kind` guard too
  Given `` return r[`kind`] === 'failure' && r.error._tag === 'Gone'; ``
  When the rule runs with --fix
  Then it reports `autoErrorTagRead` and the read becomes `r.error.name === 'Gone'`
```

```gherkin
@rule:migrate-tagged-error @T-1385
Scenario: a guard the rule cannot read, or another kind, proves nothing (invalid input)
  Given `` r[`${k}`] === 'failure' && r.error._tag === 'Gone' ``, `` r[`kind`] === 'success' && r.error._tag === 'Gone' `` and an unguarded `` r[`error`]._tag === 'Gone' ``
  When the rule runs
  Then it reports nothing and every read stays as written
```
