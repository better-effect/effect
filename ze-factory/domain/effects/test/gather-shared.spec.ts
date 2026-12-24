import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerError } from '@better-effect/zf-model';
import type { TrackerMethods } from '@better-effect/zf-ports';
import { samplePull } from '@better-effect/zf-testkit';
import { gather } from '../src/effect-gather.ts';
import { seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const PR = 7;
type ReadName = 'issue' | 'comments' | 'dependencies' | 'pull';

interface Viewed {
  readonly bench: Bench;
  readonly seen: string[];
}

function viewedBench(failing?: ReadName): Viewed {
  const bench = seedBench({ state: 'green', pulls: [samplePull(PR)], run: { pull: PR } });
  const seen: string[] = [];
  const t = bench.tracker;
  const marked = <A>(name: string, made: () => A): A => {
    seen.push(name);
    if (name === failing) t.failNext(failing, 'outage');
    return made();
  };
  const shared: TrackerMethods = {
    ...t,
    issue: (n) => marked('issue', () => t.issue(n)),
    comments: (n, since) => marked('comments', () => t.comments(n, since)),
    dependencies: (n) => marked('dependencies', () => t.dependencies(n)),
    pull: (n) => marked('pull', () => t.pull(n)),
  };
  const deps = { ...bench.deps, tracker: { ...bench.deps.tracker, shared } };
  return { bench: { ...bench, deps }, seen };
}

describe('the shared view of the effects gather: unit tests generated from this BDD description: Given a tracker port that carries a shared view, When the effects gather the snapshot of the item, Then the issue, the comments, the dependencies, the pull and the pull comments go through the shared view, and a failed shared read fails the gather', () => {
  it('[SHR-08] the gather reads the item and its pull through the shared view (valid)', async () => {
    const viewed = viewedBench();
    const outcome = await run(gather(viewed.bench.deps, viewed.bench.input));
    expect(outcome.kind).toBe('ok');
    expect([...new Set(viewed.seen)].toSorted()).toStrictEqual(
      ['comments', 'dependencies', 'issue', 'pull'].toSorted(),
    );
  });

  it('[SHR-09] a port with no shared view gathers from itself (valid)', async () => {
    const bench = seedBench({ state: 'green' });
    const outcome = await run(gather(bench.deps, bench.input));
    expect(outcome.kind).toBe('ok');
    expect(bench.tracker.calls.some((call) => call.method === 'issue')).toBe(true);
  });

  it('[SHR-10] a failed read of the shared view fails the gather (exceptional)', async () => {
    const viewed = viewedBench('dependencies');
    const outcome = await run(gather(viewed.bench.deps, viewed.bench.input));
    const error: TrackerError | undefined = outcome.kind === 'failure' ? outcome.error : undefined;
    expect(error?.class).toBe('outage');
  });
});
