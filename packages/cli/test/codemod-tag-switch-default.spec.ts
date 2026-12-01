/*
# Feature: the codemod closes a migrated tag switch with an exhaustive default (T-1598)

Source: feedback-worker run 3 (T-1517), `src/errors.ts:26`, gap R1. After PR #222 the codemod rewrites `switch (error._tag)` over `type AppError = A | B | C` to `switch (error.name)`, but the check still reports `no-nonexhaustive-tag-switch`. The codemod runs only the `migrate-*` rules, and the frozen outputs of `migrate-tagged-error` carry no default, so the default is a separate, later step of the same codemod run. Specs: `packages/cli/test/codemod-tag-switch-default.spec.ts` (real lint plugin, every codemod rule).

A failure union is closed by `default: return x satisfies never;` (D-29): a new failure then stops the build instead of falling through. The codemod adds it only when that is certain to compile: the switch was rewritten by the codemod, every member class of the union has a `case`, and there is no default yet.

```gherkin
@cli:codemod @T-1598 @T-1517:R1 @D-29 @DL-58
Scenario: a switch over every class of a union alias gets the exhaustive default
  Given `AppError = A | B | C`, three `Data.TaggedError` classes, and `toErrorResponse(error: AppError)` with `switch (error._tag)` and a `case` for A, B and C that each return, no default
  When the codemod runs to a fixed point
  Then the text holds `switch (error.name)` and, after the last case, `default:` followed by `return error satisfies never;`
  And no `_tag` is left and the text holds exactly one `default:`
```

```gherkin
@cli:codemod @T-1598
Scenario: an inline union and a case with several labels count the same
  Given `(e: A | B)` with `case 'A': case 'B': return 1;` as the only clause group
  When the codemod runs
  Then the switch gets the default
```

```gherkin
@cli:codemod @T-1598
Scenario: a second run changes nothing (idempotent)
  Given the files the first scenario wrote
  When the codemod runs again
  Then every file text is the same and still holds one `default:`
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch that misses a member of the union gets no default (exceptional)
  Given `AppError = A | B | C` and a switch with cases for A and B only
  When the codemod runs
  Then the switch reads `switch (error.name)` and has no `default:` (a `satisfies never` there would not compile); the check keeps reporting it for the user
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch that already has a default keeps it (exceptional)
  Given the same union and a switch with all three cases and `default: return fallback(error);`
  When the codemod runs
  Then the default is the one written by the user and no second one is added
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch the codemod did not rewrite is not touched (exceptional)
  Given a hand-written `switch (e.name)` over the same failures with no default, in a file where another switch is rewritten
  When the codemod runs
  Then only the rewritten switch gets the default
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch over plain data classes is not a failure switch (invalid)
  Given `Shape = Circle | Square` with plain `_tag` fields and a `switch (s._tag)` with both cases
  When the codemod runs
  Then the text is unchanged
```

Unit tests are generated from this BDD description.
*/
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

const FILE = 'src/errors.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import * as Data from 'effect/Data';";
const CLASSES = lines(
  "export class A extends Data.TaggedError('A')<{ readonly message: string }> {}",
  "export class B extends Data.TaggedError('B')<{ readonly message: string }> {}",
  "export class C extends Data.TaggedError('C')<{ readonly message: string }> {}",
);

const switchOf = (cases: readonly string[]): string =>
  lines(
    'export const toStatus = (error: AppError): number => {',
    '  switch (error._tag) {',
    ...cases,
    '  }',
    '};',
  );

const ALL_CASES = [
  "    case 'A':",
  '      return 400;',
  "    case 'B':",
  '      return 502;',
  "    case 'C':",
  '      return 500;',
];

const source = (...rest: string[]): string =>
  lines(IMPORT, '', CLASSES, 'export type AppError = A | B | C;', '', ...rest, '');

/** Runs the codemod twice over one file; returns both outputs. */
async function migrate(text: string): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ [FILE]: text });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await readFileText(dir, FILE);
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

const count = (text: string, part: string): number => text.split(part).length - 1;

describe('full codemod closes a migrated tag switch', () => {
  it('[T-1598] a switch over every class of a union alias gets the exhaustive default', async () => {
    const { first } = await migrate(source(switchOf(ALL_CASES)));
    expect(first).toContain('switch (error.name) {');
    expect(first).toMatch(/\n\s+default:\n\s+return error satisfies never;\n/u);
    expect(first).not.toContain('_tag');
    expect(count(first, 'default:')).toBe(1);
  });

  it('[T-1598] the default comes after the last case, inside the switch', async () => {
    const { first } = await migrate(source(switchOf(ALL_CASES)));
    expect(first).toMatch(
      /case 'C':\n\s+return 500;\n\s+default:\n\s+return error satisfies never;\n\s+\}/u,
    );
  });

  it('[T-1598] an inline union and a case with several labels count the same', async () => {
    const { first } = await migrate(
      lines(
        IMPORT,
        '',
        "export class A extends Data.TaggedError('A')<{ readonly message: string }> {}",
        "export class B extends Data.TaggedError('B')<{ readonly message: string }> {}",
        '',
        'export const one = (e: A | B): number => {',
        '  switch (e._tag) {',
        "    case 'A':",
        "    case 'B':",
        '      return 1;',
        '  }',
        '};',
        '',
      ),
    );
    expect(first).toContain('switch (e.name) {');
    expect(first).toMatch(/\n\s+default:\n\s+return e satisfies never;\n/u);
  });

  it('[T-1598] a second run changes nothing and keeps one default (idempotent)', async () => {
    const { first, second } = await migrate(source(switchOf(ALL_CASES)));
    expect(first).toContain('return error satisfies never;');
    expect(second).toBe(first);
    expect(count(second, 'default:')).toBe(1);
  });

  it('[T-1598] a switch that misses a member of the union gets no default (exceptional)', async () => {
    const { first } = await migrate(source(switchOf(ALL_CASES.slice(0, 4))));
    expect(first).toContain('switch (error.name) {');
    expect(first).not.toContain('default:');
    expect(first).not.toContain('satisfies never');
  });

  it('[T-1598] a switch that already has a default keeps it (exceptional)', async () => {
    const { first } = await migrate(
      source(
        switchOf([...ALL_CASES, '    default:', '      return fallback(error);']).replace(
          'export const toStatus',
          'declare const fallback: (e: AppError) => number;\nexport const toStatus',
        ),
      ),
    );
    expect(first).toContain('switch (error.name) {');
    expect(first).toContain('return fallback(error);');
    expect(first).not.toContain('satisfies never');
    expect(count(first, 'default:')).toBe(1);
  });

  it('[T-1598] a hand-written switch the codemod did not rewrite is not touched (exceptional)', async () => {
    const { first } = await migrate(
      source(
        switchOf(ALL_CASES),
        '',
        'export const mine = (e: AppError): number => {',
        '  switch (e.name) {',
        "    case 'A':",
        '      return 1;',
        "    case 'B':",
        '      return 2;',
        "    case 'C':",
        '      return 3;',
        '  }',
        '};',
      ),
    );
    expect(count(first, 'satisfies never')).toBe(1);
    expect(count(first, 'default:')).toBe(1);
  });

  it('[T-1598] a switch over plain data classes is not a failure switch (invalid)', async () => {
    const text = lines(
      "export class Circle { readonly _tag = 'Circle'; }",
      "export class Square { readonly _tag = 'Square'; }",
      'export type Shape = Circle | Square;',
      'export const sides = (s: Shape): number => {',
      '  switch (s._tag) {',
      "    case 'Circle':",
      '      return 0;',
      "    case 'Square':",
      '      return 4;',
      '  }',
      '};',
      '',
    );
    const { first } = await migrate(text);
    expect(first).toBe(text);
  });
});
