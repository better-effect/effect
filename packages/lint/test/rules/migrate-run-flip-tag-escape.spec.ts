import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HEADER = "import { Effect } from 'effect';";
const FLIP = 'const e = await Effect.runPromise(Effect.flip(write));';
const TAGLESS =
  "const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));";
const FILENAME = 'src/sample.test.ts';

/** One `toBe` argument; the flip must carry `literal` and the read must become `e.name`, the argument kept. */
const tagCase = (name: string, argument: string, literal: string): InvalidCase => ({
  name: `[migrate-run][T-1397] ${name}`,
  code: lines(HEADER, FLIP, `expect(e._tag).toBe(${argument});`),
  filename: FILENAME,
  errors: [reportAt('autoRun', 2, 11)],
  output: lines(
    HEADER,
    `const e = expectFailure(await run(write, {}), ${literal});`,
    `expect(e.name).toBe(${argument});`,
  ),
});

const invalid: InvalidCase[] = [
  tagCase('a plain tag is written as before', "'Boom'", "'Boom'"),
  tagCase('a single quote in a double-quoted string is escaped', '"It\'s"', "'It\\'s'"),
  tagCase('a single quote in a template is escaped', "`It's`", "'It\\'s'"),
  tagCase('a double quote stays as it is', `'say "hi"'`, `'say "hi"'`),
  tagCase('a backslash is doubled', "'a\\\\b'", "'a\\\\b'"),
  tagCase('a template broken over two lines is written with \\n', '`Bo\nom`', "'Bo\\nom'"),
  tagCase('an escaped line break in a string is written with \\n', "'Bo\\nom'", "'Bo\\nom'"),
  tagCase(
    'a raw unicode line separator in a template is written as an escape',
    '`a\u2028b`',
    "'a\\u2028b'",
  ),
  tagCase(
    'an escaped unicode line separator in a string is written as an escape',
    "'a\\u2028b'",
    "'a\\u2028b'",
  ),
  tagCase('a unicode paragraph separator is written as an escape', "'a\\u2029b'", "'a\\u2029b'"),
  tagCase('a tab and a NUL are written as escapes', "'a\\tb\\u0000c'", "'a\\tb\\u0000c'"),
  tagCase(
    'every special character together keeps the whole text',
    '"it\'s \\"q\\" \\\\ \\n \\u2028"',
    "'it\\'s \"q\" \\\\ \\n \\u2028'",
  ),
  {
    name: '[migrate-run][T-1397] a template with a placeholder still names no tag (invalid input)',
    code: lines(HEADER, FLIP, 'expect(e._tag).toBe(`Bo${o}m`);'),
    filename: FILENAME,
    errors: [reportAt('autoRun', 2, 11)],
    output: lines(HEADER, TAGLESS, 'expect(e.name).toBe(`Bo${o}m`);'),
  },
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
