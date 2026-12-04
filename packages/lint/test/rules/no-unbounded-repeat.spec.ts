import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnboundedRepeatRule } from '../../src/rules/no-unbounded-repeat.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. Dormant branch: `repeat` uses the documented module name `@better-effect/schedule`.
// Each expected report names the text it covers; `invalid1` checks that text at the position, so a wrong column
// fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unbounded-repeat';

const DECLS = [
  'declare const poll: unknown;',
  'declare const tick: unknown;',
  'declare const sync: unknown;',
  'declare const flush: unknown;',
  'declare const main: unknown;',
  'declare const heartbeat: unknown;',
  'declare const deps: unknown;',
  'declare const signal: AbortSignal;',
  'declare const controller: AbortController;',
  'declare const clock: unknown;',
  'declare const options: unknown;',
  'declare const base: object;',
  'declare const bounds: object;',
  'declare const times: number;',
];
const REPEAT = "import { repeat } from '@better-effect/schedule';";
const CORE = "import { run, op } from '@better-effect/core';";
const HEAD = [REPEAT, CORE, ...DECLS];

/** One expected report: position in the feature source and covered text. */
type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return { messageId: 'unboundedRepeat', line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('times, until or while bound the repeat', [
    'repeat(poll, { times: 5 })',
    'repeat(poll, { until: (v) => v.done })',
    'repeat(poll, { while: (v) => !v.done, delay: 500 })',
    "repeat(poll, { 'times': 3 })",
    'repeat(poll, { times })',
  ]),
  valid1('a bracketed bound key counts and an unreadable computed key is not inspected', [
    'declare const key: string;',
    "repeat(poll, { ['times']: 3 })",
    'repeat(poll, { [key]: 3 })',
  ]),
  valid1('a bracketed signal key, or an unreadable computed key, exempts the run', [
    'declare const key: string;',
    "run(repeat(poll), deps, { ['signal']: signal })",
    'run(repeat(poll), deps, { [key]: 1 })',
  ]),
  valid1('a signal stated in the run options ends the repeat', [
    'run(repeat(poll, { delay: 1_000 }), deps, { signal })',
    'run(repeat(poll), deps, { signal: controller.signal })',
  ]),
  valid1('run options that are not an object literal are given the benefit of the doubt', [
    'run(repeat(poll), deps, options)',
    'run(repeat(tick), deps, { ...base })',
  ]),
  valid1('options held in a variable or containing a spread are not inspected', [
    'repeat(poll, options)',
    'repeat(poll, { delay: 1_000, ...bounds })',
  ]),
  valid1(
    'a repeat function of another library is valid',
    ['repeat(poll)'],
    ["import { repeat } from 'some-lib';", CORE, ...DECLS],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a bracketed key that is not a bound does not bound the repeat',
    ["repeat(poll, { ['delay']: 5 })"],
    [[1, 1, "repeat(poll, { ['delay']: 5 })"]],
  ),
  invalid1(
    'repeat without options and with a delay only',
    ['const a = repeat(poll)', 'const b = repeat(poll, { delay: 1_000 })'],
    [
      [1, 11, 'repeat(poll)'],
      [2, 11, 'repeat(poll, { delay: 1_000 })'],
    ],
  ),
  invalid1(
    'run without a third argument or without a signal does not exempt',
    ['run(repeat(poll, { delay: 1_000 }), deps)', 'run(repeat(tick), deps, { clock })'],
    [
      [1, 5, 'repeat(poll, { delay: 1_000 })'],
      [2, 5, 'repeat(tick)'],
    ],
  ),
  invalid1(
    'a repeat that is not the first argument of run is not exempt',
    ['run(main, deps, { signal: repeat(poll) })'],
    [[1, 27, 'repeat(poll)']],
  ),
  invalid1(
    'a repeat inside an op body is not exempt, the outer signal is invisible',
    ['op()(async ({ use }) => {', '  await use(repeat(heartbeat, { delay: 5_000 }))', '})'],
    [[2, 13, 'repeat(heartbeat, { delay: 5_000 })']],
  ),
  invalid1(
    'repeat reached through an alias is followed',
    ['again(poll, { delay: 250 })'],
    [[1, 1, 'again(poll, { delay: 250 })']],
    ["import { repeat as again } from '@better-effect/schedule';", CORE, ...DECLS],
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['repeat(sync, { delay: 60_000 })'],
    [[1, 1, 'repeat(sync, { delay: 60_000 })']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['repeat(flush)'],
    [[1, 1, 'repeat(flush)']],
  ),
];

runRuleCases(NAME, noUnboundedRepeatRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unbounded-repeat options', () => {
  it('[no-unbounded-repeat] takes no options', () => {
    expect(acceptsOptions(NAME, noUnboundedRepeatRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnboundedRepeatRule, [{ max: 3 }])).toBe(false);
  });
});
