/*
# Feature: migrate-run reads the asserted failure tag of a flipped failure from a plain template too (T-1368)

Specs: `packages/lint/test/rules/migrate-run-flip-tag-template.spec.ts`. Unit tests are generated from this description.

Evidence (T-1385 review, read only): `flippedFailureTag` in `packages/lint/src/rules/migrate-run/flip-tag.ts` reads the argument of `expect(e._tag).toBe(..)` with its own `stringLiteralValue`, which only accepts a quoted string. Every other `_tag` spelling in that file already goes through kit `stringTextOf`. So `` expect(e._tag).toBe(`Boom`) `` gave no tag, and the flip became the tagless failure read instead of `expectFailure(.., 'Boom')`.

Background: the file under lint is the test file `src/sample.test.ts` with `Effect` imported from effect; each scenario starts with `const e = await Effect.runPromise(Effect.flip(write));` and the rule reports `autoRun` once on it. With a tag the line becomes `const e = expectFailure(await run(write, {}), 'Boom');`; without one it becomes the tagless failure read `const e = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));`. Every later `_tag` read or expectation key of `e` becomes `name` in both cases (T-1363, T-1377).

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: a plain template tag in `toBe` gives the failure tag
  Given the flipped failure `e` and ``expect(e._tag).toBe(`Boom`)``
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), 'Boom')`
  And the assertion becomes ``expect(e.name).toBe(`Boom`)``, its template kept
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: a plain template tag in `toEqual` or `toStrictEqual` gives the failure tag
  Given the flipped failure `e`, ``expect(e._tag).toEqual(`Boom`)`` and ``expect(e._tag).toStrictEqual(`Boom`)``
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), 'Boom')` and both reads become `e.name`
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: a quoted tag keeps working in double quotes too
  Given the flipped failure `e` and `expect(e._tag).toBe("Boom")`
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), 'Boom')` and the assertion becomes `expect(e.name).toBe("Boom")`
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: in a flipped test with template tags everywhere, only the `toBe` argument names the tag
  Given the flipped failure `e`, ``expect(e).toMatchObject({ _tag: `Boom` })``, ``if (e._tag === `Boom`) done();`` and ``expect(e._tag).toBe(`Boom`)``
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), 'Boom')`
  And the lines become ``expect(e).toMatchObject({ name: `Boom` })``, ``if (e.name === `Boom`) done();`` and ``expect(e.name).toBe(`Boom`)``
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: an object key value or a comparison alone is not a tag source
  Given the flipped failure `e`, ``expect(e).toMatchObject({ _tag: `Boom` })`` and ``if (e._tag === `Boom`) done();``, with no `toBe` on `e._tag`
  When the rule runs with --fix
  Then the flip becomes the tagless failure read
  And the key and the read still become `name`, the template values kept
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: a template with a placeholder or a tagged template names no tag (invalid input)
  Given the flipped failure `e`, ``expect(e._tag).toBe(`Bo${o}m`)`` and ``expect(e._tag).toBe(String.raw`Boom`)``
  When the rule runs with --fix
  Then the flip becomes the tagless failure read, because the text is not known
  And both reads become `e.name`
```

```gherkin
@rule:migrate-run @fix:auto @T-1368 @T-1397
Scenario Outline: a tag text with a quote, a backslash or a line break is written escaped (exceptional; T-1368 used the tagless read here, T-1397 supersedes it)
  Given the flipped failure `e` and `expect(e._tag).toBe(<argument>)`
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), '<escaped text>')`, a valid single-quoted literal for the same text
  And the read becomes `e.name`

  Examples:
    | argument                       | escaped text    |
    | `` `It's` ``                   | `It\'s`         |
    | `'It\'s'`                      | `It\'s`         |
    | `` `a\\b` ``                   | `a\\b`         |
    | a template broken over 2 lines | `Bo\nom`        |
```

```gherkin
@rule:migrate-run @fix:auto @T-1368
Scenario: the search goes on past a tag text that is not known (exceptional)
  Given the flipped failure `e`, ``expect(e._tag).toBe(`Bo${o}m`)`` and then `expect(e._tag).toBe('Boom')`
  When the rule runs with --fix
  Then the flip becomes `expectFailure(await run(write, {}), 'Boom')` and both reads become `e.name`
```

Unit tests are generated from this BDD description.
*/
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
