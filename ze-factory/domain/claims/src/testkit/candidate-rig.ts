import { op, settle } from '@better-effect/kernel';
import type { Board, GhFailure } from '@better-effect/tools-pick';
import type { BoardPull } from '@better-effect/zf-model';
import { createCandidateMemory } from '../candidates.ts';
import type { BoardSource, CandidateMemory, CandidatePorts } from '../candidates.ts';
import type { IssueSnapshot, DirectorState } from '@better-effect/zf-model';
import { limitsOf } from '@better-effect/zf-process-rules';
import { claimBody, comment, rig } from './claim-rig.ts';
import type { Rig, RigSeed } from './claim-rig.ts';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  SAMPLE_AGENT,
  SAMPLE_SLOT,
  sampleIssue,
  sampleSlot,
  sampleState,
  sampleVendorPolicy,
} from '@better-effect/zf-testkit';

export const OLD_ISO = '2026-12-17T10:00:00Z';
export const WIP_TEXT = '- `wip-plan`: 15. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';
export const COUNTED_TEXT = `${WIP_TEXT}- \`claim-parallel\`: 1. One slot after the other.\n- \`item-failure-window\`: An item with 2 failed runs within 24 hours is not claimed again.\n- \`item-escalation\`: 3 failed or expired runs of an item in one stage within 7 days.\n- \`review-rounds\`: 5. The review rounds.\n`;

export interface CandidateRig extends Rig {
  readonly core: FakeSessionHost;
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

function boardOf(
  r: Pick<Rig, 'tracker'>,
  numbers: readonly number[],
  now: number,
  pulls: readonly BoardPull[],
): Board {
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
            comments: r.tracker.commentsOf(n).length,
          },
        ];
  });
  return { issues, pulls, claimRefs: new Set(r.tracker.refs()), now };
}

export function sourceOf(
  r: Pick<Rig, 'tracker'>,
  numbers: () => readonly number[],
  reads: { count: number },
  failure: GhFailure | undefined,
  pulls: readonly BoardPull[] = [],
): BoardSource {
  return {
    board: (now) =>
      op<{ errors: GhFailure }>('test-board')(async (ctx) => {
        reads.count += 1;
        if (failure !== undefined) return ctx.fail(failure);
        return Promise.resolve({
          board: boardOf(r, numbers(), now, pulls),
          details: {
            comments: (n) =>
              op('test-comments')(async () =>
                Promise.resolve(
                  r.tracker.commentsOf(n).map((each) => ({
                    createdAt: each.createdAt,
                    body: each.body,
                    trusted: each.trusted,
                    updatedAt: each.updatedAt,
                  })),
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
  readonly boardPulls?: readonly BoardPull[];
}

export function candidateRig(seed: CandidateSeed = {}): CandidateRig {
  const state = seed.state ?? sampleState({ slots: [sampleSlot()] });
  const base = rig({ ...seed, issues: seed.issues ?? [redIssue(7)], state });
  const core = fakeSessionHost({
    agents: state.slots.map((slot) => ({
      name: slot.slot,
      address: slot.terminal?.address ?? 't1',
      kind: 'claude',
      status: seed.status ?? 'idle',
      turn: 0,
    })),
  });
  const memory = createCandidateMemory();
  const reads = { count: 0 };
  const finding: { at: number | undefined } = { at: undefined };
  const numbers = seed.numbers ?? [7];
  const text = seed.limitsText ?? COUNTED_TEXT;
  const ports: CandidatePorts = {
    ...base.ports,
    core,
    source: sourceOf(base, () => numbers, reads, seed.failure, seed.boardPulls),
    policy: sampleVendorPolicy(),
    limits: limitsOf(text).limits,
    limitsText: text,
    first: seed.first ?? [],
    once: seed.once ?? false,
    memory,
    startFinding: {
      at: () => finding.at,
      set: (at) => {
        finding.at = at;
      },
    },
  };
  return { ...base, core, memory, reads, ports };
}

export { SAMPLE_AGENT, SAMPLE_SLOT, claimBody, comment };
