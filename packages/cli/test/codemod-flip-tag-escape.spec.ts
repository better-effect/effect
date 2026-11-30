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
import { runInNewContext } from 'node:vm';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/flip-tag.test.ts';
const TAG = 'It\'s "q" \\ \n \u2028 end';

const TEST = [
  "import { expect, it } from '@rstest/core';",
  "import { Effect } from 'effect';",
  "import { write } from './write.ts';",
  '',
  "it('fails with the tag', async () => {",
  '  const e = await Effect.runPromise(Effect.flip(write));',
  `  expect(e._tag).toBe(${JSON.stringify(TAG)});`,
  '});',
  '',
].join('\n');

async function migrate(): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ [FILE]: TEST });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await readFileText(dir, FILE);
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

/** The tag literal of the `expectFailure(.., <literal>)` call. */
function tagLiteralOf(text: string): string | undefined {
  return /expectFailure\(await run\(write, \{\}\), ('(?:[^'\\\n]|\\.)*')\)/u.exec(text)?.[1];
}

describe('full codemod over a flipped test with an awkward tag', () => {
  it('[T-1397] the typed tag is kept as an escaped literal that reads back as the same text', async () => {
    const { first } = await migrate();
    const literal = tagLiteralOf(first);
    expect(literal).toBeDefined();
    expect(runInNewContext(literal ?? '')).toBe(TAG);
    expect(first).not.toContain('.then((r) =>');
  });

  it('[T-1397] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toBe(first);
  });

  it('[T-1397] the output has no raw line separator inside the literal (exceptional)', async () => {
    const { first } = await migrate();
    expect(tagLiteralOf(first)).not.toMatch(/[\n\u2028]/u);
  });
});
