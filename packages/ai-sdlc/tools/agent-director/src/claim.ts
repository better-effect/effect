import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimRef } from '@better-effect/tools-pick';
import {
  CLAIM_STEP,
  byAge,
  giveBackRef,
  markersOf,
  refIsIn,
  stageLabelOf,
  tried,
} from './claim-io.ts';
import type { ClaimPorts, Got } from './claim-io.ts';
import type { ItemSnapshot, TrackerComment, IssueSnapshot } from './documents.ts';
import type { StateError } from './errors.ts';
import type { SlotWorker } from './eligibility.ts';
import { claimLine, holderOf, newestOf, releasedLine } from './markers.ts';
import type { ClaimMarker, ParsedMarker } from './markers.ts';
import { isoOf, leaseUntilOf, runIDOf, RUN_FILES } from './model.ts';
import type { Independence, RunRecord, WorkState } from './model.ts';
import { patchSlot } from './state-cell.ts';
import type { StateCell } from './state-cell.ts';
import type { Claimed } from './steps.ts';

export {
  CLAIM_STEP,
  giveBackRef,
  refAfterLoss,
  repairDependencyGap,
  dependsOnLine,
} from './claim-io.ts';
export type { ClaimPorts } from './claim-io.ts';

export const POST_TRIES = 3;

export interface ClaimInput {
  readonly slot: string;
  readonly worker: SlotWorker;
  readonly issue: number;
  readonly state: WorkState;
  readonly pull: number | undefined;
  readonly mode: 'fresh' | 'takeover';
  readonly seenClaimId: number | undefined;
  readonly independence: Independence | null;
  readonly snapshot: ItemSnapshot;
  readonly runId?: string;
}
export type ClaimResult =
  | { readonly kind: 'claimed'; readonly claimed: Claimed }
  | { readonly kind: 'rejected'; readonly why: string }
  | { readonly kind: 'pending'; readonly why: string }
  | { readonly kind: 'lost'; readonly runId: string; readonly why: string };

interface Started {
  readonly runId: string;
  readonly runDir: string;
  readonly ref: string;
}
interface Fresh {
  readonly issue: IssueSnapshot;
  readonly comments: readonly TrackerComment[];
  readonly headSha: string | undefined;
}
type Verdict = 'go' | 'stay' | 'give-back';

function intentRun(ports: ClaimPorts, input: ClaimInput, started: Started): RunRecord {
  const now = ports.clock.now();
  return {
    runId: started.runId,
    issue: input.issue,
    state: input.state,
    pull: input.pull ?? null,
    claimRef: started.ref,
    claimCommentId: null,
    leaseUntil: leaseUntilOf(now, ports.leaseMs),
    step: CLAIM_STEP,
    head: 'none',
    worktree: null,
    runDir: started.runDir,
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
    phaseAt: isoOf(now),
    blockedSince: null,
    screenHash: null,
    lastWorkingAt: null,
    unknownSince: null,
  };
}

function begin(ports: ClaimPorts, input: ClaimInput): Op<Started, StateError> {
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

function drop(ports: ClaimPorts, input: ClaimInput, started: Started): Op<void, StateError> {
  return op<{ errors: StateError }>('claim-drop')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, input.slot, (slot) => ({ ...slot, run: null, phase: 'free' })),
    );
    await ctx.use(ports.files.remove(started.runDir));
  });
}

function rejected(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  why: string,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-rejected')(async (ctx) => {
    await ctx.use(drop(ports, input, started));
    return { kind: 'rejected', why };
  });
}

function abandoned(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  why: string,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-abandoned')(async (ctx) => {
    const back = await ctx.use(giveBackRef(ports, started.ref));
    if (back === 'failed')
      return { kind: 'pending', why: `${why}; the ref could not be given back` };
    return ctx.use(rejected(ports, input, started, why));
  });
}

function createClaimRef(
  ports: ClaimPorts,
  ref: string,
  sha: string,
): Op<'created' | 'exists' | 'ambiguous' | 'failed'> {
  return op('claim-create-ref')(async (ctx) => {
    for (let attempt = 1; attempt <= ports.retry['ambiguous-write']; attempt += 1) {
      const got = await ctx.use(tried(ports, () => ports.tracker.createRef(ref, sha), false));
      if (got.ok) return got.value;
      if (got.error.class !== 'ambiguous-write') return 'failed';
      const refs = await ctx.use(tried(ports, () => ports.tracker.claimRefs()));
      if (!refs.ok || refIsIn(refs.value, ref)) return 'ambiguous';
    }
    return 'ambiguous';
  });
}

function readFresh(ports: ClaimPorts, input: ClaimInput): Op<Got<Fresh>> {
  return op('claim-read-fresh')(async (ctx) => {
    const issue = await ctx.use(tried(ports, () => ports.tracker.issue(input.issue)));
    if (!issue.ok) return issue;
    const comments = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
    if (!comments.ok) return comments;
    if (input.pull === undefined) {
      return {
        ok: true,
        value: { issue: issue.value, comments: comments.value, headSha: undefined },
      };
    }
    const pull = input.pull;
    const read = await ctx.use(tried(ports, () => ports.tracker.pull(pull)));
    if (!read.ok) return read;
    return {
      ok: true,
      value: { issue: issue.value, comments: comments.value, headSha: read.value.headSha },
    };
  });
}

function newestClaimOf(markers: readonly ParsedMarker[], state: string): ClaimMarker | undefined {
  return markers
    .filter((marker): marker is ClaimMarker => marker.kind === 'claim' && marker.stage === state)
    .toSorted(byAge)
    .at(-1);
}

function verdictOf(ports: ClaimPorts, input: ClaimInput, runID: string, fresh: Fresh): Verdict {
  const markers = markersOf(fresh.comments);
  if (input.mode === 'takeover') {
    const newest = newestClaimOf(markers, input.state);
    if (newest !== undefined && newest.id !== input.seenClaimId) return 'stay';
  }
  const labelled =
    fresh.issue.state === 'open' && fresh.issue.labels.includes(stageLabelOf(input.state));
  const holder = holderOf(markers, ports.clock.now());
  return labelled && (holder === undefined || holder.run === runID) ? 'go' : 'give-back';
}

function postClaim(
  ports: ClaimPorts,
  input: ClaimInput,
  runID: string,
  line: string,
): Op<
  | { readonly kind: 'posted'; readonly id: number }
  | { readonly kind: 'pending' }
  | { readonly kind: 'failed' }
> {
  return op('claim-post')(async (ctx) => {
    for (let attempt = 1; attempt <= POST_TRIES; attempt += 1) {
      const got = await ctx.use(
        tried(ports, () => ports.tracker.postComment(input.issue, line), false),
      );
      if (got.ok) return { kind: 'posted', id: got.value.id };
      if (got.error.class !== 'ambiguous-write') return { kind: 'failed' };
      const read = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
      if (!read.ok) return { kind: 'pending' };
      const found = markersOf(read.value).find(
        (marker) => marker.kind === 'claim' && marker.run === runID,
      );
      if (found !== undefined) return { kind: 'posted', id: found.id };
    }
    return { kind: 'pending' };
  });
}

function lineOf(
  ports: ClaimPorts,
  input: ClaimInput,
  runID: string,
  progress: { readonly step: string; readonly head: string | undefined },
): string {
  return claimLine({
    stage: input.state,
    worker: input.worker.agentId,
    model: input.worker.model,
    leaseUntil: leaseUntilOf(ports.clock.now(), ports.leaseMs),
    step: progress.step,
    head: progress.head,
    run: runID,
  });
}

export function recordClaimPost(
  state: StateCell,
  slotName: string,
  id: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('claim-record-post')(async (ctx) => {
    await ctx.use(
      state.update((current) => ({
        ...current,
        counters: { ...current.counters, runs: current.counters.runs + 1 },
        slots: current.slots.map((slot) =>
          slot.slot === slotName && slot.run !== null
            ? {
                ...slot,
                phase: 'claimed',
                runsDone: slot.runsDone + 1,
                run: { ...slot.run, claimCommentId: id },
              }
            : slot,
        ),
      })),
    );
  });
}

function readBack(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  sha: string | undefined,
): Op<'claimed' | 'lost'> {
  return op('claim-read-back')(async (ctx) => {
    const refs = await ctx.use(tried(ports, () => ports.tracker.claimRefs()));
    if (!refs.ok || refIsIn(refs.value, started.ref) || sha === undefined) return 'claimed';
    const owns = async (): Promise<boolean | undefined> => {
      const read = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
      if (!read.ok) return undefined;
      const newest = newestOf(markersOf(read.value));
      return newest?.kind === 'claim' && newest.run === started.runId;
    };
    const first = await owns();
    if (first !== true) return first === false ? 'lost' : 'claimed';
    const again = await ctx.use(
      tried(ports, () => ports.tracker.createRef(started.ref, sha), false),
    );
    if (!again.ok || again.value === 'created') return 'claimed';
    return (await owns()) === false ? 'lost' : 'claimed';
  });
}

function claimedOf(
  input: ClaimInput,
  started: Started,
  commentID: number,
  fresh: Fresh,
  continues: Claimed['continues'],
): Claimed {
  return {
    slot: input.slot,
    runId: started.runId,
    runDir: started.runDir,
    issue: input.issue,
    state: input.state,
    pull: input.pull,
    claimRef: started.ref,
    claimCommentId: commentID,
    snapshot: { ...input.snapshot, issue: fresh.issue, issueComments: fresh.comments },
    independence: input.independence,
    continues,
  };
}

function finishClaim(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  fresh: Fresh,
  progress: { readonly step: string; readonly head: string | undefined },
  continues: Claimed['continues'],
  sha: string | undefined,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-finish')(async (ctx) => {
    const line = lineOf(ports, input, started.runId, progress);
    const posted = await ctx.use(postClaim(ports, input, started.runId, line));
    if (posted.kind === 'pending')
      return { kind: 'pending', why: 'the claim marker is unverified' };
    if (posted.kind === 'failed')
      return ctx.use(abandoned(ports, input, started, 'the claim marker was refused'));
    await ctx.use(recordClaimPost(ports.state, input.slot, posted.id));
    const assigned = await ctx.use(tried(ports, () => ports.tracker.assign(input.issue)));
    if (!assigned.ok) {
      ports.log.event({ slot: input.slot, runId: started.runId, event: 'assign-failed' });
    }
    const back = await ctx.use(readBack(ports, input, started, sha));
    if (back === 'lost') {
      return {
        kind: 'lost',
        runId: started.runId,
        why: 'another claim is newer after the read back',
      };
    }
    return { kind: 'claimed', claimed: claimedOf(input, started, posted.id, fresh, continues) };
  });
}

function checked(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  verdictFor: (fresh: Fresh) => Verdict,
): Op<Fresh | ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-checked')(async (ctx) => {
    const fresh = await ctx.use(readFresh(ports, input));
    if (!fresh.ok)
      return ctx.use(abandoned(ports, input, started, 'the check after the create failed to read'));
    const verdict = verdictFor(fresh.value);
    if (verdict === 'go') return fresh.value;
    if (verdict === 'stay')
      return ctx.use(rejected(ports, input, started, 'a newer claim took over'));
    return ctx.use(abandoned(ports, input, started, 'the item changed after the create'));
  });
}

function isFresh(found: Fresh | ClaimResult): found is Fresh {
  return 'comments' in found;
}

export function claimItem(ports: ClaimPorts, input: ClaimInput): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-item')(async (ctx) => {
    const started = await ctx.use(begin(ports, input));
    const head = await ctx.use(settle(ports.git.remoteHead('main')));
    const sha = head.kind === 'ok' ? head.value : undefined;
    if (sha === undefined) return ctx.use(rejected(ports, input, started, 'no sha of main'));
    const created = await ctx.use(createClaimRef(ports, started.ref, sha));
    if (created !== 'created') {
      if (created === 'ambiguous') {
        ports.log.event({
          slot: input.slot,
          event: 'ambiguous-create',
          detail: { ref: started.ref },
        });
      }
      return ctx.use(rejected(ports, input, started, `claim ref ${created}`));
    }
    await ctx.use(ports.files.write(started.runDir, RUN_FILES.refCreated, ''));
    const found = await ctx.use(
      checked(ports, input, started, (fresh) => verdictOf(ports, input, started.runId, fresh)),
    );
    if (!isFresh(found)) return found;
    return ctx.use(
      finishClaim(
        ports,
        input,
        started,
        found,
        { step: CLAIM_STEP, head: found.headSha },
        undefined,
        sha,
      ),
    );
  });
}

export function continuePaused(
  ports: ClaimPorts,
  input: ClaimInput & { readonly old: ClaimMarker },
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-continue-paused')(async (ctx) => {
    const started = await ctx.use(begin(ports, input));
    const { old } = input;
    const found = await ctx.use(
      checked(ports, input, started, (fresh) => {
        const markers = markersOf(fresh.comments);
        const holder = holderOf(markers, ports.clock.now());
        const labelled =
          fresh.issue.state === 'open' && fresh.issue.labels.includes(stageLabelOf(input.state));
        return labelled && (holder === undefined || holder.id === old.id) ? 'go' : 'stay';
      }),
    );
    if (!isFresh(found)) return found;
    const sha = await ctx.use(settle(ports.git.remoteHead('main')));
    const progress = { step: old.step ?? CLAIM_STEP, head: old.head };
    const continues = { runId: old.run ?? 'none', step: progress.step, head: old.head ?? 'none' };
    return ctx.use(
      finishClaim(
        ports,
        input,
        started,
        found,
        progress,
        continues,
        sha.kind === 'ok' ? sha.value : undefined,
      ),
    );
  });
}

export function takeOverExpired(
  ports: ClaimPorts,
  input: ClaimInput & { readonly expired: ClaimMarker },
): Op<'go' | 'other-took' | 'unknown'> {
  return op('claim-take-over')(async (ctx) => {
    const read = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
    if (!read.ok) return 'unknown';
    const markers = markersOf(read.value);
    const newest = newestOf(markers);
    const now = ports.clock.now();
    if (newest?.id !== input.expired.id || holderOf(markers, now) !== undefined)
      return 'other-took';
    const line = releasedLine({
      stage: input.state,
      worker: input.expired.worker,
      leaseUntil: 'none',
      reason: 'lease-expired',
      run: input.expired.run,
    });
    const posted = await ctx.use(tried(ports, () => ports.tracker.postComment(input.issue, line)));
    if (!posted.ok) return 'unknown';
    const ref = claimRef(input.state, input.issue);
    const deleted = await ctx.use(tried(ports, () => ports.tracker.deleteRef(ref)));
    return deleted.ok ? 'go' : 'unknown';
  });
}

export function clearReleasedRef(
  ports: ClaimPorts,
  input: {
    readonly issue: number;
    readonly state: WorkState;
    readonly seenClaimId: number | undefined;
  },
): Op<'go' | 'newer-claim' | 'unknown'> {
  return op('claim-clear-released-ref')(async (ctx) => {
    const read = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
    if (!read.ok) return 'unknown';
    if (newestClaimOf(markersOf(read.value), input.state)?.id !== input.seenClaimId)
      return 'newer-claim';
    const back = await ctx.use(giveBackRef(ports, claimRef(input.state, input.issue)));
    return back === 'failed' ? 'unknown' : 'go';
  });
}
