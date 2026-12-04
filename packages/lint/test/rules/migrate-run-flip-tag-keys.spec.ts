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
