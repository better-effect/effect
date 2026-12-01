# Feature: a placeholder-free template `` `_tag` `` is the `_tag` key for every rule that asks the kit (T-1384)

Specs: `packages/lint/test/rules/tag-key-template.spec.ts`. Unit tests are generated from this description.

Evidence (T-1377): `isTagKey` in `packages/lint/src/kit/failure-provenance.ts` knows the identifier `_tag` and the string literal `'_tag'`. The template `` `_tag` `` names the same property, but it is a `TemplateLiteral` node, so `no-underscore-tag` stays silent on `` { [`_tag`]: 'X' } `` and `` e[`_tag`] ``, and `migrate-tagged-error` leaves `` e[`_tag`] === 'Gone' `` on a failure that no longer has `_tag`.

Background: the file under lint is `src/sample.ts` and imports nothing from an Effect module (no-underscore-tag skips those files); hosts are ESLint 10 and oxlint.

```gherkin
@kit:failure-provenance @T-1384
Scenario: the kit predicate accepts a template whose only text is `_tag`
  Given a `TemplateLiteral` key with one quasi whose cooked text is `_tag` and no expressions
  When `isTagKey` is asked, with the key computed
  Then it answers true, as it does for the string literal `'_tag'` and for the plain identifier `_tag`
```

```gherkin
@kit:failure-provenance @T-1384
Scenario: the kit predicate refuses other keys (invalid input)
  Given a template with a placeholder (`` `_${t}` ``), a template with the text `kind`, a computed identifier `[_tag]` and a string literal `'name'`
  When `isTagKey` is asked
  Then it answers false for each
```

```gherkin
@kit:failure-provenance @T-1384
Scenario: the kit predicate survives malformed nodes (exceptional)
  Given no key at all, a template with no quasis, and a template whose quasi has no cooked text (an invalid escape)
  When `isTagKey` is asked
  Then it answers false and does not throw
```

```gherkin
@rule:no-underscore-tag @fix:suggest @T-1384
Scenario: a template read of unknown provenance is reported with the `useName` suggestion
  Given `` e[`_tag`] `` and `` maybe?.[`_tag`] `` read in a plain function
  When the rule runs
  Then each read is reported as `underscoreTag` on the template
  And the suggestion `useName` turns them into `e.name` and `maybe?.name`, with no autofix
```

```gherkin
@rule:no-underscore-tag @fix:auto @T-1384
Scenario: a template read in a `recover` handler is autofixed like the quoted spelling
  Given a `recover` handler that compares `` e[`_tag`] === 'A' `` and `` e ?.[`_tag`] !== 'B' ``
  When the rule runs with --fix
  Then they become `e.name === 'A'` and `e ?.name !== 'B'`, the text before `?.` kept
```

```gherkin
@rule:no-underscore-tag @fix:none @T-1384
Scenario: a template key of an object literal, a class member and a type literal is reported without a fix
  Given `` { [`_tag`]: 'NotFound' } ``, a class `Gone extends Error` with `` readonly [`_tag`] = 'Gone' `` and a type literal `` { readonly [`_tag`]: 'T' } ``
  When the rule runs
  Then each template key is reported as `underscoreTag`, and nothing is rewritten (a computed class member never gets the shape C fix, like `['_tag']`)
```

```gherkin
@rule:no-underscore-tag @T-1384
Scenario: templates that are not exactly `_tag` stay silent (invalid input)
  Given `` e[`_${t}`] ``, `` { [`_${t}`]: 'X' } ``, `` e[`kind`] ``, `` { [`name`]: 'X' } `` and `` o[`_tag`] === 'Some' `` (a default ignored tag)
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1384
Scenario: a template read of a proven failure becomes a `name` read
  Given `class Gone extends NamedError('Gone') {}` and `` (e: Gone) => e[`_tag`] === 'Gone' ``
  When the rule runs with --fix
  Then the read becomes `e.name === 'Gone'` and is reported as `autoErrorTagRead`
  And a template with a placeholder `` e[`_${t}`] === 'Gone' `` is left alone
```
