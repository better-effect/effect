import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimRef } from '@better-effect/tools-pick';
import { CLAIM_STEP, giveBackRef, markersOf, refIsIn, tried } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import type {
  Skip,
  StateError,
  TrackerComment,
  TrackerError,
  WorkState,
} from '@better-effect/zf-model';
import { withReadBack, leaseUntilOf, skipOf, RUN_FILES } from '@better-effect/zf-model';
import {
  claimLine,
  holderOf,
  newestOf,
  pausedRoundsOf,
  releasedLine,
} from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import type { StateCell } from '@better-effect/zf-state';
import { patchSlot } from '@better-effect/zf-state';
import type { Claimed } from './claim-types.ts';

export {
  CLAIM_STEP,
  giveBackRef,
  refAfterLoss,
  repairDependencyGap,
  dependsOnLine,
} from './claim-io.ts';
export type { ClaimPorts } from './claim-io.ts';
import { abandoned, begin, createClaimRef, readFresh, rejected } from './claim-start.ts';
import type { Fresh, Started, Verdict } from './claim-start.ts';
import { newestClaimOf, pausedVerdictOf, verdictOf } from './claim-verdict.ts';
import type { ClaimInput, ClaimResult } from './claim-io.ts';

export type { ClaimInput, ClaimResult } from './claim-io.ts';

export const POST_TRIES = 3;
const UNTRUSTED_WHY = 'the login of this runner reads as untrusted: add it to trustedLogins';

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

function commentsAfterPost(ports: ClaimPorts, issue: number): Op<readonly TrackerComment[]> {
  return op('claim-comments-after-post')(async (ctx) => {
    const read = await ctx.use(tried(ports, () => ports.tracker.comments(issue)));
    return read.ok ? read.value : [];
  });
}

function isOvertaken(
  comments: readonly TrackerComment[],
  own: { readonly runId: string; readonly id: number },
): boolean {
  if (!comments.some((comment) => comment.id === own.id)) return false;
  const newest = newestOf(markersOf(comments));
  return newest?.kind !== 'claim' || newest.run !== own.runId;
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
      return ctx.use(
        abandoned(ports, input, started, skipOf('unknown', 'the claim marker was refused')),
      );
    await ctx.use(recordClaimPost(ports.state, input.slot, posted.id));
    const assigned = await ctx.use(tried(ports, () => ports.tracker.assign(input.issue)));
    if (!assigned.ok) {
      ports.log.event({ slot: input.slot, runId: started.runId, event: 'assign-failed' });
    }
    const listed = await ctx.use(commentsAfterPost(ports, input.issue));
    if (listed.some((comment) => comment.id === posted.id && !comment.trusted)) {
      ports.log.event({
        slot: input.slot,
        runId: started.runId,
        event: 'own-marker-untrusted',
        detail: { issue: input.issue },
      });
      await ctx.use(tried(ports, () => ports.tracker.deleteComment(posted.id)));
      const back = await ctx.use(
        abandoned(ports, input, started, skipOf('unknown', UNTRUSTED_WHY)),
      );
      return back.kind === 'rejected' ? { kind: 'own-untrusted', why: UNTRUSTED_WHY } : back;
    }
    const overtaken = isOvertaken(listed, { runId: started.runId, id: posted.id });
    if (overtaken || (await ctx.use(readBack(ports, input, started, sha))) === 'lost') {
      return {
        kind: 'lost',
        runId: started.runId,
        why: 'another claim is newer after the read back',
      };
    }
    return { kind: 'claimed', claimed: claimedOf(input, started, posted.id, fresh, continues) };
  });
}

const TOOK_OVER = 'a newer claim took over';
const CHANGED = 'the item changed after the create';
const WAITS = 'waits for the owner';
const REFUSED: Readonly<Record<Exclude<Verdict, 'go'>, Skip & { readonly isOwnRef: boolean }>> =
  Object.freeze({
    stay: Object.freeze({ code: 'live-claim', why: TOOK_OVER, isOwnRef: false }),
    'stay-moved': Object.freeze({ code: 'stage-moved', why: TOOK_OVER, isOwnRef: false }),
    'stay-waits': Object.freeze({ code: 'wait-owner', why: WAITS, isOwnRef: false }),
    moved: Object.freeze({ code: 'stage-moved', why: CHANGED, isOwnRef: true }),
    held: Object.freeze({ code: 'live-claim', why: CHANGED, isOwnRef: true }),
    waits: Object.freeze({ code: 'wait-owner', why: WAITS, isOwnRef: true }),
  });

function checked(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  verdictFor: (fresh: Fresh) => Verdict,
): Op<Fresh | ClaimResult, StateError> {
  return op<{ errors: StateError }>('claim-checked')(async (ctx) => {
    const fresh = await ctx.use(readFresh(ports, input));
    if (!fresh.ok) {
      const unread = skipOf('unknown', 'the check after the create failed to read');
      return ctx.use(abandoned(ports, input, started, unread));
    }
    const verdict = verdictFor(fresh.value);
    if (verdict === 'go') return fresh.value;
    const { code, why, isOwnRef } = REFUSED[verdict];
    const skip = skipOf(code, why);
    return ctx.use((isOwnRef ? abandoned : rejected)(ports, input, started, skip));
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
    if (sha === undefined) {
      return ctx.use(rejected(ports, input, started, skipOf('unknown', 'no sha of main')));
    }
    const created = await ctx.use(createClaimRef(ports, started.ref, sha));
    if (created !== 'created') {
      if (created === 'ambiguous') {
        ports.log.event({
          slot: input.slot,
          event: 'ambiguous-create',
          detail: { ref: started.ref },
        });
        await ctx.use(ports.files.write(started.runDir, RUN_FILES.refCreated, ''));
        return { kind: 'pending', why: 'the claim ref create is unclear: recover resolves it' };
      }
      const code = created === 'exists' ? 'claim-ref' : 'unknown';
      return ctx.use(rejected(ports, input, started, skipOf(code, `claim ref ${created}`)));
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
    const kept = ports.state.get().slots.find((slot) => slot.slot === input.slot)
      ?.run?.pausedRounds;
    const paused =
      kept ?? pausedRoundsOf(markersOf(input.snapshot.issueComments), input.worker.agentId);
    const started = await ctx.use(begin(ports, input));
    await ctx.use(
      patchSlot(ports.state, input.slot, (slot) =>
        slot.run === null ? slot : { ...slot, run: { ...slot.run, pausedRounds: paused } },
      ),
    );
    const { old } = input;
    const found = await ctx.use(
      checked(ports, input, started, (fresh) => pausedVerdictOf(ports, { ...input, old }, fresh)),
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

function postReleasedOnce(
  ports: ClaimPorts,
  issue: number,
  line: string,
  run: string | undefined,
): Op<boolean> {
  const landed = (): Op<{ readonly id: number; readonly url: string } | undefined, TrackerError> =>
    op<{ errors: TrackerError }>('claim-released-read-back')(async (ctx) => {
      const read = await ctx.use(ports.tracker.comments(issue));
      return read.find((comment) => {
        const marker = markersOf([comment])[0];
        return (
          marker?.kind === 'released' && marker.reason === 'lease-expired' && marker.run === run
        );
      });
    });
  return op('claim-post-released-once')(async (ctx) => {
    const got = await ctx.use(
      tried(
        ports,
        () =>
          withReadBack(() => ports.tracker.postComment(issue, line), landed, {
            budgets: ports.retry,
            wait: ports.waitOf,
          }),
        false,
      ),
    );
    return got.ok;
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
    if (newest?.id !== input.expired.id || holderOf(markers, now, ports.leaseMs) !== undefined)
      return 'other-took';
    const line = releasedLine({
      stage: input.state,
      worker: input.expired.worker,
      leaseUntil: 'none',
      reason: 'lease-expired',
      run: input.expired.run,
    });
    const posted = await ctx.use(postReleasedOnce(ports, input.issue, line, input.expired.run));
    if (!posted) return 'unknown';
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
