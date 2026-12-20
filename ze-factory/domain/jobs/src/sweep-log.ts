import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { LEASE_MS, SWEEP_LOG_WINDOW_MS } from '@better-effect/zf-model/internal/constants.ts';
import type { TrackerComment } from '@better-effect/zf-model/internal/documents.ts';
import { CheckFailed } from '@better-effect/zf-model/internal/errors.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import {
  parseEndLine,
  parseStartLine,
  startLine,
} from '@better-effect/zf-process-rules/internal/markers.ts';
import type {
  StartLineFields,
  StartSlot,
} from '@better-effect/zf-process-rules/internal/markers.ts';
import { isoOf } from '@better-effect/zf-model/internal/model.ts';
import type { DirectorState } from '@better-effect/zf-model/internal/model.ts';
import type { Log } from '@better-effect/zf-ports/internal/log.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import type { SlotReport } from '@better-effect/zf-sessions/internal/session-types.ts';
import type { SlotOwner, SlotPlan } from '@better-effect/zf-sessions/internal/slots.ts';
import { SETUP_FIX } from '@better-effect/zf-sessions/internal/slots.ts';
import type { StateCell } from '@better-effect/zf-state/internal/state-cell.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export const NAME_WINDOW_MS = SWEEP_LOG_WINDOW_MS;
export const SWEEP_LOG_CHECK = 'sweep-log';
export const MACHINE_CHECK = 'machine-name';
export const MACHINE_FIX = `${SETUP_FIX} with another machine name`;
export const SWEEP_LOG_FIX = 'ask a person to open the sweep log (label kind:sweep-log)';

export interface Taken {
  readonly slot: string;
  readonly login: string;
  readonly machine: string;
  readonly startId: string;
}
export interface SweepDeps {
  readonly tracker: TrackerPort;
  readonly book: StateCell;
  readonly clock: Clock;
  readonly log: Log;
}

const NO_MILLISECONDS: Readonly<RegExp> = Object.freeze(/\.\d{3}Z$/u);

export function isoStamp(time: number): string {
  return isoOf(time).replace(NO_MILLISECONDS, 'Z');
}

export function startLineOf(
  state: DirectorState,
  reports: readonly SlotReport[],
  now: number,
): string {
  const slots = reports.map((report): StartSlot => ({
    slot: report.slot,
    harness: report.harness,
    model: report.model,
    suffix: report.start === 'ready' || report.start === 'reused' ? '' : 'not-started',
  }));
  return startLine({
    at: isoStamp(now),
    startId: state.startId,
    login: state.login,
    machine: state.machine,
    prefix: state.prefix,
    slots,
  });
}

interface StartEntry {
  readonly index: number;
  readonly comment: TrackerComment;
  readonly line: StartLineFields;
}

function startsOf(comments: readonly TrackerComment[]): readonly StartEntry[] {
  return comments.flatMap((comment, index) => {
    const line = parseStartLine(comment.body);
    if (line?.login !== comment.author) return [];
    return [{ index, comment, line }];
  });
}

function isEnded(comments: readonly TrackerComment[], entry: StartEntry): boolean {
  return comments.some((comment, index) => {
    if (index <= entry.index || comment.author !== entry.comment.author) return false;
    return parseEndLine(comment.body)?.startId === entry.line.startId;
  });
}

function isSelf(line: StartLineFields, self: SlotOwner): boolean {
  return line.login === self.login && line.machine === self.machine;
}

export function takenNames(
  comments: readonly TrackerComment[],
  self: SlotOwner,
  now: number,
): readonly Taken[] {
  const recent = comments.filter(
    (comment) => Date.parse(comment.createdAt) >= now - NAME_WINDOW_MS,
  );
  return startsOf(recent)
    .filter((entry) => !isSelf(entry.line, self) && !isEnded(recent, entry))
    .flatMap((entry) =>
      entry.line.slots.map((slot) => ({
        slot: slot.slot,
        login: entry.line.login,
        machine: entry.line.machine,
        startId: entry.line.startId,
      })),
    );
}

export interface Own {
  readonly startId: string;
  readonly startCommentId: number | null;
}

function isLive(entry: StartEntry, now: number): boolean {
  return Date.parse(entry.comment.createdAt) >= now - LEASE_MS;
}

export function openStarts(
  comments: readonly TrackerComment[],
  self: SlotOwner,
  except: string,
  now: number,
): readonly StartLineFields[] {
  return startsOf(comments)
    .filter(
      (entry) =>
        isSelf(entry.line, self) &&
        entry.line.startId !== except &&
        !isEnded(comments, entry) &&
        !isLive(entry, now),
    )
    .map((entry) => entry.line);
}

export function machineClashes(
  comments: readonly TrackerComment[],
  input: {
    readonly self: SlotOwner;
    readonly own: Own;
    readonly names: ReadonlySet<string>;
    readonly now: number;
  },
): readonly StartLineFields[] {
  const { self, own, names, now } = input;
  return startsOf(comments)
    .filter(
      (entry) =>
        isSelf(entry.line, self) &&
        entry.line.startId !== own.startId &&
        entry.comment.id !== own.startCommentId &&
        !isEnded(comments, entry) &&
        isLive(entry, now) &&
        entry.line.slots.some((slot) => names.has(slot.slot)),
    )
    .map((entry) => entry.line);
}

function checkFailed(check: string, message: string, fix: string): CheckFailed {
  return new CheckFailed({ message, check, fix });
}

function clashMessage(self: SlotOwner, twins: readonly StartLineFields[]): string {
  const starts = twins.map(
    (twin) => `${twin.startId} (${twin.slots.map((slot) => slot.slot).join(', ')})`,
  );
  return `another machine uses the machine name ${self.machine}: ${starts.join('; ')}`;
}

function takenMessage(taken: readonly Taken[]): string {
  return taken
    .map(
      (each) => `${each.slot} is taken by ${each.login} on ${each.machine} (start ${each.startId})`,
    )
    .join('; ');
}

export function checkSlotNames(
  deps: SweepDeps,
  input: { readonly plans: readonly SlotPlan[]; readonly self: SlotOwner },
): Op<{ readonly log: number }, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('check-slot-names')(async (ctx) => {
    const found = await ctx.use(tried(deps.tracker.sweepLog()));
    if (!found.ok) {
      return ctx.fail(checkFailed(SWEEP_LOG_CHECK, 'the sweep log does not load', SWEEP_LOG_FIX));
    }
    if (found.value === undefined) {
      return ctx.fail(checkFailed(SWEEP_LOG_CHECK, 'no open sweep log', SWEEP_LOG_FIX));
    }
    const log = found.value.number;
    const now = deps.clock.now();
    const read = await ctx.use(tried(deps.tracker.comments(log, isoStamp(now - NAME_WINDOW_MS))));
    if (!read.ok) {
      return ctx.fail(checkFailed(SWEEP_LOG_CHECK, 'the sweep log does not load', SWEEP_LOG_FIX));
    }
    await ctx.use(
      deps.book.update((state) => ({ ...state, sweepLog: { ...state.sweepLog, issue: log } })),
    );
    const names = new Set(input.plans.map((plan) => plan.slot));
    const taken = takenNames(read.value, input.self, now).filter((each) => names.has(each.slot));
    if (taken.length > 0) {
      return ctx.fail(
        checkFailed('slot-taken', takenMessage(taken), `choose another prefix: ${SETUP_FIX}`),
      );
    }
    const state = deps.book.get();
    const own = { startId: state.startId, startCommentId: state.sweepLog.startCommentId };
    const twins = machineClashes(read.value, { self: input.self, own, names, now });
    if (twins.length > 0) {
      return ctx.fail(checkFailed(MACHINE_CHECK, clashMessage(input.self, twins), MACHINE_FIX));
    }
    return { log };
  });
}
