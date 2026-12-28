import { afterEach, describe, expect, it } from '@rstest/core';
import { callbackSignalLast } from '../../../../tools/scripts/lint-api/callback-signal-last.ts';
import { signalInOptions } from '../../../../tools/scripts/lint-api/signal-in-options.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const methods = (count: number, result: string): string =>
  Array.from({ length: count }, (_, index) => `z${String(index)}<B>(o: B): ${result};`).join(' ');

const checked = (source: string) =>
  reportOk(
    createFixtureRoot({ demo: source }),
    [signalInOptions, callbackSignalLast],
    SOURCES,
  ).findings.map(({ rule, line, message }) =>
    [rule, String(line), String(message.includes('the signal check stopped'))].join(' '),
  );

const KINDS = ['interface', 'declare class'];
const WRAPS = ['| undefined', '& { readonly key: B }'];
const METHOD = 'send(signal: S): void';
const CALLBACK = 'send: (signal: S, n: number) => void';

const finite = (kind: string, member: string, fallback: string, alias: string): string =>
  `${kind} Deep<A extends unknown[], N extends unknown[] = [], S = ${fallback}> { next: N['length'] extends 3 ? (A['length'] extends 1 ? { ${member} } : 0) : Deep<A, [...N, 0], S> }; type G<B extends unknown[]> = ${alias};
export interface Gate<B> { readonly late: G<[B]> }
`;

const growing = (kind: string, fallback: string, wrap: string, ref: string): string =>
  `${kind} Deep<A, N extends unknown[] = [], S = ${fallback}> { ${methods(3, 'Deep<[A, B], [...N, 0], S>')} late: N['length'] extends 12 ? { send(signal: S): void } : 0 }; type G<B> = Deep<B> ${wrap};
export interface Gate<B> { readonly late: ${ref} }
`;

describe('scratch: omitted defaults of interfaces and classes', () => {
  afterEach(removeFixtureRoots);

  it('finite rows', () => {
    for (const kind of KINDS) {
      for (const wrap of [...WRAPS, '']) {
        for (const args of ['Deep<B, []>', 'Deep<B>']) {
          const alias = `${args} ${wrap}`;
          const row = `${kind} ${alias}`;
          expect([row, checked(finite(kind, METHOD, 'AbortSignal', alias))]).toStrictEqual([
            row,
            ['signal-in-options 1 false'],
          ]);
          expect([row, checked(finite(kind, CALLBACK, 'AbortSignal', alias))]).toStrictEqual([
            row,
            ['callback-signal-last 1 false'],
          ]);
          expect([row, checked(finite(kind, METHOD, 'number', alias))]).toStrictEqual([row, []]);
        }
      }
    }
  }, 120_000);

  it('growing rows', () => {
    for (const kind of KINDS) {
      for (const wrap of [...WRAPS, '']) {
        for (const ref of ['G<B>', 'G<B[]>']) {
          const row = `${kind} ${wrap} ${ref}`;
          expect([row, checked(growing(kind, 'AbortSignal', wrap, ref))]).toStrictEqual([
            row,
            ['callback-signal-last 2 true', 'signal-in-options 2 true'],
          ]);
          expect([row, checked(growing(kind, 'number', wrap, ref))]).toStrictEqual([row, []]);
        }
      }
    }
  }, 120_000);
});
