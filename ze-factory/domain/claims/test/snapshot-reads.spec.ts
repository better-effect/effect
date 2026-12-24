import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { samplePull } from '@better-effect/zf-testkit';
import { readSnapshot } from '../src/candidate-snapshot.ts';
import type { SnapshotRead } from '../src/candidate-snapshot.ts';
import type { ClaimPorts } from '../src/claim-io.ts';
import { REFS_FRESH_MS, SNAPSHOT_FRESH_MS, tickReads } from '../src/tick-reads.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

function down(): TrackerError {
  return new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });
}

interface Meter {
  readonly ports: ClaimPorts;
  readonly peak: () => number;
  readonly calls: (name: string) => number;
}

function meter(r: CandidateRig, failing: readonly string[] = []): Meter {
  let inflight = 0;
  let peak = 0;
  const counts = new Map<string, number>();
  const slow = <A>(name: string, make: () => Op<A, TrackerError>): Op<A, TrackerError> =>
    op<{ errors: TrackerError }>(`slow-${name}`)(async (ctx) => {
      counts.set(name, (counts.get(name) ?? 0) + 1);
      inflight += 1;
      peak = Math.max(peak, inflight);
      await ctx.sleep(5);
      inflight -= 1;
      if (failing.includes(name)) return ctx.fail(down());
      return ctx.use(make());
    });
  const t = r.tracker;
  const tracker = {
    ...t,
    issue: (n: number) => slow('issue', () => t.issue(n)),
    comments: (n: number) => slow('comments', () => t.comments(n)),
    pull: (n: number) => slow('pull', () => t.pull(n)),
    pullComments: (n: number) => slow('pullComments', () => t.pullComments(n)),
    dependencies: (n: number) => slow('dependencies', () => t.dependencies(n)),
    claimRefs: () => slow('claimRefs', () => t.claimRefs()),
  };
  return {
    ports: { ...r.ports, tracker },
    peak: () => peak,
    calls: (name) => counts.get(name) ?? 0,
  };
}

async function snapshot(
  ports: ClaimPorts,
  input: { readonly issue: number; readonly pull: number | undefined },
): Promise<SnapshotRead> {
  const result = await readSnapshot(ports, input)({});
  if (result.kind !== 'ok') return panic(new Error(`snapshot did not return: ${result.kind}`));
  return result.value;
}

function rigOf(): CandidateRig {
  return candidateRig({
    numbers: [1, 2],
    issues: [redIssue(1), redIssue(2)],
    pulls: [samplePull(5)],
  });
}

describe('snapshot reads: unit tests generated from this BDD description: Given an item to read for a claim, When the snapshot is read, Then the independent reads run at the same time, the first failure in the fixed order names the read, and a read that another slot made in the same tick is used again for a short time, but a failed read is not kept', () => {
  it('[ADKR-01] the issue, comments, dependencies and claim refs are read at once (valid)', async () => {
    const m = meter(rigOf());
    const read = await snapshot(m.ports, { issue: 1, pull: undefined });
    expect(read.kind).toBe('ok');
    expect(m.peak()).toBe(4);
  });

  it('[ADKR-02] the two reads of a pull join the other reads, and the snapshot holds the pull (valid)', async () => {
    const m = meter(rigOf());
    const read = await snapshot(m.ports, { issue: 1, pull: 5 });
    expect(read.kind === 'ok' ? read.snapshot.pull?.number : undefined).toBe(5);
    expect(m.peak()).toBe(6);
    expect(m.calls('pull')).toBe(1);
    expect(m.calls('pullComments')).toBe(1);
  });

  it('[ADKR-03] when several reads fail the first one in the fixed order names the failure (invalid)', async () => {
    const m = meter(rigOf(), ['claimRefs', 'comments', 'issue']);
    const read = await snapshot(m.ports, { issue: 1, pull: undefined });
    expect(read.kind === 'failed' ? read.read : 'ok').toBe('issue');
    const only = meter(rigOf(), ['claimRefs', 'dependencies']);
    const next = await snapshot(only.ports, { issue: 1, pull: undefined });
    expect(next.kind === 'failed' ? next.read : 'ok').toBe('dependencies');
  });

  it('[ADKR-04] a failed pull read names pull and not the claim refs (exceptional)', async () => {
    const m = meter(rigOf(), ['pull', 'claimRefs']);
    const read = await snapshot(m.ports, { issue: 1, pull: 5 });
    expect(read.kind === 'failed' ? read.read : 'ok').toBe('pull');
  });

  it('[ADKR-05] two slots that read the same line in one tick read it once (valid)', async () => {
    const m = meter(rigOf());
    const reads = tickReads();
    const both = await Promise.all([
      reads.snapshot(m.ports, { issue: 1, pull: undefined })({}),
      reads.snapshot(m.ports, { issue: 1, pull: undefined })({}),
    ]);
    expect(both.map((each) => each.kind)).toStrictEqual(['ok', 'ok']);
    expect(m.calls('issue')).toBe(1);
  });

  it('[ADKR-06] the claim refs are listed once for all the lines of a tick (valid)', async () => {
    const m = meter(rigOf());
    const reads = tickReads();
    await Promise.all([
      reads.snapshot(m.ports, { issue: 1, pull: undefined })({}),
      reads.snapshot(m.ports, { issue: 2, pull: undefined })({}),
    ]);
    expect(m.calls('issue')).toBe(2);
    expect(m.calls('claimRefs')).toBe(1);
  });

  it('[ADKR-07] a snapshot older than the fresh time is read again, and so are the refs (exceptional)', async () => {
    const r = rigOf();
    const m = meter(r);
    const reads = tickReads();
    await reads.snapshot(m.ports, { issue: 1, pull: undefined })({});
    await r.clock.advance(Math.max(SNAPSHOT_FRESH_MS, REFS_FRESH_MS) + 1);
    await reads.snapshot(m.ports, { issue: 1, pull: undefined })({});
    expect(m.calls('issue')).toBe(2);
    expect(m.calls('claimRefs')).toBe(2);
  });

  it('[ADKR-10] holds is true for a line that was read a short time ago, and false for another line, another pull and after the fresh time (valid, invalid)', async () => {
    const r = rigOf();
    const reads = tickReads();
    await reads.snapshot(r.ports, { issue: 1, pull: undefined })({});
    expect(reads.holds(r.ports, { issue: 1, pull: undefined })).toBe(true);
    expect(reads.holds(r.ports, { issue: 2, pull: undefined })).toBe(false);
    expect(reads.holds(r.ports, { issue: 1, pull: 5 })).toBe(false);
    await r.clock.advance(SNAPSHOT_FRESH_MS);
    expect(reads.holds(r.ports, { issue: 1, pull: undefined })).toBe(false);
  });

  it('[ADKR-08] a failed read is not kept for the next slot (exceptional)', async () => {
    const r = rigOf();
    const failing = meter(r, ['issue']);
    const reads = tickReads();
    const first = await reads.snapshot(failing.ports, { issue: 1, pull: undefined })({});
    expect(first.kind === 'ok' ? first.value.kind : 'x').toBe('failed');
    const good = meter(r);
    const next = await reads.snapshot(good.ports, { issue: 1, pull: undefined })({});
    expect(next.kind === 'ok' ? next.value.kind : 'x').toBe('ok');
    expect(good.calls('issue')).toBe(1);
  });

  it('[ADKR-09] a failed refs list is listed again by the next line (exceptional)', async () => {
    const r = rigOf();
    const failing = meter(r, ['claimRefs']);
    const reads = tickReads();
    await reads.snapshot(failing.ports, { issue: 1, pull: undefined })({});
    const good = meter(r);
    const next = await reads.snapshot(good.ports, { issue: 2, pull: undefined })({});
    expect(next.kind === 'ok' ? next.value.kind : 'x').toBe('ok');
    expect(good.calls('claimRefs')).toBe(1);
  });
});

describe('the shared view of a snapshot read: unit tests generated from this BDD description: Given a tracker port that carries a shared view, When a pick line reads its snapshot, Then the issue, the comments, the dependencies and the pull reads go through the shared view, and a port with no view reads itself', () => {
  it('[SHR-05] the snapshot reads go through the shared view, and the claim refs stay on the port (valid)', async () => {
    const r = rigOf();
    const viewed = meter(r);
    const ports = { ...r.ports, tracker: { ...r.tracker, shared: viewed.ports.tracker } };
    const read = await snapshot(ports, { issue: 1, pull: 5 });
    expect(read.kind).toBe('ok');
    expect(
      ['issue', 'comments', 'dependencies', 'pull', 'pullComments'].map(viewed.calls),
    ).toStrictEqual([1, 1, 1, 1, 1]);
    expect(viewed.calls('claimRefs')).toBe(0);
  });

  it('[SHR-06] a shared view that lacks a method is not used (invalid)', async () => {
    const r = rigOf();
    const viewed = meter(r);
    const partial = { issue: viewed.ports.tracker.issue };
    const ports = { ...r.ports, tracker: { ...r.tracker, shared: partial } };
    const read = await snapshot(ports, { issue: 1, pull: undefined });
    expect(read.kind).toBe('ok');
    expect(viewed.calls('issue')).toBe(0);
  });

  it('[SHR-07] a failed read of the shared view names its read (exceptional)', async () => {
    const r = rigOf();
    const viewed = meter(r, ['comments']);
    const ports = { ...r.ports, tracker: { ...r.tracker, shared: viewed.ports.tracker } };
    const read = await snapshot(ports, { issue: 1, pull: undefined });
    expect(read.kind === 'failed' ? read.read : 'ok').toBe('comments');
  });
});
