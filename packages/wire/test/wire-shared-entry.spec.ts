import { orElse, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';
import type { Res } from './support/resources.ts';

type Transient = 'transient';

interface NeedsShared {
  readonly shared: Res;
}

function sharedMap(log: string[]) {
  const dependent =
    (name: string) =>
    ({ shared }: NeedsShared): NeedsShared => {
      log.push(`build ${name}`);
      return { shared };
    };
  return {
    shared: () => acquire(log, 'shared'),
    a: dependent('a'),
    b: dependent('b'),
    c: dependent('c'),
  };
}

function flakyResource(log: string[]) {
  const counter = { builds: 0 };
  const res = async (_deps: object, { fail }: FactoryContext<Transient>): Promise<Res> => {
    counter.builds += 1;
    if (counter.builds === 1) return fail('transient');
    return Promise.resolve(acquire(log, 'res'));
  };
  return { counter, res };
}

describe('wire/shared entry', () => {
  it('[B-Layer-coreconc02-03] [regression] an entry that three entries read is acquired once, shared, and released once at the end of the block', async () => {
    const log: string[] = [];
    const map = sharedMap(log);
    for (const factories of [map, { ...map, ...map }]) {
      log.length = 0;
      {
        await using app = wire(factories);
        const deps = assertOk(await run(app));
        for (const name of ['a', 'b', 'c'] as const) {
          expect(deps[name].shared).toBe(deps.shared);
        }
      }
      expect(log).toStrictEqual([
        'acquire shared',
        'build a',
        'build b',
        'build c',
        'release shared',
      ]);
    }
  });

  it('[B-LayerRef-coreconc02-01] [regression] a second use builds again after a typed failure, and the resource lives until the owner disposes the deps', async () => {
    const log: string[] = [];
    const { counter, res } = flakyResource(log);
    const app = wire({ res });
    const deps = assertOk(await run(orElse(app, () => app)));
    expect(counter.builds).toBe(2);
    expect(deps.res.live).toBe(true);
    expect(log).toStrictEqual(['acquire res']);
    await app[Symbol.asyncDispose]();
    expect(deps.res.live).toBe(false);
    expect(log).toStrictEqual(['acquire res', 'release res']);
  });

  it('[WSE-01] [regression] B-LayerRef-coreconc02-01: with keep the second use ends with the same failure and builds nothing', async () => {
    const log: string[] = [];
    const { counter, res } = flakyResource(log);
    const app = wire({ res }, { onBuildFailure: 'keep' });
    expect(assertFailure(await run(orElse(app, () => app)))).toBe('transient');
    expect(counter.builds).toBe(1);
    expect(log).toStrictEqual([]);
  });
});
