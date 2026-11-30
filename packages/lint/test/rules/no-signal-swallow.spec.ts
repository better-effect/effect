/*
# Feature: yagni-effect/no-signal-swallow (packages/lint, src/rules/no-signal-swallow.ts)

Task T-916 (lint backlog batch B, plan row §3.1 #12, was `no-swallowed-abort`; QG-10 G3; DV-06; S-core-27, S-core-33). Catalogue row #12 `no-signal-swallow`, severity warn, needs syntax, fix `suggestion`, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-signal-swallow`. Unit tests are generated from this BDD description.

Cancellation is cooperative (DV-06): an abort reaches a body as a rejection of `use(...)` or of a call that was given the run `signal` (S-core-27, S-core-33). A catch or a `.catch(...)` that handles that rejection and never rethrows it turns a cancelled run into a run that carries on. The rule finds those handlers and offers a one-line suggestion that rethrows the abort.

Message ids and text (catalogue):
- `abortSwallowed` (the report): "This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened. Fix: Rethrow the abort, or move the recovery into `recover` or `orElse`."
- `rethrowAbort` (suggestion): what "Rethrow the abort before the catch block handles the error"; fix "Add a check of the run signal that rethrows the error as the first statement of the catch block".

Rule contract:
- Severity `warn`; no options; mode `syntax`, identical in oxlint, ESLint 10 and rslint; needs no type information. Fix kind `suggestion` (the suggestion is offered only in shape (a) below, never applied by `--fix`).
- Scope of the check: code inside an op body, that is the function passed to `op(...)`/`op()(...)` imported from `@better-effect/core` (alias aware), and inside the callback of an `airlock(...)(callback)` call (its first parameter is the signal). Code outside those functions is never judged, and a nested function is judged as part of the enclosing op body or callback.
- Run signal: the destructured `signal` property of the op context parameter (alias aware, `{ signal: s }`), `<ctx>.signal` when the parameter is an identifier, or the first parameter of an airlock callback. `use` is the `use` member of the same context (destructured or `ctx.use`).
- A call "carries the abort" when it is a call of `use` of the op context, or a call that receives the run signal: an argument that is the signal reference, or an object-literal argument with a `signal` property (`{ signal }`, `{ signal: s }`, `{ signal: ctx.signal }`).
- Shape (a): a `try` statement whose `try` block contains (outside nested functions) an `await` of a call that carries the abort, with a `catch` clause whose block is NOT empty and (outside nested functions) holds no `throw` statement, no read of `<signal>.aborted`, no call of `<signal>.throwIfAborted()` and no comparison of a `.name` member with the string `'AbortError'`. Reported on the `catch` clause (position of the keyword `catch`).
- Shape (b): a call `x.catch(handler)` whose receiver `x` is a call that carries the abort (with or without `await` in front), where `handler` is a function expression or arrow function that (outside its own nested functions) has no `throw` statement and does not read or call the signal as in (a). Reported on the property `catch` of the member expression. `.then(a, b)` with a rejection handler is not judged.
- Not judged here: an empty catch block (owned by `no-empty-catch`), a dropped `aborted` outcome of `settle` (owned by `no-ignored-outcome`), a catch around calls that carry no abort. One construct, one owner.
- Suggestion `rethrowAbort`, offered for shape (a) only and only when the signal is reachable (destructured `signal`, `<ctx>.signal`, or the airlock callback parameter): insert `if (<signal>.aborted) throw <param>;` as the first statement of the catch block, on its own line with the indentation of the first existing statement (for a one-line block directly after `{ `). When the catch has no parameter, the parameter `error` is added (`catch {` becomes `catch (error) {`). When the signal is not reachable, the report has no suggestion. Shape (b) never has a suggestion.
- Applying the suggestion leaves nothing to report (idempotent).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node, verified by script. Core APIs used here (`op`, `airlock`) are in `@better-effect/core` wave A.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-signal-swallow` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: a catch around `use` that only logs is reported and offered the rethrow
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 7:5 covering "catch (e)"
  And it offers suggestion `rethrowAbort` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    log(e);
  }
});
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    if (signal.aborted) throw e;
    log(e);
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: a catch without a parameter gets the parameter `error` with the suggestion
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 7:5 covering "catch {"
  And applying suggestion `rethrowAbort` gives the second block
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function note(): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch {
    note();
  }
});
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function note(): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (error) {
    if (signal.aborted) throw error;
    note();
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: a call that receives `{ signal }` counts, and the context identifier gives `ctx.signal`
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 6:5 covering "catch (e)"
  And applying suggestion `rethrowAbort` gives the second block
  And the inserted check reads `ctx.signal`
```
```ts
import { op } from '@better-effect/core';
declare function log(e: unknown): void;
export const main = op()(async (ctx) => {
  try {
    await fetch('https://example.test', { signal: ctx.signal });
  } catch (e) {
    log(e);
  }
});
```
```ts
import { op } from '@better-effect/core';
declare function log(e: unknown): void;
export const main = op()(async (ctx) => {
  try {
    await fetch('https://example.test', { signal: ctx.signal });
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    log(e);
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: an airlock callback is judged with its signal parameter
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 7:5 covering "catch (e)"
  And applying suggestion `rethrowAbort` gives the second block
```
```ts
import { airlock } from '@better-effect/core';
declare function classify(e: unknown): never;
declare function log(e: unknown): void;
export const loadPage = airlock({ classify })(async (signal) => {
  try {
    return await fetch('https://example.test', { signal });
  } catch (e) {
    log(e);
    return null;
  }
});
```
```ts
import { airlock } from '@better-effect/core';
declare function classify(e: unknown): never;
declare function log(e: unknown): void;
export const loadPage = airlock({ classify })(async (signal) => {
  try {
    return await fetch('https://example.test', { signal });
  } catch (e) {
    if (signal.aborted) throw e;
    log(e);
    return null;
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: a one-line catch block gets the check inline after the brace
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 5:28 covering "catch (e)"
  And applying suggestion `rethrowAbort` gives the second block
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const main = op()(async ({ use, signal }) => {
  try { await use(load); } catch (e) { log(e); }
});
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const main = op()(async ({ use, signal }) => {
  try { await use(load); } catch (e) { if (signal.aborted) throw e; log(e); }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: `.catch(() => null)` on a call that receives the signal is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 3:64 covering "catch"
  And it offers no suggestion
```
```ts
import { op } from '@better-effect/core';
export const main = op()(async ({ signal }) => {
  const page = await fetch('https://example.test', { signal }).catch(() => null);
  return page;
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: `.catch(...)` on a `use` call that returns a fallback is reported
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 4:33 covering "catch"
  And it offers no suggestion
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
export const main = op()(async ({ use }) => {
  const value = await use(load).catch(() => 0);
  return value;
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: exceptional: an op body without a signal binding is reported, no suggestion
  Given the source below
  And the context parameter destructures only `use`
  When the rule runs
  Then it reports `abortSwallowed` at 7:5 covering "catch (e)"
  And it offers no suggestion because the signal is not reachable
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const main = op()(async ({ use }) => {
  try {
    await use(load);
  } catch (e) {
    log(e);
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: exceptional: a throw inside a nested function does not count as a rethrow
  Given the source below
  When the rule runs
  Then it reports `abortSwallowed` at 7:5 covering "catch (e)"
  And applying suggestion `rethrowAbort` gives the second block
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function later(f: () => void): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    later(() => {
      throw e;
    });
  }
});
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function later(f: () => void): void;
export const main = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    if (signal.aborted) throw e;
    later(() => {
      throw e;
    });
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: a catch that rethrows, checks the signal or checks for an abort error
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
declare function log(e: unknown): void;
export const rethrows = op()(async ({ use }) => {
  try {
    await use(load);
  } catch (e) {
    log(e);
    throw e;
  }
});
export const checksFlag = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    if (signal.aborted) return 0;
    log(e);
  }
});
export const checksThrow = op()(async ({ use, signal }) => {
  try {
    await use(load);
  } catch (e) {
    signal.throwIfAborted();
    log(e);
  }
});
export const checksName = op()(async ({ use }) => {
  try {
    await use(load);
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e;
    log(e);
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: a `.catch` handler that rethrows or checks the signal
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function log(e: unknown): void;
export const main = op()(async ({ signal }) => {
  const a = await fetch('https://a.test', { signal }).catch((e) => {
    log(e);
    throw e;
  });
  const b = await fetch('https://b.test', { signal }).catch((e) => {
    signal.throwIfAborted();
    return null;
  });
  return [a, b];
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: the same swallowing code outside an op body or an airlock callback
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function log(e: unknown): void;
declare function use(x: unknown): Promise<number>;
export async function plain(signal: AbortSignal): Promise<void> {
  try {
    await use(signal);
    await fetch('https://example.test', { signal });
  } catch (e) {
    log(e);
  }
}
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: an empty catch is left to `no-empty-catch`
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const load = op()(async () => 1);
export const main = op()(async ({ use }) => {
  try {
    await use(load);
  } catch {}
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: a catch around calls that carry no abort
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function log(e: unknown): void;
export const main = op()(async () => {
  try {
    return JSON.parse('{}');
  } catch (e) {
    log(e);
    return null;
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
Scenario: valid: a `use` that is not the op context's, and a try without catch
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { use } from 'react';
declare function log(e: unknown): void;
export const main = op()(async ({ signal }) => {
  try {
    await use(fetch('https://example.test'));
  } catch (e) {
    log(e);
  }
  try {
    await fetch('https://example.test', { signal });
  } finally {
    log('done');
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: idempotent: the code produced by a suggestion is clean
  Given the source below (the output of the suggestion for a catch without a parameter)
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function note(): void;
const step = op()(async () => 2);
export const main = op()(async ({ use, signal }) => {
  try {
    await use(step);
  } catch (error) {
    if (signal.aborted) throw error;
    note();
  }
});
```

```gherkin
@rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `abortSwallowed` at 6:3 covering "catch (err)" with the same message text
  And every host offers the same suggestion `rethrowAbort` with the same output
```
```ts
import { op } from '@better-effect/core';
declare function warn(e: unknown): void;
const fetchOne = op()(async () => 3);
export const main = op()(async ({ use, signal }) => {
  try { await use(fetchOne); }
  catch (err) { warn(err); }
});
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noSignalSwallowRule } from '../../src/rules/no-signal-swallow.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a catch that rethrows, checks the signal or checks for an abort error',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const rethrows = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '    throw e;',
      '  }',
      '});',
      'export const checksFlag = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    if (signal.aborted) return 0;',
      '    log(e);',
      '  }',
      '});',
      'export const checksThrow = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    signal.throwIfAborted();',
      '    log(e);',
      '  }',
      '});',
      'export const checksName = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      "    if (e instanceof Error && e.name === 'AbortError') throw e;",
      '    log(e);',
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a `.catch` handler that rethrows or checks the signal',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ signal }) => {',
      "  const a = await fetch('https://a.test', { signal }).catch((e) => {",
      '    log(e);',
      '    throw e;',
      '  });',
      "  const b = await fetch('https://b.test', { signal }).catch((e) => {",
      '    signal.throwIfAborted();',
      '    return null;',
      '  });',
      '  return [a, b];',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: the same swallowing code outside an op body or an airlock callback',
    code: lines(
      'declare function log(e: unknown): void;',
      'declare function use(x: unknown): Promise<number>;',
      'export async function plain(signal: AbortSignal): Promise<void> {',
      '  try {',
      '    await use(signal);',
      "    await fetch('https://example.test', { signal });",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '}',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: an empty catch is left to `no-empty-catch`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch {}',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] valid: a catch around calls that carry no abort',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async () => {',
      '  try {',
      "    return JSON.parse('{}');",
      '  } catch (e) {',
      '    log(e);',
      '    return null;',
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: "[no-signal-swallow] valid: a `use` that is not the op context's, and a try without catch",
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { use } from 'react';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ signal }) => {',
      '  try {',
      "    await use(fetch('https://example.test'));",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '  try {',
      "    await fetch('https://example.test', { signal });",
      '  } finally {',
      "    log('done');",
      '  }',
      '});',
    ),
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] idempotent: the code produced by a suggestion is clean',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function note(): void;',
      'const step = op()(async () => 2);',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(step);',
      '  } catch (error) {',
      '    if (signal.aborted) throw error;',
      '    note();',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a catch around `use` that only logs is reported and offered the rethrow',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function log(e: unknown): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    log(e);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a catch without a parameter gets the parameter `error` with the suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function note(): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch {',
      '    note();',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function note(): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (error) {',
            '    if (signal.aborted) throw error;',
            '    note();',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a call that receives `{ signal }` counts, and the context identifier gives `ctx.signal`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function log(e: unknown): void;',
      'export const main = op()(async (ctx) => {',
      '  try {',
      "    await fetch('https://example.test', { signal: ctx.signal });",
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 6, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function log(e: unknown): void;',
            'export const main = op()(async (ctx) => {',
            '  try {',
            "    await fetch('https://example.test', { signal: ctx.signal });",
            '  } catch (e) {',
            '    if (ctx.signal.aborted) throw e;',
            '    log(e);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] an airlock callback is judged with its signal parameter',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function log(e: unknown): void;',
      'export const loadPage = airlock({ classify })(async (signal) => {',
      '  try {',
      "    return await fetch('https://example.test', { signal });",
      '  } catch (e) {',
      '    log(e);',
      '    return null;',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { airlock } from '@better-effect/core';",
            'declare function classify(e: unknown): never;',
            'declare function log(e: unknown): void;',
            'export const loadPage = airlock({ classify })(async (signal) => {',
            '  try {',
            "    return await fetch('https://example.test', { signal });",
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    log(e);',
            '    return null;',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] a one-line catch block gets the check inline after the brace',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try { await use(load); } catch (e) { log(e); }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 5, 28), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function log(e: unknown): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try { await use(load); } catch (e) { if (signal.aborted) throw e; log(e); }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] `.catch(() => null)` on a call that receives the signal is reported without suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async ({ signal }) => {',
      "  const page = await fetch('https://example.test', { signal }).catch(() => null);",
      '  return page;',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 3, 64), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] `.catch(...)` on a `use` call that returns a fallback is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  const value = await use(load).catch(() => 0);',
      '  return value;',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 4, 33), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:none @QG-10 @DV-06
  {
    name: '[no-signal-swallow] exceptional: an op body without a signal binding is reported, no suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function log(e: unknown): void;',
      'export const main = op()(async ({ use }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    log(e);',
      '  }',
      '});',
    ),
    errors: [suggest(reportAt('abortSwallowed', 7, 5), [])],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] exceptional: a throw inside a nested function does not count as a rethrow',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const load = op()(async () => 1);',
      'declare function later(f: () => void): void;',
      'export const main = op()(async ({ use, signal }) => {',
      '  try {',
      '    await use(load);',
      '  } catch (e) {',
      '    later(() => {',
      '      throw e;',
      '    });',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 7, 5), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const load = op()(async () => 1);',
            'declare function later(f: () => void): void;',
            'export const main = op()(async ({ use, signal }) => {',
            '  try {',
            '    await use(load);',
            '  } catch (e) {',
            '    if (signal.aborted) throw e;',
            '    later(() => {',
            '      throw e;',
            '    });',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-signal-swallow @phase3 @catalogue:12 @fix:suggest @QG-10 @DV-06
  {
    name: '[no-signal-swallow] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function warn(e: unknown): void;',
      'const fetchOne = op()(async () => 3);',
      'export const main = op()(async ({ use, signal }) => {',
      '  try { await use(fetchOne); }',
      '  catch (err) { warn(err); }',
      '});',
    ),
    errors: [
      suggest(reportAt('abortSwallowed', 6, 3), [
        {
          messageId: 'rethrowAbort',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function warn(e: unknown): void;',
            'const fetchOne = op()(async () => 3);',
            'export const main = op()(async ({ use, signal }) => {',
            '  try { await use(fetchOne); }',
            '  catch (err) { if (signal.aborted) throw err; warn(err); }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-signal-swallow',
  noSignalSwallowRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
