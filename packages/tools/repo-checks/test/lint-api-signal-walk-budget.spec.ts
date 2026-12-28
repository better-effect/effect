import { afterEach, describe, expect, it } from '@rstest/core';
import { callbackSignalLast } from '../../../../tools/scripts/lint-api/callback-signal-last.ts';
import { signalInOptions } from '../../../../tools/scripts/lint-api/signal-in-options.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const CHECK_TIMEOUT_MS = 60_000;
const STOPPED = 'the signal check stopped';

const methods = (count: number, result: string): string =>
  Array.from({ length: count }, (_, index) => `z${String(index)}<B>(o: B): ${result};`).join(' ');

const wide = (count: number): string =>
  `interface Flow<A> { ${methods(count, 'Flow<[A, B]>')} stop(signal: A): void }
export declare function create(): Flow<AbortSignal>;
`;

const lateType = (count: number, depth: number): string =>
  `interface Late<S, A, N extends unknown[]> { ${methods(count, 'Late<S, [A, B], [...N, 0]>')} late: N['length'] extends ${String(depth)} ? { send(signal: S): void } : 0 }
`;

const late = (count: number, depth: number): string =>
  `${lateType(count, depth)}export declare function create(): Late<AbortSignal, 0, []>;
`;

const DEEP = `interface Deep<T, N extends unknown[]> { next: N['length'] extends 3 ? { send(signal: T): void } : Deep<T, [...N, 0]> }
export declare function create(): Deep<AbortSignal, []>;
`;

const forwarded = (body: string): string =>
  `type Deep<S, A, N extends unknown[]> = ${body}; type Held<B> = Deep<AbortSignal, B, []>;
export interface Gate<B> { readonly late: Held<B[]> }
`;

const ENDS = "{ next: N['length'] extends 3 ? { send(signal: S): void } : Deep<S, A, [...N, 0]> }";
const GROWS = `{ ${methods(3, 'Deep<S, [A, B], [...N, 0]>')} late: N['length'] extends 12 ? { send(signal: S): void } : 0 }`;

const checked = (source: string) =>
  reportOk(
    createFixtureRoot({ demo: source }),
    [signalInOptions, callbackSignalLast],
    SOURCES,
  ).findings.map(({ rule, line, name, message }) => {
    return { rule, line, name, stopped: message.includes(STOPPED) };
  });

const stopsOf = (name: string) => [
  { rule: 'callback-signal-last', line: 2, name, stopped: true },
  { rule: 'signal-in-options', line: 2, name, stopped: true },
];

describe('lint-api signal walk budget', () => {
  afterEach(removeFixtureRoots);

  it(
    '[WB-01] a walk that stops before a deep signal reports the stop (exceptional)',
    () => {
      expect(checked(late(3, 12))).toStrictEqual(stopsOf('create'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[WB-02] a stop of one export hides no signal of the next export (invalid)',
    () => {
      const source = `${late(3, 12)}interface Port<T> { send(signal: T): void } export declare function open(): Port<AbortSignal>;\n`;
      expect(checked(source)).toStrictEqual([
        ...stopsOf('create'),
        { rule: 'signal-in-options', line: 3, name: 'open.send', stopped: false },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[regression][WB-03] a recursive type that ends reports its signal and no stop (invalid)',
    () => {
      const found = checked(DEEP);
      expect(found.map(({ rule, line, stopped }) => ({ rule, line, stopped }))).toStrictEqual([
        { rule: 'signal-in-options', line: 1, stopped: false },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[regression][WB-05] an exported growing type with no bound argument has no finding (valid)',
    () => {
      const source = `export interface Open<A> { ${methods(3, 'Open<[A, B]>')} stop(signal: A): void }\n`;
      expect(checked(source)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[WB-06] a stop below a reference that mixes a parameter and a signal is reported (exceptional)',
    () => {
      const source = `${lateType(3, 12)}export interface Gate<B> { readonly late: Late<AbortSignal, B, []> }\n`;
      expect(checked(source)).toStrictEqual(stopsOf('Gate'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[WB-07] a forwarding alias of a type that ends hides no signal (invalid)',
    () => {
      const found = checked(forwarded(ENDS));
      expect(found.map(({ rule, line, stopped }) => ({ rule, line, stopped }))).toStrictEqual([
        { rule: 'signal-in-options', line: 1, stopped: false },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[WB-08] a stop below a forwarding alias is reported (exceptional)',
    () => {
      expect(checked(forwarded(GROWS))).toStrictEqual(stopsOf('Gate'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[WB-04] a type with 25 self-growing generic methods ends and reports its signal once (exceptional)',
    () => {
      expect(checked(wide(25))).toStrictEqual([
        { rule: 'signal-in-options', line: 1, name: 'create.stop', stopped: false },
        ...stopsOf('create'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
