/*
# Feature: the bracketed spellings `['_tag']`, `` [`_tag`] ``, `['kind']`, `` [`kind`] `` and `` [`error`] `` are the plain keys for no-effect-data-shape and for the failure guards (T-1385)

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

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { keyName } from '../../src/kit/failure-provenance.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
import { noEffectDataShapeRule } from '../../src/rules/no-effect-data-shape.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

/** 1-based column of the first `needle` in `row` at or after the 0-based offset `from`. */
const columnOf = (row: string, needle: string, from = 0): number => row.indexOf(needle, from) + 1;

/** A placeholder-free template node whose single quasi cooks to `cooked`. */
const template = (cooked: unknown): Record<string, unknown> => ({
  type: 'TemplateLiteral',
  quasis: [{ type: 'TemplateElement', value: { raw: String(cooked), cooked }, tail: true }],
  expressions: [],
});

/** A member access `r.<property>` (`computed` false) or `r[<property>]`. */
const member = (property: unknown, computed: boolean): Record<string, unknown> => ({
  type: 'MemberExpression',
  object: { type: 'Identifier', name: 'r' },
  property,
  computed,
});

describe('[kit][T-1385] keyName and the bracketed spellings', () => {
  it("reads `kind` from r.kind, r['kind'] and r[`kind`]", () => {
    expect(keyName(member({ type: 'Identifier', name: 'kind' }, false))).toBe('kind');
    expect(keyName(member({ type: 'Literal', value: 'kind' }, true))).toBe('kind');
    expect(keyName(member(template('kind'), true))).toBe('kind');
  });

  it('refuses a computed identifier and a template with a placeholder', () => {
    const withPlaceholder = {
      type: 'TemplateLiteral',
      quasis: [
        { type: 'TemplateElement', value: { raw: '', cooked: '' }, tail: false },
        { type: 'TemplateElement', value: { raw: '', cooked: '' }, tail: true },
      ],
      expressions: [{ type: 'Identifier', name: 'k' }],
    };
    expect(keyName(member({ type: 'Identifier', name: 'kind' }, true))).toBeUndefined();
    expect(keyName(member(withPlaceholder, true))).toBeUndefined();
  });

  it('answers undefined without throwing on a missing property, no quasis or no cooked text', () => {
    expect(keyName({ type: 'MemberExpression', computed: true })).toBeUndefined();
    expect(
      keyName(member({ type: 'TemplateLiteral', quasis: [], expressions: [] }, true)),
    ).toBeUndefined();
    expect(keyName(member(template(null), true))).toBeUndefined();
  });
});

const OBJECT_STRING = "const a = { ['_tag']: 'Some', value };";
const OBJECT_TEMPLATE = "const b = { [`_tag`]: 'None' };";
const READ_TEMPLATE = "const c = x[`_tag`] === 'Left';";
const READ_STRING = "const d = 'Right' !== x['_tag'];";
const SWITCH_CASE = "    case 'Success':";
const TYPE_KEYS = "type Maybe = { readonly ['_tag']: 'Some' } | { readonly [`_tag`]: 'None' };";

const dataShapeValid: ValidCase[] = [
  {
    name: '[no-effect-data-shape][T-1385] keys the rule cannot know or that are not `_tag` stay silent',
    code: lines(
      "const a = { [tag]: 'Some' };",
      "const b = { [`_${t}`]: 'None' };",
      "const c = x[`kind`] === 'Left';",
      "const d = x[_tag] === 'Right';",
      "const e = { [`_tag`]: 'NotFound' };",
    ),
  },
  {
    name: '[no-effect-data-shape][T-1385] a bracketed `_tag` key with a value that is not a plain literal stays silent',
    code: lines('const a = { [`_tag`]: tag };', 'const b = x[`_tag`] === `${s}`;'),
  },
];

const dataShapeInvalid: InvalidCase[] = [
  {
    name: '[no-effect-data-shape][T-1385] a bracketed string or template `_tag` key of an object literal is an Effect data shape',
    code: lines(OBJECT_STRING, OBJECT_TEMPLATE),
    errors: [
      reportAt('effectDataShape', 1, columnOf(OBJECT_STRING, "'Some'")),
      reportAt('effectDataShape', 2, columnOf(OBJECT_TEMPLATE, "'None'")),
    ],
    output: null,
  },
  {
    name: '[no-effect-data-shape][T-1385] a template `_tag` read in a comparison or a switch is an Effect data shape',
    code: lines(
      READ_TEMPLATE,
      READ_STRING,
      'function f(exit: unknown) {',
      '  switch (exit[`_tag`]) {',
      SWITCH_CASE,
      '      return 1;',
      '    default:',
      '      return 0;',
      '  }',
      '}',
    ),
    errors: [
      reportAt('effectDataShape', 1, columnOf(READ_TEMPLATE, "'Left'")),
      reportAt('effectDataShape', 2, columnOf(READ_STRING, "'Right'")),
      reportAt('effectDataShape', 5, columnOf(SWITCH_CASE, "'Success'")),
    ],
    output: null,
  },
  {
    name: '[no-effect-data-shape][T-1385] a bracketed `_tag` key of a type literal keeps the shape alive',
    code: TYPE_KEYS,
    errors: [
      reportAt('effectDataShape', 1, columnOf(TYPE_KEYS, "'Some'")),
      reportAt('effectDataShape', 1, columnOf(TYPE_KEYS, "'None'")),
    ],
    output: null,
  },
];

runRuleCases(
  'no-effect-data-shape',
  noEffectDataShapeRule,
  { valid: dataShapeValid, invalid: dataShapeInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const OUTCOME = "import type { Outcome } from '@better-effect/core';";
const FN = 'Outcome<string, { readonly name: string }>';
const GUARD_TEMPLATE = "  const a = r[`kind`] === 'failure' && r.error._tag === 'Gone';";
const GUARD_STRING = "  const b = r['kind'] === 'failure' ? r.error._tag !== 'Gone' : false;";
const READ_ERROR = "  const c = r.kind === 'failure' && r[`error`]._tag === 'Gone';";
const CASE_READ = "      return r.error._tag === 'Gone';";

const guardRows = (a: string, b: string, c: string): string =>
  lines(
    OUTCOME,
    `export function gone(r: ${FN}): boolean[] {`,
    a,
    b,
    c,
    '  return [a, b, c];',
    '}',
  );

const switchRows = (read: string): string =>
  lines(
    OUTCOME,
    `export function pick(r: ${FN}): boolean {`,
    '  switch (r[`kind`]) {',
    "    case 'failure':",
    read,
    '    default:',
    '      return false;',
    '  }',
    '}',
  );

const toName = (row: string): string => row.replace('_tag', 'name');

const underscoreTagInvalid: InvalidCase[] = [
  {
    name: '[no-underscore-tag][T-1385] a template or quoted `kind` guard and a template `error` read prove the failure',
    code: guardRows(GUARD_TEMPLATE, GUARD_STRING, READ_ERROR),
    errors: [
      reportAt('underscoreTag', 3, columnOf(GUARD_TEMPLATE, '_tag')),
      reportAt('underscoreTag', 4, columnOf(GUARD_STRING, '_tag')),
      reportAt('underscoreTag', 5, columnOf(READ_ERROR, '_tag')),
    ],
    output: guardRows(toName(GUARD_TEMPLATE), toName(GUARD_STRING), toName(READ_ERROR)),
  },
  {
    name: "[no-underscore-tag][T-1385] `case 'failure'` of a template `kind` switch is a failure branch",
    code: switchRows(CASE_READ),
    errors: [reportAt('underscoreTag', 5, columnOf(CASE_READ, '_tag'))],
    output: switchRows(toName(CASE_READ)),
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid: [], invalid: underscoreTagInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const codeRows = (body: string): string =>
  lines('export function code(r: Outcome<string, Fail>): boolean {', body, '}');

const migrateTaggedErrorValid: ValidCase[] = [
  {
    name: '[migrate-tagged-error][T-1385] a guard the rule cannot read, or another kind, proves nothing',
    code: lines(
      'declare const k: string;',
      'export function code(r: Outcome<string, Fail>): boolean[] {',
      '  return [',
      "    r[`${k}`] === 'failure' && r.error._tag === 'Gone',",
      "    r[`kind`] === 'success' && r.error._tag === 'Gone',",
      "    r[`error`]._tag === 'Gone',",
      '  ];',
      '}',
    ),
  },
];

const migrateTaggedErrorInvalid: InvalidCase[] = [
  {
    name: '[migrate-tagged-error][T-1385] a template `kind` guard proves the failure too',
    code: codeRows("  return r[`kind`] === 'failure' && r.error._tag === 'Gone';"),
    errors: [{ messageId: 'autoErrorTagRead' }],
    output: codeRows("  return r[`kind`] === 'failure' && r.error.name === 'Gone';"),
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid: migrateTaggedErrorValid, invalid: migrateTaggedErrorInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
