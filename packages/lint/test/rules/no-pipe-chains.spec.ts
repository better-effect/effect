import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noPipeChainsRule } from '../../src/rules/no-pipe-chains.ts';

// The rule is syntax-subset and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import lines (stated in the Background); every case prepends them (`head`) and
// the positions below are the feature's positions shifted by the head length. No typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const EFFECT = ["import { Effect, flow, pipe } from 'effect';"];

function valid1(name: string, head: readonly string[], body: readonly string[]): ValidCase {
  return { name: `[no-pipe-chains] ${name}`, code: lines(...head, ...body) };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: ReadonlyArray<readonly [number, number]>,
): InvalidCase {
  return {
    name: `[no-pipe-chains] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([line, column]) => reportAt('pipeChain', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('a Node stream pipe is valid', EFFECT, [
    'readable.pipe(writable)',
    'source.pipe(transform).pipe(sink)',
  ]),
  valid1(
    'a pipe helper from another library is valid',
    ["import { pipe } from 'ramda';"],
    ['const v = pipe(1, add)'],
  ),
  valid1('a locally defined or shadowing pipe is valid', EFFECT, [
    'function compose(pipe: (n: number) => number) {',
    '  return pipe(1)',
    '}',
  ]),
  valid1(
    'plain steps with await are valid',
    ["import { op } from '@better-effect/core';"],
    [
      'op()(async ({ use }) => {',
      '  const user = await use(fetchUser(id))',
      '  const normal = normalise(user)',
      '  return normal',
      '})',
    ],
  ),
  valid1('a method pipe with an unrecognised receiver and unrelated arguments is valid', EFFECT, [
    'const s = stream.pipe(gzip(), encrypt(key))',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'pipe with an Effect pipe import',
    EFFECT,
    ['const retried = pipe(fetchUser(id), Effect.retry({ times: 3 }))'],
    [[1, 17]],
  ),
  invalid1(
    'flow builds a function chain',
    EFFECT,
    ['export const prepare = flow(parse, Effect.map(normalise))'],
    [[1, 24]],
  ),
  invalid1(
    'pipe imported from effect/Function under an alias',
    ["import { pipe as chain } from 'effect/Function';"],
    ['const v = chain(1, add)'],
    [[1, 11]],
  ),
  invalid1(
    'pipe reached through a namespace import',
    ["import * as F from 'effect/Function';"],
    ['const v = F.pipe(1, add)'],
    [[1, 11]],
  ),
  invalid1(
    'method pipe with an Effect receiver',
    EFFECT,
    ['const a = Effect.succeed(1).pipe(Effect.map(inc))'],
    [[1, 29]],
  ),
  invalid1(
    'method pipe on a local value whose argument is an Effect step',
    EFFECT,
    ['const a = x.pipe(Effect.retry({ times: 2 }))'],
    [[1, 13]],
  ),
  invalid1(
    'method pipe with better-effect steps',
    ["import { map } from '@better-effect/core';"],
    ['const a = job.pipe(map((v) => v + 1))'],
    [[1, 15]],
  ),
  invalid1(
    'nested chains are reported one by one',
    EFFECT,
    ['const a = pipe(base, Effect.map((v) => pipe(v, inc)))'],
    [
      [1, 11],
      [1, 40],
    ],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    EFFECT,
    ['const a = pipe(x, Effect.map(inc))'],
    [[1, 11]],
  ),
];

runRuleCases(
  'no-pipe-chains',
  noPipeChainsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
