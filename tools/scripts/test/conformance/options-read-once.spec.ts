import { existsSync } from 'node:fs';
import path from 'node:path';
import { all, allSettled, op, resource, run, timeout } from '@better-effect/core';
import { fakeClock } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { REPO_ROOT, libraryPackages } from './support/libraries.ts';

const TOOLS_SPEC = 'tools/scripts/test/conformance/options-read-once.spec.ts';

interface OptionSite {
  readonly packageName: string;
  readonly exportName: string;
  readonly field: string;
  readonly provedIn: string;
}

const OPTION_SITES: readonly OptionSite[] = Object.freeze([
  {
    packageName: 'cache',
    exportName: 'batch',
    field: 'key, maxBatch, window',
    provedIn: 'packages/cache/test/batch.spec.ts',
  },
  {
    packageName: 'cache',
    exportName: 'memo',
    field: 'key, capacity',
    provedIn: 'packages/cache/test/options-read-once.spec.ts',
  },
  { packageName: 'core', exportName: 'all', field: 'concurrency', provedIn: TOOLS_SPEC },
  { packageName: 'core', exportName: 'allSettled', field: 'concurrency', provedIn: TOOLS_SPEC },
  { packageName: 'core', exportName: 'resource', field: 'releaseDeadline', provedIn: TOOLS_SPEC },
  { packageName: 'core', exportName: 'timeout', field: 'orElse', provedIn: TOOLS_SPEC },
  {
    packageName: 'kernel',
    exportName: 'airlock',
    field: 'classify',
    provedIn: 'packages/kernel/test/options-read-once.spec.ts',
  },
  {
    packageName: 'kernel',
    exportName: 'fakeClock',
    field: 'now',
    provedIn: 'packages/kernel/test/options-read-once.spec.ts',
  },
  {
    packageName: 'kernel',
    exportName: 'runMain',
    field: 'deps, exitCode, exitTimeout, onShutdown, report, signals',
    provedIn: 'packages/kernel/test/run-main-options.spec.ts',
  },
  {
    packageName: 'kernel',
    exportName: 'scope',
    field: 'onExit',
    provedIn: 'packages/kernel/test/options-read-once.spec.ts',
  },
  {
    packageName: 'schedule',
    exportName: 'breaker',
    field: 'failureThreshold, open, halfOpenTrials, store, key',
    provedIn: 'packages/schedule/test/breaker-options.spec.ts',
  },
  {
    packageName: 'schedule',
    exportName: 'retry',
    field: 'retryOnError, retryIf, policy, delay',
    provedIn: 'packages/schedule/test/options-read-once.spec.ts',
  },
  {
    packageName: 'sql-pg',
    exportName: 'toDatabaseFailure',
    field: 'commitSent',
    provedIn: 'packages/sql-pg/test/classify.spec.ts',
  },
  {
    packageName: 'test',
    exportName: 'fakeClock',
    field: 'now',
    provedIn: 'packages/kernel/test/options-read-once.spec.ts',
  },
  {
    packageName: 'test',
    exportName: 'fakeIds',
    field: 'seed',
    provedIn: 'packages/test/test/fake-ids.spec.ts',
  },
  {
    packageName: 'test',
    exportName: 'fakeRandom',
    field: 'seed',
    provedIn: 'packages/test/test/fake-random.spec.ts',
  },
  {
    packageName: 'wire',
    exportName: 'wire',
    field: 'signal, onBuildFailure',
    provedIn: 'packages/wire/test/options-read-once.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'gate',
    field: 'startOpen',
    provedIn: 'packages/sync/test/gate.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'channel',
    field: 'overflow, handOff',
    provedIn: 'packages/sync/test/channel.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'taskMap',
    field: 'ifBusy, signal',
    provedIn: 'packages/sync/test/task-map.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'Semaphore.acquire',
    field: 'permits, signal',
    provedIn: 'packages/sync/test/semaphore.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'topic',
    field: 'overflow, replay',
    provedIn: 'packages/sync/test/topic.spec.ts',
  },
]);

const NO_OPTION_PACKAGES: readonly string[] = Object.freeze([
  'config',
  'schema',
  'tracing-channel',
]);

const quick = op('quick')(async () => {
  await Promise.resolve();
  return 1;
});

const slow = op('slow')(async (ctx) => {
  await ctx.sleep(60_000, { signal: ctx.signal });
  return 1;
});

describe('[conformance] an options object is read once at the call (PC-019)', () => {
  it('[PC-019:1] [regression] every scope:lib package is classified once', () => {
    const named = new Set(OPTION_SITES.map(({ packageName }) => packageName));
    expect([...named].filter((name) => NO_OPTION_PACKAGES.includes(name))).toEqual([]);
    expect([...named, ...NO_OPTION_PACKAGES].toSorted()).toEqual(libraryPackages(REPO_ROOT));
  });

  it('[PC-019:1] [regression] every option site names a spec file that exists', () => {
    const missing = OPTION_SITES.filter(
      ({ provedIn }) => !existsSync(path.join(REPO_ROOT, provedIn)),
    );
    expect(missing).toEqual([]);
  });

  it('[PC-019:2] all keeps the concurrency it was called with', async () => {
    const options = { concurrency: 2 };
    const target = all([quick, quick], options);
    Reflect.set(options, 'concurrency', -5);
    expect(await run(target)).toEqual({ kind: 'ok', value: [1, 1] });
  });

  it('[PC-019:2] allSettled keeps the concurrency it was called with', async () => {
    const options = { concurrency: 2 };
    const target = allSettled([quick, quick], options);
    Reflect.set(options, 'concurrency', -5);
    const outcome = await run(target);
    expect(outcome.kind).toBe('ok');
  });

  it('[PC-019:2] resource keeps the releaseDeadline it was called with', async () => {
    const options = { releaseDeadline: 1000 };
    const target = resource(quick, () => undefined, options);
    Reflect.set(options, 'releaseDeadline', Number.NaN);
    const outcome = await run(target);
    expect(outcome.kind).toBe('ok');
  });

  it('[PC-019:2] timeout keeps the orElse it was called with', async () => {
    const clock = fakeClock();
    const first = op('first')(async () => await Promise.resolve('first'));
    const second = op('second')(async () => await Promise.resolve('second'));
    const options = { orElse: () => first };
    const target = timeout(slow, 100, options);
    Reflect.set(options, 'orElse', () => second);
    const pending = run(target, {}, { clock });
    await clock.advance(100);
    expect(await pending).toEqual({ kind: 'ok', value: 'first' });
  });
});
