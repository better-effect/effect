import { all } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { beatInputOf, beatOnce } from './beat.ts';
import type { BeatInput } from './beat.ts';
import { giveBackRef, markersOf, tried } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import { recordClaimPost } from './claim.ts';
import type {
  FailureClass,
  StateError,
  Outcome,
  RunRecord,
  SlotRecord,
  WorkState,
} from '@better-effect/zf-model';
import { newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';
import { LEASE_MS, endedText, isoOf, RUN_FILES } from '@better-effect/zf-model';
import type { Agent, SessionHost } from '@better-effect/zf-session-host-contract';
import { patchSlot } from '@better-effect/zf-state';
import type { Claimed, RecoverAction } from './claim-types.ts';
import { sharedOf } from '@better-effect/zf-ports';

export type { RecoverAction } from './claim-types.ts';

export interface RecoverFacts {
  readonly markers: readonly ParsedMarker[];
  readonly readFailed: boolean;
  readonly isOutage?: boolean;
  readonly agent: Agent | undefined;
  readonly coreId: string | null;
  readonly resultExists: boolean;
  readonly refCreated: boolean;
  readonly now: number;
  readonly leaseMs?: number;
}

export interface RecoverPlan {
  readonly action: RecoverAction;
  readonly foundId?: number;
  readonly deleteRef?: boolean;
  readonly keepRef?: boolean;
  readonly lateBeat?: boolean;
  readonly record?: { readonly outcome: Outcome; readonly cause: string };
}

export interface PendingPorts extends ClaimPorts {
  readonly core: SessionHost;
}

export interface RecoverPorts extends PendingPorts {
  readonly breakerMs: number;
  readonly clear: (slot: string) => Op<unknown, StateError>;
  readonly onContinue: (claimed: Claimed) => void;
}

export const RECOVER_FACTS_WIDTH = 6;
export const RECOVER_WIDTH = 6;
export const REF_KEPT = 'claim-ref-kept';
const REF_KEPT_WHY = 'the own claim ref is not deleted yet';
const OVERTAKEN_WHY = 'a newer marker ended the own claim';
const OUTAGE_CLASSES: readonly FailureClass[] = Object.freeze([
  'outage',
  'rate-limited',
  'credentials-lost',
]);
const CONTINUING: readonly string[] = Object.freeze(['free', 'claimed', 'ordered']);

function ownClaim(markers: readonly ParsedMarker[], runID: string): ClaimMarker | undefined {
  return markers.find(
    (marker): marker is ClaimMarker => marker.kind === 'claim' && marker.run === runID,
  );
}

export function finishBeats(run: RunRecord): boolean {
  return run.outcome === null && !run.finish.released;
}

function unreadPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  const lapsed = facts.now - Date.parse(run.phaseAt) >= (facts.leaseMs ?? LEASE_MS);
  if (!lapsed) return { action: { kind: 'wait', slot: slot.slot, why: 'markers unread' } };
  return facts.refCreated && facts.isOutage === true
    ? { action: { kind: 'wait', slot: slot.slot, why: REF_KEPT_WHY }, keepRef: true }
    : { action: { kind: 'drop', slot: slot.slot, why: 'markers unread past the lease' } };
}

function pendingPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  if (facts.readFailed) return unreadPlan(slot, run, facts);
  const own = ownClaim(facts.markers, run.runId);
  if (own !== undefined) {
    return isOwned(facts.markers, run.runId)
      ? { action: { kind: 'continue', slot: slot.slot, phase: 'claimed' }, foundId: own.id }
      : { action: { kind: 'drop', slot: slot.slot, why: OVERTAKEN_WHY } };
  }
  const started = Date.parse(run.phaseAt);
  const newer = facts.markers.some(
    (marker) =>
      marker.kind === 'claim' &&
      marker.stage === run.state &&
      Date.parse(marker.createdAt) >= started,
  );
  if (facts.refCreated && !newer) {
    return {
      action: { kind: 'drop', slot: slot.slot, why: 'ref created, no marker: own ref deleted' },
      deleteRef: true,
    };
  }
  return { action: { kind: 'drop', slot: slot.slot, why: 'claim never posted' } };
}

function sessionAlive(slot: SlotRecord, facts: RecoverFacts): boolean {
  if (facts.resultExists) return true;
  if (facts.agent === undefined) return false;
  if (slot.terminal !== null && facts.agent.address !== slot.terminal.address) return false;
  if (facts.agent.status === 'working') return true;
  return slot.session.state === 'used' && slot.session.startedIn === facts.coreId;
}

function ownPlan(slot: SlotRecord, facts: RecoverFacts): RecoverPlan {
  if (CONTINUING.includes(slot.phase)) {
    const phase = slot.phase === 'ordered' ? 'ordered' : 'claimed';
    return { action: { kind: 'continue', slot: slot.slot, phase }, lateBeat: true };
  }
  if (sessionAlive(slot, facts)) {
    const phase = slot.phase === 'launched' ? 'launched' : 'running';
    return { action: { kind: 'continue', slot: slot.slot, phase }, lateBeat: true };
  }
  return {
    action: { kind: 'finish', slot: slot.slot, outcome: 'failed', cause: 'session-lost' },
    record: { outcome: 'failed', cause: 'session-lost' },
  };
}

function closingOf(
  markers: readonly ParsedMarker[],
  runID: string,
): Extract<ParsedMarker, { readonly kind: 'released' | 'trace' }> | undefined {
  return markers.find(
    (marker): marker is Extract<ParsedMarker, { readonly kind: 'released' | 'trace' }> =>
      (marker.kind === 'released' || marker.kind === 'trace') && marker.run === runID,
  );
}

function isOwned(markers: readonly ParsedMarker[], runID: string): boolean {
  const newest = newestOf(markers);
  return newest?.kind === 'claim' && newest.run === runID;
}

function lostPlan(slot: SlotRecord): RecoverPlan {
  return {
    action: {
      kind: 'finish',
      slot: slot.slot,
      outcome: 'ownership-lost',
      cause: 'ownership-lost',
    },
    record: { outcome: 'ownership-lost', cause: 'ownership-lost' },
  };
}

function finishingPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  const action: RecoverAction = {
    kind: 'finish',
    slot: slot.slot,
    outcome: undefined,
    cause: 'resume',
  };
  if (!finishBeats(run) || closingOf(facts.markers, run.runId) !== undefined) return { action };
  if (facts.readFailed || isOwned(facts.markers, run.runId)) return { action, lateBeat: true };
  return lostPlan(slot);
}

export function recoverPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  if (run.claimCommentId === null) return pendingPlan(slot, run, facts);
  if (slot.phase === 'finishing') return finishingPlan(slot, run, facts);
  if (facts.readFailed) return { action: { kind: 'wait', slot: slot.slot, why: 'markers unread' } };
  const closing = closingOf(facts.markers, run.runId);
  if (closing !== undefined) {
    const outcome = closing.kind === 'trace' ? closing.outcome : undefined;
    return { action: { kind: 'finish', slot: slot.slot, outcome, cause: 'already-closed' } };
  }
  return isOwned(facts.markers, run.runId) ? ownPlan(slot, facts) : lostPlan(slot);
}

export function recoverDecision(
  slot: SlotRecord,
  run: RunRecord,
  facts: RecoverFacts,
): RecoverAction {
  return recoverPlan(slot, run, facts).action;
}

function stateOf(run: RunRecord): WorkState {
  return run.state === 'job' ? 'plan' : run.state;
}

export function recoveredClaimed(slot: SlotRecord, run: RunRecord): Claimed {
  return {
    slot: slot.slot,
    runId: run.runId,
    runDir: run.runDir,
    issue: run.issue,
    state: stateOf(run),
    pull: run.pull ?? undefined,
    claimRef: run.claimRef,
    claimCommentId: run.claimCommentId ?? 0,
    snapshot: {
      issue: {
        number: run.issue,
        restId: 0,
        title: '',
        url: '',
        state: 'open',
        labels: [],
        body: '',
        createdAt: '',
        assignees: [],
      },
      issueComments: [],
      pull: undefined,
      pullComments: [],
      blockers: [],
      claimRefs: [],
      readAt: 0,
    },
    independence: null,
    continues: undefined,
  };
}

function factsOf(ports: PendingPorts, slot: SlotRecord, run: RunRecord): Op<RecoverFacts> {
  return op('recover-facts')(async (ctx) => {
    const read = await ctx.use(
      all({
        comments: tried(ports, () => sharedOf(ports.tracker).comments(run.issue)),
        agent: settle(ports.core.agent(slot.slot)),
        result: settle(ports.files.exists(run.runDir, RUN_FILES.result)),
        created: settle(ports.files.exists(run.runDir, RUN_FILES.refCreated)),
      }),
    );
    const { comments, agent, result, created } = read;
    return {
      markers: comments.ok ? markersOf(comments.value) : [],
      readFailed: !comments.ok,
      isOutage: !comments.ok && OUTAGE_CLASSES.includes(comments.error.class),
      agent: agent.kind === 'ok' ? agent.value : undefined,
      coreId: ports.state.get().coreId,
      resultExists: result.kind === 'ok' && result.value,
      refCreated: created.kind === 'ok' && created.value,
      now: ports.clock.now(),
      leaseMs: ports.leaseMs,
    };
  });
}

function keepRef(ports: PendingPorts, slot: SlotRecord, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('recover-keep-ref')(async (ctx) => {
    if (run.cause === REF_KEPT) return;
    ports.log.event({
      slot: slot.slot,
      runId: run.runId,
      event: REF_KEPT,
      detail: { ref: run.claimRef },
    });
    await ctx.use(
      patchSlot(ports.state, slot.slot, (record) =>
        record.run === null ? record : { ...record, run: { ...record.run, cause: REF_KEPT } },
      ),
    );
  });
}

export function keepsOnlyRef(run: RunRecord | null): boolean {
  return run?.claimCommentId === null && run.cause === REF_KEPT;
}

function applyDrop(
  ports: PendingPorts,
  slot: SlotRecord,
  run: RunRecord,
  deleteRef: boolean,
): Op<RecoverAction | undefined, StateError> {
  return op<{ errors: StateError }>('recover-drop')(async (ctx) => {
    if (deleteRef && (await ctx.use(giveBackRef(ports, run.claimRef))) === 'failed') {
      await ctx.use(keepRef(ports, slot, run));
      return { kind: 'wait', slot: slot.slot, why: REF_KEPT_WHY };
    }
    await ctx.use(
      patchSlot(ports.state, slot.slot, (record) => ({ ...record, run: null, phase: 'free' })),
    );
    if (run.worktree === null) {
      await ctx.use(ports.files.remove(run.runDir));
      return undefined;
    }
    const text = endedText(run.runId, isoOf(ports.clock.now()));
    await ctx.use(ports.files.write(run.runDir, RUN_FILES.ended, text));
    return undefined;
  });
}

export function beatInputFor(ports: RecoverPorts, slot: SlotRecord, run: RunRecord): BeatInput {
  const claimed = recoveredClaimed(slot, run);
  return beatInputOf({ ...ports, cell: ports.state }, claimed, () => undefined);
}

function lateBeat(
  ports: RecoverPorts,
  slot: SlotRecord,
  run: RunRecord,
): Op<'ok' | 'lost' | 'unknown'> {
  return op('recover-late-beat')(async (ctx) => {
    const beat = await ctx.use(beatOnce(beatInputFor(ports, slot, run)));
    if (beat.kind === 'lost') return 'lost';
    return beat.kind === 'beaten' ? 'ok' : 'unknown';
  });
}

export function markFinishing(
  ports: PendingPorts,
  slot: string,
  record: { readonly outcome: Outcome; readonly cause: string },
): Op<void, StateError> {
  return op<{ errors: StateError }>('recover-mark-finishing')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, slot, (current) =>
        current.run === null
          ? current
          : {
              ...current,
              phase: 'finishing',
              run: { ...current.run, outcome: record.outcome, cause: record.cause },
            },
      ),
    );
  });
}

export function afterContinue(ports: RecoverPorts, slot: SlotRecord): void {
  const current = ports.state.get().slots.find((each) => each.slot === slot.slot);
  const kept = current?.run;
  if (current !== undefined && kept !== null && kept !== undefined) {
    ports.onContinue(recoveredClaimed(current, kept));
  }
}

function lateBeatAction(
  ports: RecoverPorts,
  slot: SlotRecord,
  run: RunRecord,
): Op<RecoverAction | undefined, StateError> {
  return op<{ errors: StateError }>('recover-late-beat-action')(async (ctx) => {
    const beat = await ctx.use(lateBeat(ports, slot, run));
    if (beat === 'unknown') return { kind: 'wait', slot: slot.slot, why: 'ownership unknown' };
    if (beat === 'ok') return undefined;
    const record = { outcome: 'ownership-lost' as const, cause: 'ownership-lost' };
    await ctx.use(markFinishing(ports, slot.slot, record));
    return { kind: 'finish', slot: slot.slot, outcome: 'ownership-lost', cause: 'ownership-lost' };
  });
}

function refAndClaim(
  ports: PendingPorts,
  slot: SlotRecord,
  run: RunRecord,
  plan: RecoverPlan,
): Op<RecoverAction | undefined, StateError> {
  return op<{ errors: StateError }>('recover-ref-and-claim')(async (ctx) => {
    if (plan.action.kind === 'drop') {
      const kept = await ctx.use(applyDrop(ports, slot, run, plan.deleteRef === true));
      return kept ?? plan.action;
    }
    if (plan.keepRef === true) await ctx.use(keepRef(ports, slot, run));
    if (plan.foundId !== undefined) {
      await ctx.use(recordClaimPost(ports.state, slot.slot, plan.foundId));
    }
    return undefined;
  });
}

function beatenAction(
  ports: RecoverPorts,
  slot: SlotRecord,
  run: RunRecord,
  action: RecoverAction,
): Op<RecoverAction, StateError> {
  return op<{ errors: StateError }>('recover-beaten-action')(async (ctx) => {
    const changed = await ctx.use(lateBeatAction(ports, slot, run));
    if (changed === undefined) {
      afterContinue(ports, slot);
      return action;
    }
    return changed.kind === 'wait' && action.kind === 'finish' ? action : changed;
  });
}

function carryOut(
  ports: RecoverPorts,
  slot: SlotRecord,
  run: RunRecord,
  plan: RecoverPlan,
  held: boolean,
): Op<RecoverAction, StateError> {
  return op<{ errors: StateError }>('recover-carry-out')(async (ctx) => {
    const dropped = await ctx.use(refAndClaim(ports, slot, run, plan));
    if (dropped !== undefined) return dropped;
    if (plan.record !== undefined) await ctx.use(markFinishing(ports, slot.slot, plan.record));
    if (plan.lateBeat === true && !held) {
      return ctx.use(beatenAction(ports, slot, run, plan.action));
    }
    if (plan.lateBeat === true || plan.action.kind === 'continue') afterContinue(ports, slot);
    return plan.action;
  });
}

export function resolvePending(
  ports: PendingPorts,
  slot: SlotRecord,
): Op<RecoverAction, StateError> {
  return op<{ errors: StateError }>('recover-resolve-pending')(async (ctx) => {
    const run = slot.run;
    if (run === null) return { kind: 'wait', slot: slot.slot, why: 'no run' };
    const facts = await ctx.use(factsOf(ports, slot, run));
    const plan = pendingPlan(slot, run, facts);
    return (await ctx.use(refAndClaim(ports, slot, run, plan))) ?? plan.action;
  });
}

function factsOfAll(
  ports: PendingPorts,
  runs: readonly { readonly slot: SlotRecord; readonly run: RunRecord }[],
): Op<readonly RecoverFacts[]> {
  return all(
    runs.map((each) => factsOf(ports, each.slot, each.run)),
    { concurrency: RECOVER_FACTS_WIDTH },
  );
}

interface RecoverInput {
  readonly now: number;
  readonly held?: ReadonlySet<string>;
  readonly only?: ReadonlySet<string>;
}

function recoverSlot(
  ports: RecoverPorts,
  slot: SlotRecord,
  facts: RecoverFacts | undefined,
  input: RecoverInput,
): Op<RecoverAction | undefined, StateError> {
  return op<{ errors: StateError }>('recover-slot')(async (ctx) => {
    const { run } = slot;
    if (run === null) {
      if (slot.session.state !== 'used') return undefined;
      await ctx.use(ports.clear(slot.slot));
      return { kind: 'clear', slot: slot.slot };
    }
    if (facts === undefined) return undefined;
    const startedAt = ports.clock.now();
    const plan = recoverPlan(slot, run, { ...facts, now: input.now });
    const held = input.held?.has(slot.slot) === true;
    const action = await ctx.use(carryOut(ports, slot, run, plan, held));
    ports.log.event({
      slot: slot.slot,
      runId: run.runId,
      event: 'run-recovered',
      detail: { kind: action.kind, phase: slot.phase, held, ms: ports.clock.now() - startedAt },
    });
    return action;
  });
}

export function recoverAll(
  ports: RecoverPorts,
  input: RecoverInput,
): Op<readonly RecoverAction[], StateError> {
  return op<{ errors: StateError }>('recover-all')(async (ctx) => {
    const workers = ports.state
      .get()
      .slots.filter(
        (each) => each.role === 'worker' && (input.only === undefined || input.only.has(each.slot)),
      );
    const running = workers.flatMap((slot) => (slot.run === null ? [] : [{ slot, run: slot.run }]));
    const gathered = await ctx.use(factsOfAll(ports, running));
    const factsFor = new Map(running.map(({ slot }, at) => [slot.slot, gathered[at]]));
    const ended = await ctx.use(
      all(
        workers.map((slot) => settle(recoverSlot(ports, slot, factsFor.get(slot.slot), input))),
        { concurrency: RECOVER_WIDTH },
      ),
    );
    const actions: RecoverAction[] = [];
    for (const each of ended) {
      if (each.kind === 'failure') return ctx.fail(each.error);
      if (each.kind !== 'ok') return panic(causeOf(each));
      if (each.value !== undefined) actions.push(each.value);
    }
    return actions;
  });
}
