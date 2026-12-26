import { afterEach, describe, expect, it } from '@rstest/core';
import { callbackSignalLast } from '../../../../tools/scripts/lint-api/callback-signal-last.ts';
import { signalInOptions } from '../../../../tools/scripts/lint-api/signal-in-options.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const TIMEOUT = 60_000;

const methods = (count: number, result: string): string =>
  Array.from({ length: count }, (_, i) => `z${String(i)}<B>(o: B): ${result};`).join(' ');

const checked = (source: string) =>
  reportOk(
    createFixtureRoot({ demo: source }),
    [signalInOptions, callbackSignalLast],
    SOURCES,
  ).findings.map(({ rule, line, name, message }) => {
    return { rule, line, name, stopped: message.includes('the signal check stopped') };
  });

const short = (source: string) =>
  checked(source).map(({ rule, line, stopped }) => ({ rule, line, stopped }));

const stopsOf = (name: string) => [
  { rule: 'callback-signal-last', line: 2, name, stopped: true },
  { rule: 'signal-in-options', line: 2, name, stopped: true },
];

const pads = (count: number, item: (i: number) => string = (i) => `Pad<${String(i)}>`) =>
  `[${Array.from({ length: count }, (_, i) => item(i)).join(',')}]`;

const ALIASES =
  'type Pad<T> = [T]; type Pair<T> = [AbortSignal, T]; type List<T> = Pair<T>[]; type Rest<B> = [Rest<[B]>]; type Tree<B> = [Tree<[B]>, Tree<B[]>];';
const FINITE =
  'interface Deep<P, S extends readonly (readonly unknown[])[], A, N extends unknown[]> { next: N["length"] extends 3 ? { send(signal: S[0][0]): void } : Deep<P, S, A, [...N, 0]> }';
const GROWING = `interface Late<P, S extends readonly (readonly unknown[])[], A, N extends unknown[]> { ${methods(3, 'Late<P, S, [A, B], [...N, 0]>')} late: N["length"] extends 12 ? { send(signal: S[0][0]): void } : 0 }`;

const gate = (decl: string, name: string, padded: string, signal: string) =>
  `${ALIASES} ${decl}\nexport interface Gate<B> { late: ${name}<${padded}, ${signal}, B, []> }\n`;

const FOUND = [{ rule: 'signal-in-options', line: 1, stopped: false }];

describe('scratch: signal walk open check', () => {
  afterEach(removeFixtureRoots);

  it.each([
    [100, '[Pair<B>]'],
    [101, '[[AbortSignal, B]]'],
    [101, 'List<B>'],
    [101, 'readonly [readonly [AbortSignal, B]]'],
    [0, '[Pair<B>]'],
    [99, '[Pair<B>]'],
  ])(
    'finite %s %s',
    (count, signal) => {
      expect(short(gate(FINITE, 'Deep', pads(count), signal))).toStrictEqual(FOUND);
    },
    TIMEOUT,
  );

  it(
    'finite 101 copies of one pad',
    () => {
      const padded = pads(101, () => 'Pad<0>');
      expect(short(gate(FINITE, 'Deep', padded, '[Pair<B>]'))).toStrictEqual(FOUND);
    },
    TIMEOUT,
  );

  it.each(['[[AbortSignal, B]]', '[Pair<B>]', 'List<B>'])(
    'growing 101 %s',
    (signal) => {
      expect(checked(gate(GROWING, 'Late', pads(101), signal))).toStrictEqual(stopsOf('Gate'));
    },
    TIMEOUT,
  );

  it.each(['[[B]]', 'Rest<B>', 'Tree<B>'])(
    'open and silent %s',
    (signal) => {
      expect(checked(gate(GROWING, 'Late', pads(101), signal))).toStrictEqual([]);
    },
    TIMEOUT,
  );

  it.each(['[AbortSignal, B]', 'Pair2<B>'])(
    'tuple in slot zero %s',
    (argument) => {
      const source = `type Pair2<B> = [AbortSignal, B]; interface Late<S extends unknown[], A, N extends unknown[]> { ${methods(3, 'Late<S, [A, B], [...N, 0]>')} late: N['length'] extends 12 ? { send(signal: S[0]): void } : 0 }\nexport interface Gate<B> { readonly late: Late<${argument}, 0, []> }\n`;
      expect(checked(source)).toStrictEqual(stopsOf('Gate'));
    },
    TIMEOUT,
  );

  it(
    'open cycle of three interfaces',
    () => {
      const source = [
        `export interface One<A> { ${methods(13, 'Two<[A, B]>')} }`,
        `interface Two<A> { ${methods(13, 'Three<[A, B]>')} }`,
        `interface Three<A> { ${methods(13, 'One<[A, B]>')} }`,
      ].join('\n');
      expect(checked(source)).toStrictEqual([]);
    },
    TIMEOUT,
  );
});
