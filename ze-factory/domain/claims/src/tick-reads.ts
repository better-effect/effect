import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readSnapshot } from './candidate-snapshot.ts';
import type { SnapshotRead } from './candidate-snapshot.ts';
import { tried } from './claim-io.ts';
import type { ClaimPorts, Got } from './claim-io.ts';

export const SNAPSHOT_FRESH_MS = 30_000;
export const REFS_FRESH_MS = 15_000;

export interface SnapshotKey {
  readonly issue: number;
  readonly pull: number | undefined;
}

function keyOf(input: SnapshotKey): string {
  return `${String(input.issue)}:${String(input.pull)}`;
}

export interface TickReads {
  readonly snapshot: (ports: ClaimPorts, input: SnapshotKey) => Op<SnapshotRead>;
  readonly holds: (ports: ClaimPorts, input: SnapshotKey) => boolean;
}

interface Kept<A> {
  readonly at: number;
  readonly read: Promise<A>;
}

export function tickReads(): TickReads {
  const snapshots = new Map<string, Kept<SnapshotRead>>();
  let refs: Kept<Got<readonly string[]>> | undefined;
  const refsOf = (ports: ClaimPorts): Op<Got<readonly string[]>> =>
    op('candidate-memo-refs')(async (ctx) => {
      const now = ports.clock.now();
      if (refs !== undefined && now - refs.at < REFS_FRESH_MS) return refs.read;
      const read = ctx.use(tried(ports, () => ports.tracker.claimRefs()));
      refs = { at: now, read };
      const got = await read;
      if (!got.ok && refs.read === read) refs = undefined;
      return got;
    });
  return {
    holds: (ports, input) => {
      const kept = snapshots.get(keyOf(input));
      return kept !== undefined && ports.clock.now() - kept.at < SNAPSHOT_FRESH_MS;
    },
    snapshot: (ports, input) =>
      op('candidate-memo-snapshot')(async (ctx) => {
        const key = keyOf(input);
        const now = ports.clock.now();
        const kept = snapshots.get(key);
        if (kept !== undefined && now - kept.at < SNAPSHOT_FRESH_MS) return kept.read;
        const read = ctx.use(readSnapshot(ports, input, refsOf));
        snapshots.set(key, { at: now, read });
        const done = await read;
        if (done.kind === 'failed' && snapshots.get(key)?.read === read) snapshots.delete(key);
        return done;
      }),
  };
}
