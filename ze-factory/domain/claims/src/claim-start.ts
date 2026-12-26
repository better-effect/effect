import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimRef } from '@better-effect/tools-pick';
import { CLAIM_STEP, giveBackRef, limitOf, refIsIn, tried } from './claim-io.ts';
import type { ClaimLimit, ClaimPorts, Got } from './claim-io.ts';
import type {
  TrackerComment,
  IssueSnapshot,
  PullSnapshot,
  Skip,
  StateError,
  RunRecord,
} from '@better-effect/zf-model';
import { freshTiming, isoOf, leaseUntilOf, runIDOf, RUN_FILES } from '@better-effect/zf-model';
import { freshItem } from '@better-effect/zf-ports';
import { patchSlot } from '@better-effect/zf-state';

import type { ClaimInput, ClaimResult } from './claim-io.ts';

export interface Started {
  readonly runId: string;
  readonly runDir: string;
  readonly ref: string;
}
export interface Fresh {
  readonly issue: IssueSnapshot;
  readonly comments: readonly TrackerComment[];
  readonly headSha: string | undefined;
}
export type Verdict = 'go' | 'stay' | 'stay-moved' | 'stay-waits' | 'moved' | 'held' | 'waits';

export interface BlankRun {
  readonly runId: string;
  readonly issue: number;
  readonly state: RunRecord['state'];
  readonly pull: number | null;
  readonly claimRef: string;
  readonly claimCommentId: number | null;
  readonly leaseUntil: string;
  readonly step: string;
  readonly head: string;
  readonly runDir: string;
  readonly now: number;
}

export function blankRun(input: BlankRun): RunRecord {
  return {
    runId: input.runId,
    issue: input.issue,
    state: input.state,
    pull: input.pull,
    claimRef: input.claimRef,
    claimCommentId: input.claimCommentId,
    leaseUntil: input.leaseUntil,
    step: input.step,
    head: input.head,
    worktree: null,
    runDir: input.runDir,
    entry: null,
    promptSentAt: null,
    promptAttempts: 0,
    rounds: 0,
    nudges: 0,
    gateRounds: 0,
    pausedRounds: 0,
    dialogAnswers: 0,
    lastActivityAt: null,
    outcome: null,
    effectsDone: 0,
    finish: { released: false, worktreeRemoved: false, tracePosted: false, cleared: false },
    cause: null,
    releaseReason: null,
    phaseAt: isoOf(input.now),
    blockedSince: null,
    screenHash: null,
    lastWorkingAt: null,
    unknownSince: null,
    timing: freshTiming(input.step, isoOf(input.now)),
  };
}

export function intentRun(ports: ClaimPorts, input: ClaimInput, started: Started): RunRecord {
  const now = ports.clock.now();
  return blankRun({
    runId: started.runId,
    issue: input.issue,
    state: input.state,
    pull: input.pull ?? null,
    claimRef: started.ref,
    claimCommentId: null,
    leaseUntil: leaseUntilOf(now, ports.leaseMs),
    step: CLAIM_STEP,
    head: 'none',
    runDir: started.runDir,
    now,
  });
}

export function begin(ports: ClaimPorts, input: ClaimInput): Op<Started, StateError> {
  return op<{ errors: StateError }>('claim-begin')(async (ctx) => {
    const runID = input.runId ?? runIDOf(input.worker.agentId, ports.clock.now());
    const runDir = await ctx.use(ports.files.make(runID));
    await ctx.use(ports.files.write(runDir, RUN_FILES.runId, `${runID}\n`));
    const started = { runId: runID, runDir, ref: claimRef(input.state, input.issue) };
    await ctx.use(
      patchSlot(ports.state, input.slot, (slot) => ({
        ...slot,
        run: intentRun(ports, input, started),
      })),
    );
    return started;
  });
}

export function drop(ports: ClaimPorts, input: ClaimInput, started: Started): Op<void, StateError> {
  return op<{ errors: StateError }>('claim-drop')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, input.slot, (slot) => ({ ...slot, run: null, phase: 'free' })),
    );
    await ctx.use(ports.files.remove(started.runDir));
  });
}

export function rejected(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  skip: Skip,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-rejected')(async (ctx) => {
    await ctx.use(drop(ports, input, started));
    return { kind: 'rejected', code: skip.code, why: skip.why };
  });
}

export function abandoned(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  skip: Skip,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-abandoned')(async (ctx) => {
    const back = await ctx.use(giveBackRef(ports, started.ref));
    if (back === 'failed') {
      return { kind: 'pending', why: `${skip.why}; the ref could not be given back` };
    }
    return ctx.use(rejected(ports, input, started, skip));
  });
}

export function createClaimRef(
  ports: ClaimPorts,
  ref: string,
  sha: string,
): Op<'created' | 'exists' | 'ambiguous' | { readonly limited: ClaimLimit | undefined }> {
  const after = ports.createsAfter ?? 1;
  return op('claim-create-ref')(async (ctx) => {
    for (let attempt = 1; attempt <= ports.retry['ambiguous-write']; attempt += 1) {
      const got = await ctx.use(
        tried(ports, () => ports.tracker.createRef(ref, sha, after), false),
      );
      if (got.ok) return got.value;
      if (got.error.class !== 'ambiguous-write') return { limited: limitOf(got.error) };
      const refs = await ctx.use(tried(ports, () => ports.tracker.claimRefs()));
      if (!refs.ok || refIsIn(refs.value, ref)) return 'ambiguous';
    }
    return 'ambiguous';
  });
}

export function readFresh(ports: ClaimPorts, input: ClaimInput): Op<Got<Fresh>> {
  return op('claim-read-fresh')(async (ctx) => {
    const { pull } = input;
    const read = await ctx.use(
      all({
        item: tried(ports, () => freshItem(ports.tracker, input.issue)),
        pull: pull === undefined ? noPull() : tried(ports, () => ports.tracker.pull(pull)),
      }),
    );
    if (!read.item.ok) return read.item;
    if (!read.pull.ok) return read.pull;
    return {
      ok: true,
      value: {
        issue: read.item.value.issue,
        comments: read.item.value.comments,
        headSha: read.pull.value?.headSha,
      },
    };
  });
}

function noPull(): Op<Got<PullSnapshot | undefined>> {
  return op('claim-no-pull')(async () => Promise.resolve({ ok: true, value: undefined } as const));
}
