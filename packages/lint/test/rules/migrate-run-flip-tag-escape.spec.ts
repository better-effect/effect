/*
# Feature: migrate-run writes the asserted failure tag of a flipped failure as a correctly escaped string literal (T-1397)

Specs: `packages/lint/test/rules/migrate-run-flip-tag-escape.spec.ts`, `packages/lint/test/kit/quote-string.spec.ts`, `packages/cli/test/codemod-flip-tag-escape.spec.ts`. Unit tests are generated from this description.

Evidence (T-1368 status at stop, read only): `checkFlip` in `packages/lint/src/rules/migrate-run.ts` writes the tag as `'${tag}'` with no escaping. A tag with a quote, a backslash or a line break (``toBe('It\'s')``) gave broken code. T-1368 made `flippedFailureTag` give no tag for such text, so the flip fell back to the tagless read and the typed tag was lost. Now the text is escaped by the kit helper `quoteString` (`packages/lint/src/kit/text.ts`) and the typed `expectFailure(.., '<tag>')` is kept for any known tag text. `quoteOpName` (op-naming) reuses the same helper.

Background: the file under lint is the test file `src/sample.test.ts` with `Effect` imported from effect; each scenario starts with `const e = await Effect.runPromise(Effect.flip(write));`, then one `expect(e._tag).toBe(<argument>)`. The rule reports `autoRun` once on the flip. The flip becomes `const e = expectFailure(await run(write, {}), <literal>);` and the read becomes `expect(e.name).toBe(<argument>)`, the argument kept as written. A second run reports nothing (the harness checks the idempotency of every output).

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a plain tag is written as before
  Given `expect(e._tag).toBe('Boom')`
  When the rule runs with --fix
  Then the literal is `'Boom'`
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a single quote in the tag is escaped
  Given the argument `"It's"` and the argument `` `It's` ``
  When the rule runs with --fix
  Then the literal is `'It\'s'` for both
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a double quote in the tag stays as it is in the single-quoted literal
  Given the argument `'say "hi"'`
  When the rule runs with --fix
  Then the literal is `'say "hi"'`
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a backslash in the tag is doubled
  Given the argument `'a\\b'` (the text `a\b`)
  When the rule runs with --fix
  Then the literal is `'a\\b'`
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a line break in the tag is written as \n
  Given a template broken over two lines, and the argument `'Bo\nom'`
  When the rule runs with --fix
  Then the literal is `'Bo\nom'` for both, on one line
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a Unicode line separator in the tag is written as an escape
  Given the text `a<U+2028>b` read from a template that holds the raw character, and from a string that holds `\u2028`
  When the rule runs with --fix
  Then the literal is `'a\u2028b'` for both (the raw character never reaches the output)
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: other control characters are written as escapes (exceptional)
  Given the argument `'a\tb\u0000c'`
  When the rule runs with --fix
  Then the literal is `'a\tb\u0000c'`
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: every special character together keeps the whole text
  Given the argument `"it's \"q\" \\ \n \u2028"`
  When the rule runs with --fix
  Then the literal is `'it\'s "q" \\ \n \u2028'`
```

```gherkin
@rule:migrate-run @fix:auto @T-1397
Scenario: a template with a placeholder still names no tag (invalid input)
  Given the argument `` `Bo${o}m` ``
  When the rule runs with --fix
  Then the flip becomes the tagless failure read, as in T-1368
```

```gherkin
@kit:quote-string @T-1397
Scenario: quoteString gives a single-quoted literal that reads back as the same text
  Given plain text, quotes, backslashes, line breaks, tabs, NUL, U+2028, U+2029, DEL, an astral character and a lone surrogate
  When each is quoted and the literal is parsed as an expression
  Then the parsed value equals the input text, the literal has no raw line break, and a plain text has only the surrounding quotes added
```

```gherkin
@kit:quote-string @T-1397
Scenario: quoteString of the empty text and of a NUL followed by a digit (exceptional)
  Given the empty text and the text `\u00001`
  When each is quoted
  Then the literals are `''` and `'\u00001'` (never the octal-looking `\01`)
```

```gherkin
@cli:codemod @T-1397
Scenario: the full codemod keeps the typed tag, and a second run changes nothing
  Given a flipped test that asserts the tag `It's "q" \ <newline> <U+2028>`
  When the codemod runs to a fixed point twice
  Then there is no error, the text holds one `expectFailure(` call with the escaped literal, evaluating that literal gives the original tag, and the second run leaves the text as it was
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
