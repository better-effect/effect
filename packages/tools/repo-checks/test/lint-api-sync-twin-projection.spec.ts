import { afterEach, describe, expect, it } from '@rstest/core';
import {
  publicCallables,
  syncTwinNaming,
} from '../../../../tools/scripts/lint-api/sync-twin-naming.ts';
import { apiOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '../../../../tools/scripts/test/support/lint-api-root.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const PROJECTED = `type Pick1<T> = T extends { inner: infer I } ? I : never;
interface Peel<T> { value: Pick1<T> }
export declare const peel: Peel<{ inner: Peel<{ inner: { zSync(): void } }> }>;
`;

const TWO_MEMBERS_AND_INDEXED = `type Pick2<T> = T extends { a: { b: infer I } } ? I : never;
interface Dig<T> { value: Pick2<T> }
export declare const dig: Dig<{ a: { b: Dig<{ a: { b: { readSync(): void } } }> } }>;
interface Look<T extends { inner: unknown }> { value: T['inner'] }
export declare const look: Look<{ inner: Look<{ inner: { statSync(): void } }> }>;
`;

const RING = `type Pick1<T> = T extends { inner: infer I } ? I : never;
interface Peel<T> { value: Pick1<T>; endSync(): void }
interface One { inner: Peel<Two> }
interface Two { inner: Peel<Three> }
interface Three { inner: Peel<One> }
export declare const ring: Peel<One>;
`;

const NEW_TYPE_EACH_STEP = `type Wrap<T> = T extends { inner: infer I } ? Coil<{ inner: I[] }> : never;
interface Coil<T> { value: Wrap<T>; goSync(): void }
export declare const coil: Coil<{ inner: number }>;
`;

const GROWING_MEMBER = `type Pick1<T> = T extends { inner: infer I } ? I : never;
interface Peel<T> { value: Pick1<T>; endSync(): void }
interface Cell<T> { inner: Peel<Cell<T[]>> }
export declare const grow: Peel<Cell<number>>;
`;

function namesIn(source: string): readonly string[] {
  const api = apiOk(createFixtureRoot({ demo: source }), SOURCES);
  return publicCallables(api).map(({ name }) => name);
}

afterEach(removeFixtureRoots);

describe('sync-twin-naming projections into a type argument', () => {
  it('[SPJ-01] a projection into a member of a type argument is followed', () => {
    const api = apiOk(createFixtureRoot({ demo: PROJECTED }), SOURCES);
    expect(publicCallables(api).map(({ name }) => name)).toStrictEqual(['peel.value.value.zSync']);
    expect(syncTwinNaming.check(api).map(({ name, line }) => ({ name, line }))).toStrictEqual([
      { name: 'peel.value.value.zSync', line: 3 },
    ]);
  });

  it('[SPJ-02] a projection through two members and an indexed access are followed', () => {
    expect(namesIn(TWO_MEMBERS_AND_INDEXED)).toStrictEqual([
      'dig.value.value.readSync',
      'look.value.value.statSync',
    ]);
  });

  it('[SPJ-03] arguments that name each other in a ring are followed once around', () => {
    expect(namesIn(RING)).toStrictEqual([
      'ring.value.value.endSync',
      'ring.value.endSync',
      'ring.endSync',
    ]);
  });

  it('[SPJ-04] [regression] a projection that builds a new type on every step ends', () => {
    expect(namesIn(NEW_TYPE_EACH_STEP)).toStrictEqual(['coil.value.goSync', 'coil.goSync']);
  });

  it('[SPJ-05] [regression] a projection into a member that grows with its type parameter ends', () => {
    expect(namesIn(GROWING_MEMBER)).toStrictEqual(['grow.value.endSync', 'grow.endSync']);
  });
});
