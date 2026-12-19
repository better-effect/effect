import { op, settle } from '@better-effect/kernel';
import type { Board, GhFailure } from '../../../pick/src/index.ts';
import { createCandidateMemory } from '../../../agent-director/src/candidates.ts';
import type {
  BoardSource,
  CandidateMemory,
  CandidatePorts,
} from '../../../agent-director/src/candidates.ts';
import type { IssueSnapshot } from '../../../agent-director/src/documents.ts';
import { limitsOf } from '../../../agent-director/src/limits.ts';
import type { DirectorState } from '../../../agent-director/src/model.ts';
import { claimBody, comment, rig } from './claim-rig.ts';
import type { Rig, RigSeed } from './claim-rig.ts';
import { fakeHerdr } from './fake-herdr.ts';
import type { FakeHerdr } from './fake-herdr.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_SLOT,
  sampleIssue,
  sampleSlot,
  sampleState,
  sampleVendorPolicy,
} from './fixtures.ts';

export const OLD_ISO = '2026-12-17T10:00:00Z';
export const WIP_TEXT = '- `wip-plan`: 15. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';

export interface CandidateRig extends Rig {
  readonly herdr: FakeHerdr;
  readonly memory: CandidateMemory;
  readonly reads: { count: number };
  readonly ports: CandidatePorts;
}

export function redIssue(number: number, labels: readonly string[] = ['stage:red']): IssueSnapshot {
  return sampleIssue({
    number,
    labels: [...labels],
    createdAt: OLD_ISO,
    title: `item ${String(number)}`,
  });
}

export function twoSlots(): DirectorState {
  return sampleState({
    slots: [sampleSlot(), sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' })],
  });
}

function boardOf(r: Pick<Rig, 'tracker'>, numbers: readonly number[], now: number): Board {
  const issues = numbers.flatMap((n) => {
    const found = r.tracker.issueOf(n);
    return found === undefined
      ? []
      : [
          {
            number: found.number,
            title: found.title,
            labels: found.labels,
            createdAt: found.createdAt,
            body: found.body,
            blockedBy: 0,
            blocking: 0,
          },
        ];
  });
  return { issues, pulls: [], claimRefs: new Set(r.tracker.refs()), now };
}

export function sourceOf(
  r: Pick<Rig, 'tracker'>,
  numbers: () => readonly number[],
  reads: { count: number },
  failure: GhFailure | undefined,
): BoardSource {
  return {
    board: (now) =>
      op<{ errors: GhFailure }>('test-board')(async (ctx) => {
        reads.count += 1;
        if (failure !== undefined) return ctx.fail(failure);
        return Promise.resolve({
          board: boardOf(r, numbers(), now),
          details: {
            comments: (n) =>
              op('test-comments')(async () =>
                Promise.resolve(
                  r.tracker
                    .commentsOf(n)
                    .map((each) => ({ createdAt: each.createdAt, body: each.body })),
                ),
              ),
            checksDone: () => op('test-checks')(async () => Promise.resolve(true)),
            blockers: (n) =>
              op('test-blockers')(async (inner) => {
                const read = await inner.use(settle(r.tracker.dependencies(n)));
                return read.kind === 'ok' ? read.value : [];
              }),
          },
        });
      }),
  };
}

export interface CandidateSeed extends RigSeed {
  readonly numbers?: readonly number[];
  readonly limitsText?: string;
  readonly first?: readonly number[];
  readonly once?: boolean;
  readonly failure?: GhFailure;
  readonly status?: 'idle' | 'working';
  readonly agents?: number;
}

export function candidateRig(seed: CandidateSeed = {}): CandidateRig {
  const state = seed.state ?? sampleState({ slots: [sampleSlot()] });
  const base = rig({ ...seed, issues: seed.issues ?? [redIssue(7)], state });
  const herdr = fakeHerdr({
    agents: state.slots.map((slot) => ({
      name: slot.slot,
      paneId: slot.herdr?.paneId ?? 'pane-1',
      kind: 'claude',
      status: seed.status ?? 'idle',
      sessionRef: 'session-1',
      completionSeq: undefined,
    })),
  });
  const memory = createCandidateMemory();
  const reads = { count: 0 };
  const numbers = seed.numbers ?? [7];
  const text = seed.limitsText ?? WIP_TEXT;
  const ports: CandidatePorts = {
    ...base.ports,
    herdr,
    source: sourceOf(base, () => numbers, reads, seed.failure),
    policy: sampleVendorPolicy(),
    limits: limitsOf(text).limits,
    limitsText: text,
    first: seed.first ?? [],
    once: seed.once ?? false,
    memory,
  };
  return { ...base, herdr, memory, reads, ports };
}

export { SAMPLE_AGENT, SAMPLE_SLOT, claimBody, comment };
