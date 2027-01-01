import { existsSync } from 'node:fs';
import path from 'node:path';
import { all, allSettled, op, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { REPO_ROOT, libraryPackages } from './support/libraries.ts';

const TOOLS_SPEC = 'tools/scripts/test/conformance/counts.spec.ts';
const UNBOUNDED = 'unbounded';

interface CountSite {
  readonly packageName: string;
  readonly exportName: string;
  readonly parameter: string;
  readonly provedIn: string;
}

const COUNT_SITES: readonly CountSite[] = Object.freeze([
  {
    packageName: 'cache',
    exportName: 'batch',
    parameter: 'maxBatch',
    provedIn: 'packages/cache/test/batch.spec.ts',
  },
  {
    packageName: 'cache',
    exportName: 'memo',
    parameter: 'capacity',
    provedIn: 'packages/cache/test/counts.spec.ts',
  },
  { packageName: 'core', exportName: 'all', parameter: 'concurrency', provedIn: TOOLS_SPEC },
  { packageName: 'core', exportName: 'allSettled', parameter: 'concurrency', provedIn: TOOLS_SPEC },
  {
    packageName: 'kernel',
    exportName: 'RunContext.attempt',
    parameter: 'attempt',
    provedIn: TOOLS_SPEC,
  },
  {
    packageName: 'kernel',
    exportName: 'airlock',
    parameter: 'times',
    provedIn: 'packages/kernel/test/airlock-counts.spec.ts',
  },
  {
    packageName: 'schedule',
    exportName: 'breaker',
    parameter: 'failureThreshold',
    provedIn: 'packages/schedule/test/breaker-options.spec.ts',
  },
  {
    packageName: 'schedule',
    exportName: 'breaker',
    parameter: 'halfOpenTrials',
    provedIn: 'packages/schedule/test/breaker-options.spec.ts',
  },
  {
    packageName: 'schedule',
    exportName: 'retry',
    parameter: 'times',
    provedIn: 'packages/schedule/test/counts.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'channel',
    parameter: 'capacity',
    provedIn: 'packages/sync/test/channel.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'Channel.tryReceiveAll',
    parameter: 'max',
    provedIn: 'packages/sync/test/channel.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'semaphore',
    parameter: 'capacity',
    provedIn: 'packages/sync/test/semaphore.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'Semaphore.acquire',
    parameter: 'permits',
    provedIn: 'packages/sync/test/semaphore.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'Semaphore.resize',
    parameter: 'capacity',
    provedIn: 'packages/sync/test/semaphore.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'topic',
    parameter: 'capacity',
    provedIn: 'packages/sync/test/topic.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'topic',
    parameter: 'replay',
    provedIn: 'packages/sync/test/topic.spec.ts',
  },
  {
    packageName: 'sync',
    exportName: 'Subscription.tryReceiveAll',
    parameter: 'max',
    provedIn: 'packages/sync/test/topic.spec.ts',
  },
]);

const NO_COUNT_PACKAGES: readonly string[] = Object.freeze([
  'config',
  'schema',
  'sql-pg',
  'test',
  'tracing-channel',
  'wire',
]);

const BAD_COUNTS: readonly (readonly [string, unknown])[] = Object.freeze([
  ['0', 0],
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['2n', 2n],
]);

interface Probe {
  readonly target: Op<number>;
  readonly starts: () => number;
}

function probe(): Probe {
  let started = 0;
  const target = op('probe')(async () => {
    started += 1;
    await Promise.resolve();
    return 1;
  });
  return { target, starts: () => started };
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].find(isCount) ?? 0;

interface RunSite {
  readonly label: string;
  readonly parameter: string;
  readonly start: (target: Op<number>, count: unknown) => Promise<Result<unknown, never>>;
}

const RUN_SITES: readonly RunSite[] = Object.freeze([
  {
    label: 'all concurrency',
    parameter: 'concurrency',
    start: async (target, count) => run(all([target], { concurrency: asCount(count) })),
  },
  {
    label: 'allSettled concurrency',
    parameter: 'concurrency',
    start: async (target, count) => run(allSettled([target], { concurrency: asCount(count) })),
  },
  {
    label: 'RunContext attempt',
    parameter: 'attempt',
    start: async (target, count) => run(target, {}, { attempt: asCount(count) }),
  },
]);

const REFUSALS = RUN_SITES.flatMap((site) =>
  BAD_COUNTS.map(([name, count]) => [site, name, count] as const),
);

describe('[conformance] count and capacity bounds of the library packages', () => {
  it('[PC-042:1] [regression] every scope:lib package is classified once', () => {
    const counted = new Set(COUNT_SITES.map(({ packageName }) => packageName));
    expect([...counted].filter((name) => NO_COUNT_PACKAGES.includes(name))).toStrictEqual([]);
    expect([...counted, ...NO_COUNT_PACKAGES].toSorted()).toStrictEqual(libraryPackages(REPO_ROOT));
  });

  it('[PC-042:1] [regression] every count site names a spec file that exists', () => {
    const missing = COUNT_SITES.filter(
      ({ provedIn }) => !existsSync(path.join(REPO_ROOT, provedIn)),
    );
    expect(missing).toStrictEqual([]);
  });

  for (const [site, name, count] of REFUSALS) {
    it(`[PC-042:4] [regression] ${site.label} refuses ${name} and starts nothing`, async () => {
      const subject = probe();
      const outcome = await site.start(subject.target, count);
      const text = String(outcome.kind === 'defect' ? outcome.defect : outcome.kind);
      expect(text).toMatch(new RegExp(`^RangeError: .*${site.parameter}`, 'u'));
      expect(subject.starts()).toBe(0);
    });
  }

  for (const site of RUN_SITES) {
    it(`[PC-042:5] [regression] ${site.label} accepts 1 and starts the work`, async () => {
      const subject = probe();
      const outcome = await site.start(subject.target, 1);
      expect(outcome.kind).toBe('ok');
      expect(subject.starts()).toBe(1);
    });
  }

  it('[PC-042:5] [regression] both collections accept unbounded', async () => {
    for (const collect of [all, allSettled]) {
      const subject = probe();
      const outcome = await run(collect([subject.target], { concurrency: UNBOUNDED }));
      expect(outcome.kind).toBe('ok');
      expect(subject.starts()).toBe(1);
    }
  });
});
