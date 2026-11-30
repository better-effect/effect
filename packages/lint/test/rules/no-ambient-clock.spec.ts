/*
# @better-effect/no-ambient-clock

Enforcer rule, backlog batch D (plan row #14, QG-10 guarantee G2, CC-04, DL-08, DV-20, S-core-30, S-core-31, S-test-11; task T-966). Time and randomness are ambient on the op context (DL-08): `now()`, `sleep(ms)` and `random()` read the clock and the random source of the current run, and `@better-effect/test` swaps them for a fake clock and a seeded source (`fakeClock` in `packages/test/src/fake-clock.ts`). Inside an op, `Date.now()`, `new Date()`, `setTimeout`, `setInterval` and `Math.random()` bypass the run's clock and random source, so tests cannot control them and a run cannot be replayed.

Rule contract:
- Severity `warn` (catalogue row `no-ambient-clock`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: the replacement needs the context member in scope.
- Message id `ambientClock`, reported on the call or `new` expression (start at `Date`, `new`, `setTimeout`, `setInterval` or `Math`). Text (catalogue): "`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests. Fix: Use `now()`, `await sleep(ms)` or `random()` from the op context".
- Recognised sources (exported constant `AMBIENT_SOURCES = ['Date.now', 'new Date', 'setTimeout', 'setInterval', 'Math.random']`), each only when its root is the unshadowed global (a local binding or an import named `Date`, `Math`, `setTimeout`, `setInterval` is not): `Date.now()` any arguments; `new Date()` with NO arguments (with or without parentheses; `new Date(x)` is a plain conversion, valid); a call of `setTimeout(...)` or `setInterval(...)`; `Math.random()`.
- Location: inside the body function of an `op(...)(...)` call (`op` from `@better-effect/core`, aliases followed), including nested functions of that body. A nested op reports once, for its innermost body. Code outside op bodies is never reported.
- Suggestions (two ids, each with up to three output forms chosen by the first parameter of the innermost enclosing op body function, `ctx` below):
  - `useNow` (text: what "The op context has a clock that tests can control", fix "Use `now()` from the op context") for `Date.now()` and `new Date()`: `Date.now()` becomes `now()`; `new Date()` becomes `new Date(now())`.
  - `useRandom` (text: what "The op context has a random source that tests can seed", fix "Use `random()` from the op context") for `Math.random()`: becomes `random()`.
  - Form by parameter: destructured and the member present (`({ use, now })`): replace only the call text; destructured and the member missing (`({ use })`): replace the call and add `, now` / `, random` after the last property of the pattern (an empty pattern `{}` becomes `{ now }`); a whole-context identifier (`(ctx)`): `ctx.now()` / `ctx.random()` (and `new Date(ctx.now())`). No suggestion when: the op body has no parameter, the pattern ends in a rest element (`{ use, ...rest }`), the name `now` / `random` is already declared in an enclosing scope of the call that is not the context binding (the replacement would call the wrong function), or the pattern renames the member (`{ now: clock }` is used under the local name `clock`).
  - Timers (`setTimeout`, `setInterval`) get no suggestion: the rewrite to `await sleep(ms)` restructures the code.
- Options: `{ sources?: ('Date.now' | 'new Date' | 'setTimeout' | 'setInterval' | 'Math.random')[] }`, default `AMBIENT_SOURCES` (all). A custom array replaces the default; an unknown entry is a schema error; no other keys.
- Not reported: `new Date(iso)`, `Date.parse`, `Date.UTC`, `performance.now()` (not in the list), anything outside an op body, a locally bound `Date` / `Math` / timer name, a source not in the `sources` option.

```gherkin
@rule:no-ambient-clock @phase3 @catalogue:14 @DL-08 @DV-20 @enforcer
Feature: @better-effect/no-ambient-clock

  Background:
    Given the rule "@better-effect/no-ambient-clock" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" is imported from "@better-effect/core"

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: Date.now with a destructured context that lacks now adds the binding
    Given the source
      """ts
      op()(async ({ use }) => {
        const t = Date.now()
        return await use(save(t))
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:13 covering "Date.now()"
    And applying suggestion useNow gives
      """ts
      op()(async ({ use, now }) => {
        const t = now()
        return await use(save(t))
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: Date.now with now already destructured replaces only the call
    Given the source
      """ts
      op()(async ({ now }) => {
        return Date.now() - start
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:10 covering "Date.now()"
    And applying suggestion useNow gives
      """ts
      op()(async ({ now }) => {
        return now() - start
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: new Date without arguments reads the context clock
    Given the source
      """ts
      op()(async ({ now }) => {
        const d = new Date()
        return d
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:13 covering "new Date()"
    And applying suggestion useNow gives
      """ts
      op()(async ({ now }) => {
        const d = new Date(now())
        return d
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: new Date without parentheses is the same call
    Given the source
      """ts
      op()(async ({ now }) => {
        const d = new Date
        return d
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:13 covering "new Date"
    And applying suggestion useNow gives
      """ts
      op()(async ({ now }) => {
        const d = new Date(now())
        return d
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: Math.random with a whole context parameter uses a member call
    Given the source
      """ts
      op()(async (ctx) => {
        const jitter = Math.random() * 100
        return jitter
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:18 covering "Math.random()"
    And applying suggestion useRandom gives
      """ts
      op()(async (ctx) => {
        const jitter = ctx.random() * 100
        return jitter
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: Math.random with a context that lacks random adds the binding
    Given the source
      """ts
      op()(async ({ use, signal }) => {
        return pick(Math.random())
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:15 covering "Math.random()"
    And applying suggestion useRandom gives
      """ts
      op()(async ({ use, signal, random }) => {
        return pick(random())
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: an empty context pattern gets the member as its only property
    Given the source
      """ts
      op()(async ({}) => {
        return Date.now()
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:10 covering "Date.now()"
    And applying suggestion useNow gives
      """ts
      op()(async ({ now }) => {
        return now()
      })
      """

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: a call in a callback inside the op body uses the op context binding
    Given the source
      """ts
      op()(async ({ now }) => {
        return items.map((item) => ({ ...item, at: Date.now() }))
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:46 covering "Date.now()"
    And applying suggestion useNow gives
      """ts
      op()(async ({ now }) => {
        return items.map((item) => ({ ...item, at: now() }))
      })
      """

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: timers are reported without a suggestion
    Given the source
      """ts
      op()(async ({ use }) => {
        setTimeout(cleanup, 10)
        setInterval(tick, 1_000)
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:3 covering "setTimeout(cleanup, 10)"
    And it reports ambientClock at 3:3 covering "setInterval(tick, 1_000)"
    And the reports have no suggestions

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: an op body without a context parameter is reported without a suggestion
    Given the source
      """ts
      op()(async () => {
        return Date.now()
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:10 covering "Date.now()"
    And the report has no suggestions

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: a pattern with a rest element gets no suggestion
    Given the source
      """ts
      op()(async ({ use, ...rest }) => {
        return Date.now()
      })
      """
    When the rule runs
    Then it reports ambientClock at 2:10 covering "Date.now()"
    And the report has no suggestions

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: a local now that is not the context member blocks the suggestion
    Given the source
      """ts
      op()(async ({ use }) => {
        const now = computeBase()
        return Date.now() - now
      })
      """
    When the rule runs
    Then it reports ambientClock at 3:10 covering "Date.now()"
    And the report has no suggestions
    And replacing the call by "now()" would call the local value

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: an op nested in an op reports each call once
    Given the source
      """ts
      op()(async ({ use }) => {
        const inner = op()(async () => {
          return Math.random()
        })
        return await use(inner)
      })
      """
    When the rule runs
    Then it reports ambientClock at 3:12 covering "Math.random()"
    And there is exactly one report

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: conversions and code outside an op are valid
    Given the source
      """ts
      const stamp = Date.now()
      const parsed = new Date(iso)
      const epoch = new Date(0)
      const day = Date.UTC(2026, 10, 30)
      op()(async () => {
        const when = new Date(iso)
        const parsedAt = Date.parse(iso)
        return [when, parsedAt]
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: a local Date binding is not the global
    Given the source
      """ts
      op()(async () => {
        const Date = makeClock()
        return Date.now()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: the sources option limits the recognised sources
    Given the rule option { sources: ['Math.random'] }
    And the source
      """ts
      op()(async ({ use }) => {
        const t = Date.now()
        const r = Math.random()
        return [t, r]
      })
      """
    When the rule runs
    Then it reports ambientClock at 3:13 covering "Math.random()"
    And applying suggestion useRandom gives
      """ts
      op()(async ({ use, random }) => {
        const t = Date.now()
        const r = random()
        return [t, r]
      })
      """
    And the Date.now call on line 2 is not reported

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: an empty sources option disables the rule
    Given the rule option { sources: [] }
    And the source
      """ts
      op()(async ({ use }) => {
        return setTimeout(flush, 5)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { sources: ['Date.now', 'performance.now'] }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And { sources: 'Date.now' } and the unknown key { sourcesOnly: [] } are rejected the same way

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: applying the suggestion makes a second pass clean
    Given the source
      """ts
      op()(async ({ use }) => {
        return Date.now() + 1
      })
      """
    When the rule runs and suggestion useNow is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-ambient-clock @phase3 @catalogue:14 @DL-08
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      op()(async ({ use }) => {
        return Date.now() + 2
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports ambientClock at 2:10 covering "Date.now()" with the same message text
    And hosts that apply suggestions offer useNow with the same output
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noAmbientClockRule } from '../../src/rules/no-ambient-clock.ts';

// The rule never autofixes (`output: null`); the editor suggestions `useNow` and `useRandom` are asserted per
// report with the complete suggested output (the `suggestions` key is omitted when the feature says none is
// offered). The feature shows each source without imports (stated in the Background): every case prepends `HEAD`
// and the positions below are the feature's positions shifted by the head length. Each expected report names the
// text it covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only, so no
// typed table. The harness adds no idempotency case for suggestions, so the second-pass scenario is a valid case
// with the suggested output.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-ambient-clock';

const HEAD = [
  "import { op } from '@better-effect/core';",
  'declare function save(value: unknown): unknown;',
  'declare function pick(value: unknown): unknown;',
  'declare function computeBase(): number;',
  'declare function makeClock(): { now(): number };',
  'declare function cleanup(): void;',
  'declare function tick(): void;',
  'declare function flush(): void;',
  'declare const start: number;',
  'declare const iso: string;',
  'declare const items: readonly { id: number }[];',
];

/** One expected report: position, covered text, and the suggestion (id and suggested body) when one is offered. */
type Hit = readonly [
  line: number,
  column: number,
  covering: string,
  suggestion?: readonly [id: 'useNow' | 'useRandom', fixed: readonly string[]],
];

function reports(body: readonly string[], hits: readonly Hit[]): ExpectedReport[] {
  return hits.map(([line, column, covering, suggestion]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    const base = { messageId: 'ambientClock', line: HEAD.length + line, column };
    if (suggestion === undefined) return base;
    return {
      ...base,
      suggestions: [{ messageId: suggestion[0], output: lines(...HEAD, ...suggestion[1]) }],
    };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  options?: unknown[],
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    errors: reports(body, hits),
    output: null,
    ...(options === undefined ? {} : { options }),
  };
}

function valid1(name: string, body: readonly string[], options?: unknown[]): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    ...(options === undefined ? {} : { options }),
  };
}

const valid: ValidCase[] = [
  valid1('conversions and code outside an op are valid', [
    'const stamp = Date.now()',
    'const parsed = new Date(iso)',
    'const epoch = new Date(0)',
    'const day = Date.UTC(2026, 10, 30)',
    'op()(async () => {',
    '  const when = new Date(iso)',
    '  const parsedAt = Date.parse(iso)',
    '  return [when, parsedAt]',
    '})',
  ]),
  valid1('a local Date binding is not the global', [
    'op()(async () => {',
    '  const Date = makeClock()',
    '  return Date.now()',
    '})',
  ]),
  valid1(
    'an empty sources option disables the rule',
    ['op()(async ({ use }) => {', '  return setTimeout(flush, 5)', '})'],
    [{ sources: [] }],
  ),
  valid1('applying the suggestion makes a second pass clean', [
    'op()(async ({ use, now }) => {',
    '  return now() + 1',
    '})',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'Date.now with a destructured context that lacks now adds the binding',
    ['op()(async ({ use }) => {', '  const t = Date.now()', '  return await use(save(t))', '})'],
    [
      [
        2,
        13,
        'Date.now()',
        [
          'useNow',
          [
            'op()(async ({ use, now }) => {',
            '  const t = now()',
            '  return await use(save(t))',
            '})',
          ],
        ],
      ],
    ],
  ),
  invalid1(
    'Date.now with now already destructured replaces only the call',
    ['op()(async ({ now }) => {', '  return Date.now() - start', '})'],
    [
      [
        2,
        10,
        'Date.now()',
        ['useNow', ['op()(async ({ now }) => {', '  return now() - start', '})']],
      ],
    ],
  ),
  invalid1(
    'new Date without arguments reads the context clock',
    ['op()(async ({ now }) => {', '  const d = new Date()', '  return d', '})'],
    [
      [
        2,
        13,
        'new Date()',
        [
          'useNow',
          ['op()(async ({ now }) => {', '  const d = new Date(now())', '  return d', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'new Date without parentheses is the same call',
    ['op()(async ({ now }) => {', '  const d = new Date', '  return d', '})'],
    [
      [
        2,
        13,
        'new Date',
        [
          'useNow',
          ['op()(async ({ now }) => {', '  const d = new Date(now())', '  return d', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'Math.random with a whole context parameter uses a member call',
    ['op()(async (ctx) => {', '  const jitter = Math.random() * 100', '  return jitter', '})'],
    [
      [
        2,
        18,
        'Math.random()',
        [
          'useRandom',
          ['op()(async (ctx) => {', '  const jitter = ctx.random() * 100', '  return jitter', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'Math.random with a context that lacks random adds the binding',
    ['op()(async ({ use, signal }) => {', '  return pick(Math.random())', '})'],
    [
      [
        2,
        15,
        'Math.random()',
        [
          'useRandom',
          ['op()(async ({ use, signal, random }) => {', '  return pick(random())', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'an empty context pattern gets the member as its only property',
    ['op()(async ({}) => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()', ['useNow', ['op()(async ({ now }) => {', '  return now()', '})']]]],
  ),
  invalid1(
    'a call in a callback inside the op body uses the op context binding',
    [
      'op()(async ({ now }) => {',
      '  return items.map((item) => ({ ...item, at: Date.now() }))',
      '})',
    ],
    [
      [
        2,
        46,
        'Date.now()',
        [
          'useNow',
          [
            'op()(async ({ now }) => {',
            '  return items.map((item) => ({ ...item, at: now() }))',
            '})',
          ],
        ],
      ],
    ],
  ),
  invalid1(
    'timers are reported without a suggestion',
    ['op()(async ({ use }) => {', '  setTimeout(cleanup, 10)', '  setInterval(tick, 1_000)', '})'],
    [
      [2, 3, 'setTimeout(cleanup, 10)'],
      [3, 3, 'setInterval(tick, 1_000)'],
    ],
  ),
  invalid1(
    'an op body without a context parameter is reported without a suggestion',
    ['op()(async () => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()']],
  ),
  invalid1(
    'a pattern with a rest element gets no suggestion',
    ['op()(async ({ use, ...rest }) => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()']],
  ),
  invalid1(
    'a local now that is not the context member blocks the suggestion',
    ['op()(async ({ use }) => {', '  const now = computeBase()', '  return Date.now() - now', '})'],
    [[3, 10, 'Date.now()']],
  ),
  invalid1(
    'an op nested in an op reports each call once',
    [
      'op()(async ({ use }) => {',
      '  const inner = op()(async () => {',
      '    return Math.random()',
      '  })',
      '  return await use(inner)',
      '})',
    ],
    [[3, 12, 'Math.random()']],
  ),
  invalid1(
    'the sources option limits the recognised sources',
    [
      'op()(async ({ use }) => {',
      '  const t = Date.now()',
      '  const r = Math.random()',
      '  return [t, r]',
      '})',
    ],
    [
      [
        3,
        13,
        'Math.random()',
        [
          'useRandom',
          [
            'op()(async ({ use, random }) => {',
            '  const t = Date.now()',
            '  const r = random()',
            '  return [t, r]',
            '})',
          ],
        ],
      ],
    ],
    [{ sources: ['Math.random'] }],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['op()(async ({ use }) => {', '  return Date.now() + 2', '})'],
    [
      [
        2,
        10,
        'Date.now()',
        ['useNow', ['op()(async ({ use, now }) => {', '  return now() + 2', '})']],
      ],
    ],
  ),
];

runRuleCases(NAME, noAmbientClockRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-ambient-clock options', () => {
  it('[no-ambient-clock] accepts no option and a list of known sources', () => {
    expect(acceptsOptions(NAME, noAmbientClockRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: ['Math.random'] }])).toBe(true);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: [] }])).toBe(true);
  });
  it('[no-ambient-clock] rejects an unknown source, a string and an unknown key', () => {
    expect(
      acceptsOptions(NAME, noAmbientClockRule, [{ sources: ['Date.now', 'performance.now'] }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: 'Date.now' }])).toBe(false);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sourcesOnly: [] }])).toBe(false);
  });
});
