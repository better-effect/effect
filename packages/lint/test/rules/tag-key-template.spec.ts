/*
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
*/
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { isTagKey } from '../../src/kit/failure-provenance.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

/** 1-based column of the first `needle` in `row` at or after the 0-based offset `from`. */
const columnOf = (row: string, needle: string, from = 0): number => row.indexOf(needle, from) + 1;

/** A placeholder-free template node whose single quasi cooks to `cooked`. */
const template = (cooked: unknown): Record<string, unknown> => ({
  type: 'TemplateLiteral',
  quasis: [
    {
      type: 'TemplateElement',
      value: { raw: String(cooked), cooked },
      tail: true,
    },
  ],
  expressions: [],
});

describe('[kit][T-1384] isTagKey and the template spelling', () => {
  it('accepts a placeholder-free template whose text is `_tag`, like the string and identifier spellings', () => {
    expect(isTagKey(template('_tag'), true)).toBe(true);
    expect(isTagKey({ type: 'Literal', value: '_tag' }, true)).toBe(true);
    expect(isTagKey({ type: 'Identifier', name: '_tag' }, false)).toBe(true);
  });

  it('refuses a template with a placeholder, other text, a computed identifier and another string', () => {
    const withPlaceholder = {
      type: 'TemplateLiteral',
      quasis: [
        {
          type: 'TemplateElement',
          value: { raw: '_', cooked: '_' },
          tail: false,
        },
        { type: 'TemplateElement', value: { raw: '', cooked: '' }, tail: true },
      ],
      expressions: [{ type: 'Identifier', name: 't' }],
    };
    expect(isTagKey(withPlaceholder, true)).toBe(false);
    expect(isTagKey(template('kind'), true)).toBe(false);
    expect(isTagKey({ type: 'Identifier', name: '_tag' }, true)).toBe(false);
    expect(isTagKey({ type: 'Literal', value: 'name' }, true)).toBe(false);
  });

  it('answers false without throwing on a missing key, a template with no quasis or no cooked text', () => {
    expect(isTagKey(undefined, true)).toBe(false);
    expect(isTagKey({ type: 'TemplateLiteral', quasis: [], expressions: [] }, true)).toBe(false);
    expect(isTagKey(template(null), true)).toBe(false);
  });
});

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const READ_E = 'export const a = (e: { readonly _tag: string }) => e[`_tag`];';
const READ_MAYBE = 'export const b = (maybe?: { readonly _tag: string }) => maybe?.[`_tag`];';

const HANDLER =
  "export const safe = recover(load, { A: (e) => e[`_tag`] === 'A' || e ?.[`_tag`] !== 'B' });";
const FIRST_TAG = columnOf(HANDLER, '`_tag`');
const handlerRows = (handler: string): string =>
  lines(
    "import { recover } from '@better-effect/core';",
    "import type { Op } from '@better-effect/core';",
    "declare const load: Op<string, { readonly name: 'A' | 'B' }, unknown>;",
    handler,
  );

const KEY_OBJECT = "export const failure = { [`_tag`]: 'NotFound' } as const;";
const KEY_CLASS = "  readonly [`_tag`] = 'Gone';";
const KEY_TYPE = "export type T = { readonly [`_tag`]: 'T' };";

const noUnderscoreTagValid: ValidCase[] = [
  {
    name: '[no-underscore-tag][T-1384] templates that are not exactly `_tag` stay silent',
    code: lines(
      'declare const t: string;',
      'declare const e: Record<string, string>;',
      'export const a = e[`_${t}`];',
      "export const b = { [`_${t}`]: 'X' };",
      'export const c = e[`kind`];',
      "export const d = { [`name`]: 'X' };",
      "export const f = (o: { readonly _tag: string }) => o[`_tag`] === 'Some';",
    ),
  },
];

const noUnderscoreTagInvalid: InvalidCase[] = [
  {
    name: '[no-underscore-tag][T-1384] a template read of unknown provenance gets the useName suggestion only',
    code: lines(READ_E, READ_MAYBE),
    errors: [
      suggest(reportAt('underscoreTag', 1, columnOf(READ_E, '`_tag`')), [
        {
          messageId: 'useName',
          output: lines(READ_E.replace('e[`_tag`]', 'e.name'), READ_MAYBE),
        },
      ]),
      suggest(reportAt('underscoreTag', 2, columnOf(READ_MAYBE, '`_tag`')), [
        {
          messageId: 'useName',
          output: lines(READ_E, READ_MAYBE.replace('maybe?.[`_tag`]', 'maybe?.name')),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-underscore-tag][T-1384] a template read in a recover handler is autofixed and keeps the text before ?.',
    code: handlerRows(HANDLER),
    errors: [
      reportAt('underscoreTag', 4, FIRST_TAG),
      reportAt('underscoreTag', 4, columnOf(HANDLER, '`_tag`', FIRST_TAG)),
    ],
    output: handlerRows(
      "export const safe = recover(load, { A: (e) => e.name === 'A' || e ?.name !== 'B' });",
    ),
  },
  {
    name: '[no-underscore-tag][T-1384] a template key of an object literal, a class member and a type literal is reported without a fix',
    code: lines(KEY_OBJECT, 'export class Gone extends Error {', KEY_CLASS, '}', KEY_TYPE),
    errors: [
      reportAt('underscoreTag', 1, columnOf(KEY_OBJECT, '`_tag`')),
      reportAt('underscoreTag', 3, columnOf(KEY_CLASS, '`_tag`')),
      reportAt('underscoreTag', 5, columnOf(KEY_TYPE, '`_tag`')),
    ],
    output: null,
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid: noUnderscoreTagValid, invalid: noUnderscoreTagInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const migrateTaggedErrorValid: ValidCase[] = [
  {
    name: '[migrate-tagged-error][T-1384] a template read with a placeholder is left alone',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'declare const t: string;',
      "export const a = (e: Gone) => e[`_${t}`] === 'Gone';",
    ),
  },
];

const migrateTaggedErrorInvalid: InvalidCase[] = [
  {
    name: '[migrate-tagged-error][T-1384] a template read of a proven failure becomes a name read',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e[`_tag`] === 'Gone';",
    ),
    errors: [{ messageId: 'autoErrorTagRead' }],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e.name === 'Gone';",
    ),
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid: migrateTaggedErrorValid, invalid: migrateTaggedErrorInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
