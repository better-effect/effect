import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HEADER = "import { Effect } from 'effect';";
const FLIP = 'const e = await Effect.runPromise(Effect.flip(write));';
const TAGGED = "const e = expectFailure(await run(write, {}), 'Boom');";
const taggedWith = (literal: string): string =>
  `const e = expectFailure(await run(write, {}), ${literal});`;
const TAGLESS =
  "const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));";
const FILENAME = 'src/sample.test.ts';

/** One flip followed by `before`, expected to become `flipped` followed by `after`. */
const flipCase = (
  name: string,
  flipped: string,
  before: readonly string[],
  after: readonly string[],
): InvalidCase => ({
  name: `[migrate-run][T-1368] ${name}`,
  code: lines(HEADER, FLIP, ...before),
  filename: FILENAME,
  errors: [reportAt('autoRun', 2, 11)],
  output: lines(HEADER, flipped, ...after),
});

/** A single `toBe` argument whose text is written as the escaped literal `literal`; the read becomes `e.name`. */
const escapedCase = (name: string, argument: string, literal: string): InvalidCase =>
  flipCase(
    name,
    taggedWith(literal),
    [`expect(e._tag).toBe(${argument});`],
    [`expect(e.name).toBe(${argument});`],
  );

const invalid: InvalidCase[] = [
  flipCase(
    'a plain template tag in toBe gives the failure tag',
    TAGGED,
    ['expect(e._tag).toBe(`Boom`);'],
    ['expect(e.name).toBe(`Boom`);'],
  ),
  flipCase(
    'a plain template tag in toEqual or toStrictEqual gives the failure tag',
    TAGGED,
    ['expect(e._tag).toEqual(`Boom`);', 'expect(e._tag).toStrictEqual(`Boom`);'],
    ['expect(e.name).toEqual(`Boom`);', 'expect(e.name).toStrictEqual(`Boom`);'],
  ),
  flipCase(
    'a quoted tag keeps working in double quotes too',
    TAGGED,
    ['expect(e._tag).toBe("Boom");'],
    ['expect(e.name).toBe("Boom");'],
  ),
  flipCase(
    'in a flipped test with template tags everywhere only the toBe argument names the tag',
    TAGGED,
    [
      'expect(e).toMatchObject({ _tag: `Boom` });',
      'if (e._tag === `Boom`) done();',
      'expect(e._tag).toBe(`Boom`);',
    ],
    [
      'expect(e).toMatchObject({ name: `Boom` });',
      'if (e.name === `Boom`) done();',
      'expect(e.name).toBe(`Boom`);',
    ],
  ),
  flipCase(
    'an object key value or a comparison alone is not a tag source',
    TAGLESS,
    ['expect(e).toMatchObject({ _tag: `Boom` });', 'if (e._tag === `Boom`) done();'],
    ['expect(e).toMatchObject({ name: `Boom` });', 'if (e.name === `Boom`) done();'],
  ),
  flipCase(
    'a template with a placeholder or a tagged template names no tag',
    TAGLESS,
    ['expect(e._tag).toBe(`Bo${o}m`);', 'expect(e._tag).toBe(String.raw`Boom`);'],
    ['expect(e.name).toBe(`Bo${o}m`);', 'expect(e.name).toBe(String.raw`Boom`);'],
  ),
  escapedCase('a single quote in a template is escaped', "`It's`", "'It\\'s'"),
  escapedCase('an escaped single quote in a string is escaped', "'It\\'s'", "'It\\'s'"),
  escapedCase('a backslash in a template is escaped', '`a\\\\b`', "'a\\\\b'"),
  escapedCase('a template broken over two lines is written with \\n', '`Bo\nom`', "'Bo\\nom'"),
  flipCase(
    'the search goes on past a tag text that is not known',
    TAGGED,
    ['expect(e._tag).toBe(`Bo${o}m`);', "expect(e._tag).toBe('Boom');"],
    ['expect(e.name).toBe(`Bo${o}m`);', "expect(e.name).toBe('Boom');"],
  ),
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
