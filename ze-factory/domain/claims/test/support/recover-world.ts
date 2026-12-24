import { op } from '@better-effect/kernel';
import { claimLine } from '@better-effect/zf-process-rules';
import { isoOf } from '@better-effect/zf-model';
import type { AgentStatus, RunRecord, SlotPhase, SlotRecord } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_TIME,
  fakeSessionHost,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { RecoverPorts } from '../../src/recover.ts';
import type { Claimed } from '../../src/claim-types.ts';
import { comment, rig } from '../../src/testkit/claim-rig.ts';
import type { Rig } from '../../src/testkit/claim-rig.ts';

export const MIN = 60_000;
export const OLD_LEASE = '2026-12-18T10:10:00Z';
export const NEW_LEASE = '2026-12-18T10:30:00Z';

export function slotName(n: number): string {
  return `mbp-worker-${String(n)}`;
}

export function issueOf(n: number): number {
  return 6 + n;
}

export function claimIDOf(n: number): number {
  return 99 + n;
}

export function runIDOf(n: number): string {
  return n === 1 ? SAMPLE_RUN : SAMPLE_RUN.replace('mbp-worker-1', slotName(n));
}

export function slotWith(
  n: number,
  phase: SlotPhase,
  run: Partial<RunRecord> = {},
  patch: Partial<SlotRecord> = {},
): SlotRecord {
  return sampleSlot({
    slot: slotName(n),
    phase,
    run: sampleRun({
      runId: runIDOf(n),
      issue: issueOf(n),
      state: 'red',
      claimRef: `claim/red-${String(issueOf(n))}`,
      claimCommentId: claimIDOf(n),
      leaseUntil: OLD_LEASE,
      ...run,
    }),
    ...patch,
  });
}

export function ownClaimBody(n: number, leaseUntil = OLD_LEASE): string {
  return claimLine({
    stage: 'red',
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil,
    step: 'claim-an-item',
    head: undefined,
    run: runIDOf(n),
  });
}

export interface RecoverWorld {
  readonly r: Rig;
  readonly ports: RecoverPorts;
  readonly continued: Claimed[];
  readonly cleared: string[];
}

export function recoverWorld(input: {
  readonly slots: readonly SlotRecord[];
  readonly comments?: Readonly<Record<number, readonly ReturnType<typeof comment>[]>>;
  readonly agent?: AgentStatus;
}): RecoverWorld {
  const numbers = input.slots.map((_, at) => at + 1);
  const own = Object.fromEntries(
    numbers.map((n) => [issueOf(n), [comment(claimIDOf(n), isoOf(SAMPLE_TIME), ownClaimBody(n))]]),
  );
  const r = rig({
    state: sampleState({ slots: input.slots }),
    issues: numbers.map((n) => sampleIssue({ number: issueOf(n), labels: ['stage:red'] })),
    comments: { ...own, ...input.comments },
    refs: numbers.map((n) => `claim/red-${String(issueOf(n))}`),
  });
  const { agent } = input;
  const core = fakeSessionHost({
    agents:
      agent === undefined
        ? []
        : numbers.map((n) => ({
            name: slotName(n),
            address: 't1',
            kind: 'claude' as const,
            status: agent,
            turn: 0,
          })),
  });
  const continued: Claimed[] = [];
  const cleared: string[] = [];
  const ports: RecoverPorts = {
    ...r.ports,
    core,
    breakerMs: 5 * MIN,
    clear: (slot) =>
      op('fake-clear')(async () => {
        cleared.push(slot);
        return Promise.resolve('cleared');
      }),
    onContinue: (claimed) => {
      continued.push(claimed);
    },
  };
  return { r, ports, continued, cleared };
}

export function countOf(world: RecoverWorld, method: string): number {
  return world.r.tracker.calls.filter((call) => call.method === method).length;
}
