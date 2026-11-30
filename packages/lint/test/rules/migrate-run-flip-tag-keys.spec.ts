/*
Feature: migrate-run renames every spelling of a `_tag` key on a flipped failure to a `name` key (T-1377)
  As the migrate-run rule
  I want each `_tag` key of an expectation on a flipped failure to become the property name `name`
  So that the migrated test asserts the failure's `name` and never reads a variable called `name` or `_tag` by mistake

  Background: the file under lint is the test file `src/sample.test.ts` with `Effect` imported from effect; each scenario starts with `const e = await Effect.runPromise(Effect.flip(write));`, which the rule turns into the tagless failure read `const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));` and reports `autoRun` once.

  Scenario: a bracketed string key `['_tag']` becomes the bracketed string `['name']`
    Given the flipped failure `e` and `expect(e).toMatchObject({ ['_tag']: 'C' })`, and `expect(e).toEqual({ ["_tag"]: 'D' })` in double quotes
    When the rule runs with --fix
    Then the keys become `['name']` and `["name"]`, in the quotes they were written in, and the values stay

  Scenario: a bracketed template key with no placeholder becomes `` [`name`] ``
    Given the flipped failure `e` and ``expect(e).toMatchObject({ [`_tag`]: 'C' })``
    When the rule runs with --fix
    Then the key becomes `` [`name`] `` and the value stays

  Scenario: a template read `` e[`_tag`] `` of the flipped failure becomes `e.name`
    Given the flipped failure `e` and ``log(e[`_tag`])``
    When the rule runs with --fix
    Then the read becomes `e.name`, like the quoted string spelling `e['_tag']` already does

  Scenario: a shorthand `{ _tag }` keeps its value under the key `name`
    Given the flipped failure `e`, a variable `_tag` and `expect(e).toMatchObject({ _tag })`
    When the rule runs with --fix
    Then the property becomes `name: _tag`, so the value is still read from the variable `_tag`

  Scenario: the plain and quoted keys keep the T-1363 output
    Given the flipped failure `e` and `expect(e).toMatchObject({ _tag: 'A' })` and `expect(e).toEqual({ "_tag": 'B' })`
    When the rule runs with --fix
    Then both keys become the plain `name`

  Scenario: a key computed from a variable stays (invalid input for the rename)
    Given the flipped failure `e` and `expect(e).toMatchObject({ [someVar]: 'C' })`, and a template with a placeholder ``expect(e).toMatchObject({ [`_${t}`]: 'D' })``
    When the rule runs with --fix
    Then only the flip is rewritten and both keys stay as written, because the rule cannot know they name `_tag`

  Scenario: a template key with another text and a `_tag` key of another value stay (exceptional)
    Given the flipped failure `e`, ``expect(e).toMatchObject({ [`kind`]: 'K' })`` and `expect(other).toMatchObject({ ['_tag']: 'D' })`
    When the rule runs with --fix
    Then both expectations stay as written

  Scenario: no-underscore-tag has nothing left to report on the migrated keys
    Given a test file that touches no Effect module, holding the migrated expectations `{ ['name']: 'C' }`, `` { [`name`]: 'C' } ``, `{ name: _tag }` and `{ name: 'A' }`
    When `no-underscore-tag` runs
    Then it reports nothing
    And a `_tag` key of another value, `expect(other).toMatchObject({ _tag: 'D' })`, is still reported as `underscoreTag`

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HEADER = "import { Effect } from 'effect';";
const FLIP = 'const e = await Effect.runPromise(Effect.flip(write));';
const FLIPPED =
  "const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));";
const FILENAME = 'src/sample.test.ts';
const FLIP_REPORT = [reportAt('autoRun', 2, 11)];

/** One flip followed by `before`, expected to become the failure read followed by `after`. */
const flipCase = (
  name: string,
  before: readonly string[],
  after: readonly string[],
): InvalidCase => ({
  name: `[migrate-run][T-1377] ${name}`,
  code: lines(HEADER, FLIP, ...before),
  filename: FILENAME,
  errors: FLIP_REPORT,
  output: lines(HEADER, FLIPPED, ...after),
});

const unchanged = (name: string, rows: readonly string[]): InvalidCase =>
  flipCase(name, rows, rows);

const migrateRunInvalid: InvalidCase[] = [
  flipCase(
    'a bracketed string key becomes the bracketed string name in the same quotes',
    ["expect(e).toMatchObject({ ['_tag']: 'C' });", `expect(e).toEqual({ ["_tag"]: 'D' });`],
    ["expect(e).toMatchObject({ ['name']: 'C' });", `expect(e).toEqual({ ["name"]: 'D' });`],
  ),
  flipCase(
    'a bracketed template key with no placeholder becomes the template name',
    ["expect(e).toMatchObject({ [`_tag`]: 'C' });"],
    ["expect(e).toMatchObject({ [`name`]: 'C' });"],
  ),
  flipCase(
    'a template read of the flipped failure becomes a name read',
    ['log(e[`_tag`]);'],
    ['log(e.name);'],
  ),
  flipCase(
    'a shorthand tag key keeps its value under the key name',
    ["const _tag = 'A';", 'expect(e).toMatchObject({ _tag });'],
    ["const _tag = 'A';", 'expect(e).toMatchObject({ name: _tag });'],
  ),
  flipCase(
    'the plain and quoted keys keep the T-1363 output',
    ["expect(e).toMatchObject({ _tag: 'A' });", `expect(e).toEqual({ "_tag": 'B' });`],
    ["expect(e).toMatchObject({ name: 'A' });", "expect(e).toEqual({ name: 'B' });"],
  ),
  unchanged('a key computed from a variable or a template with a placeholder stays', [
    "expect(e).toMatchObject({ [someVar]: 'C' });",
    "expect(e).toMatchObject({ [`_${t}`]: 'D' });",
  ]),
  unchanged('a template key with another text and a tag key of another value stay', [
    "expect(e).toMatchObject({ [`kind`]: 'K' });",
    "expect(other).toMatchObject({ ['_tag']: 'D' });",
  ]),
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: [], invalid: migrateRunInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const noUnderscoreTagValid: ValidCase[] = [
  {
    name: '[no-underscore-tag][T-1377] the migrated keys have nothing left to report',
    code: lines(
      "expect(e).toMatchObject({ ['name']: 'C' });",
      "expect(e).toMatchObject({ [`name`]: 'C' });",
      'expect(e).toMatchObject({ name: _tag });',
      "expect(e).toMatchObject({ name: 'A' });",
    ),
    filename: FILENAME,
  },
];

const noUnderscoreTagInvalid: InvalidCase[] = [
  {
    name: '[no-underscore-tag][T-1377] a tag key of another value is still reported',
    code: "expect(other).toMatchObject({ _tag: 'D' });",
    filename: FILENAME,
    errors: [reportAt('underscoreTag', 1, 31)],
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid: noUnderscoreTagValid, invalid: noUnderscoreTagInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
