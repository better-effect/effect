/*
# Feature: yagni-effect/no-empty-catch (packages/lint, src/rules/no-empty-catch.ts)

Task T-914 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #39 `no-empty-catch` (QG-10 G6, voice: error), severity error, needs syntax, fix `suggestion`, engine L1, preset R. Rule name in configs: `@better-effect/no-empty-catch` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

An empty `catch` swallows the error: the outcome of the `try` is lost and nobody can tell. In an op the author should convert the error with `recover` by tag, or let it pass. The rule finds every empty `catch` block in any code (not only in ops) and offers to rethrow.

Message ids and texts (catalogue, "what is wrong. Fix: how"):
- `emptyCatch`: "A `catch` block is empty or swallows the error, so the outcome is lost. Fix: handle the error (convert it with `recover` by tag), or rethrow it." No data. Reported on the `catch` clause; the position is the `catch` keyword.
- `rethrow` (suggestion, never an autofix, `@fix:suggest`): "The caught error is dropped. Fix: rethrow it with `throw` and the caught name." Output: the caught name is kept (`catch (e) {}` keeps `e`, a typed parameter keeps its annotation) or becomes `error` when the clause has no parameter (`catch {}` becomes `catch (error)`); the statement `throw <name>;` is added to the block. Layout: an empty one-line block `{}` becomes `{ throw <name>; }`; a block that spans lines gets the statement on its own line before the closing brace, after any comments, with the indentation of the closing brace plus two spaces (comments are kept). No suggestion when the parameter is a destructuring pattern (there is no single name to rethrow).

Rule contract:
- Judged: every `CatchClause` whose block has no statement. Comments are not statements, so a block that holds only comments is still empty, unless a comment is an intentional marker.
- Option `allowMarker` (string, non-empty, default exported constant `DEFAULT_ALLOW_MARKER = 'intentional:'`): a comment inside the block (a line comment or a block comment) whose text, after the comment opener and trimming, STARTS with the marker and is followed by at least one non-blank character, makes the block intentional, so it is not reported. A marker with no text after it (`// intentional:`) still counts as empty; a comment that only contains the marker later in its text (`// note intentional: x`) is not a marker.
- Not this rule: a Promise `.catch(() => {})` (inside ops it belongs to `no-signal-swallow`, outside ops to the borrowed `@typescript-eslint/no-floating-promises`; this avoids double reports, plan row 12 note), a non-empty block (a block that logs is not "empty"; deciding whether the handling is enough is left to review) and a `finally` block.
- Syntax only; `@typed` does not apply. Identical in oxlint, ESLint 10 and rslint. The suggestion output is not empty, so applying it reports nothing (no autofix, hence no separate idempotency scenario). The line-comment form is used in the sources below; a block comment behaves the same (the spec may build one by concatenation, because a block-comment closer must not appear in this file).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the output of the suggestion when one applies). Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-empty-catch` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `allowMarker` is `intentional:` unless a scenario says otherwise
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: `catch {}` is reported and the suggestion adds a parameter and a rethrow
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And it offers suggestion `rethrow` and no autofix
  And applying the suggestion gives the second block
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch {}
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (error) { throw error; }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: `catch (e) {}` keeps the name `e` in the suggestion
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And applying suggestion `rethrow` gives the second block
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {}
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) { throw e; }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: a typed parameter keeps its annotation
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And applying suggestion `rethrow` gives the second block
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (failure: unknown) {}
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (failure: unknown) { throw failure; }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: a block with only a comment is empty, the suggestion keeps the comment and adds the rethrow on its own line
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And applying suggestion `rethrow` gives the second block
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // nothing to do
  }
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // nothing to do
    throw e;
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: an empty multi-line block without comments gets the statement on its own line
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And applying suggestion `rethrow` gives the second block, the statement indented two spaces past the closing brace
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
  }
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    throw e;
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: exceptional, a marker without text after it is still reported
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And applying suggestion `rethrow` gives the second block, the comment kept
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // intentional:
  }
}
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // intentional:
    throw e;
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: exceptional, a comment that only contains the marker later in its text is not a marker
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And it offers suggestion `rethrow`
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch {
    // we think this is intentional: but nobody checked
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: an empty catch at module top level is reported and gets a suggestion too
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 4:3 covering "catch"
  And it offers suggestion `rethrow`
```
```ts
declare function boot(): void;
try {
  boot();
} catch {}
export {};
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
Scenario: a destructured catch parameter is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `emptyCatch` at 5:5 covering "catch"
  And no suggestion is offered, because there is no single name to rethrow
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch ({ message }) {}
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
Scenario: valid, an intentional marker with text, and a catch that has a statement
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function work(): void;
declare function cleanup(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // intentional: best-effort cleanup, the next run retries
  }
  try {
    cleanup();
  } catch (e) {
    console.error(e);
  }
  try {
    cleanup();
  } catch (e) {
    throw e;
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
Scenario: valid, a Promise `.catch(() => {})` is not this rule
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare const pending: Promise<number>;
export const quiet = pending.catch(() => {});
export const quieter = pending.catch(function () {});
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
Scenario: option `allowMarker: 'ignore:'` replaces the marker
  Given the option `allowMarker` is `'ignore:'`
  And the source below
  When the rule runs
  Then it does not report the first block, which has the comment `// ignore: socket already closed`
  And it reports `emptyCatch` at 10:5 covering "catch" for the second block, whose comment starts with the old marker
```
```ts
declare function work(): void;
export function run(): void {
  try {
    work();
  } catch (e) {
    // ignore: socket already closed
  }
  try {
    work();
  } catch (e) {
    // intentional: not a marker any more
  }
}
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
Scenario: the option schema accepts a non-empty string and rejects anything else
  Given the option objects `{}` and `{ allowMarker: 'ok:' }`
  Then the schema accepts both
  And the schema rejects `{ allowMarker: '' }`, `{ allowMarker: 1 }`, `{ allowMarker: ['ok:'] }` and `{ unknown: true }`
```

```gherkin
@rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
Scenario: same output in all hosts
  Given the source below
  When the rule runs
  Then oxlint, ESLint 10 and rslint report `emptyCatch` at 5:5 covering "catch" with the same message text
  And each host offers suggestion `rethrow` with the same output, the second block
```
```ts
declare function parse(text: string): number;
export function safe(text: string): number {
  try {
    return parse(text);
  } catch (problem) {}
  return 0;
}
```
```ts
declare function parse(text: string): number;
export function safe(text: string): number {
  try {
    return parse(text);
  } catch (problem) { throw problem; }
  return 0;
}
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noEmptyCatchRule } from '../../src/rules/no-empty-catch.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
  {
    name: '[no-empty-catch] valid, an intentional marker with text, and a catch that has a statement',
    code: lines(
      'declare function work(): void;',
      'declare function cleanup(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    // intentional: best-effort cleanup, the next run retries',
      '  }',
      '  try {',
      '    cleanup();',
      '  } catch (e) {',
      '    console.error(e);',
      '  }',
      '  try {',
      '    cleanup();',
      '  } catch (e) {',
      '    throw e;',
      '  }',
      '}',
    ),
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
  {
    name: '[no-empty-catch] valid, a Promise `.catch(() => {})` is not this rule',
    code: lines(
      'declare const pending: Promise<number>;',
      'export const quiet = pending.catch(() => {});',
      'export const quieter = pending.catch(function () {});',
    ),
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] block comment: a marker with text makes the block intentional',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    /* intentional: best effort */',
      '  }',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] `catch {}` is reported and the suggestion adds a parameter and a rethrow',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch {}',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (error) { throw error; }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] `catch (e) {}` keeps the name `e` in the suggestion',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {}',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) { throw e; }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] a typed parameter keeps its annotation',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (failure: unknown) {}',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (failure: unknown) { throw failure; }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] a block with only a comment is empty, the suggestion keeps the comment and adds the rethrow on its own line',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    // nothing to do',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    // nothing to do',
            '    throw e;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] an empty multi-line block without comments gets the statement on its own line',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    throw e;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] exceptional, a marker without text after it is still reported',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    // intentional:',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    // intentional:',
            '    throw e;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] exceptional, a comment that only contains the marker later in its text is not a marker',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch {',
      '    // we think this is intentional: but nobody checked',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (error) {',
            '    // we think this is intentional: but nobody checked',
            '    throw error;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] an empty catch at module top level is reported and gets a suggestion too',
    code: lines('declare function boot(): void;', 'try {', '  boot();', '} catch {}', 'export {};'),
    errors: [
      suggest(reportAt('emptyCatch', 4, 3), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function boot(): void;',
            'try {',
            '  boot();',
            '} catch (error) { throw error; }',
            'export {};',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
  {
    name: '[no-empty-catch] a destructured catch parameter is reported without suggestion',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch ({ message }) {}',
      '}',
    ),
    errors: [suggest(reportAt('emptyCatch', 5, 5), [])],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
  {
    name: "[no-empty-catch] option `allowMarker: 'ignore:'` replaces the marker",
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    // ignore: socket already closed',
      '  }',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    // intentional: not a marker any more',
      '  }',
      '}',
    ),
    options: [{ allowMarker: 'ignore:' }],
    errors: [
      suggest(reportAt('emptyCatch', 10, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    // ignore: socket already closed',
            '  }',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    // intentional: not a marker any more',
            '    throw e;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] same output in all hosts',
    code: lines(
      'declare function parse(text: string): number;',
      'export function safe(text: string): number {',
      '  try {',
      '    return parse(text);',
      '  } catch (problem) {}',
      '  return 0;',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function parse(text: string): number;',
            'export function safe(text: string): number {',
            '  try {',
            '    return parse(text);',
            '  } catch (problem) { throw problem; }',
            '  return 0;',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:suggest @QG-10
  {
    name: '[no-empty-catch] block comment: a marker with no text is still reported and the comment is kept',
    code: lines(
      'declare function work(): void;',
      'export function run(): void {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    /* intentional: */',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('emptyCatch', 5, 5), [
        {
          messageId: 'rethrow',
          output: lines(
            'declare function work(): void;',
            'export function run(): void {',
            '  try {',
            '    work();',
            '  } catch (e) {',
            '    /* intentional: */',
            '    throw e;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-empty-catch',
  noEmptyCatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-empty-catch options', () => {
  // @rule:no-empty-catch @phase3 @catalogue:39 @fix:none @QG-10
  it('[no-empty-catch] the option schema accepts a non-empty string', () => {
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{}])).toBe(true);
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{ allowMarker: 'ok:' }])).toBe(true);
  });
  it('[no-empty-catch] the option schema rejects anything else', () => {
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{ allowMarker: '' }])).toBe(false);
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{ allowMarker: 1 }])).toBe(false);
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{ allowMarker: ['ok:'] }])).toBe(
      false,
    );
    expect(acceptsOptions('no-empty-catch', noEmptyCatchRule, [{ unknown: true }])).toBe(false);
  });
});
