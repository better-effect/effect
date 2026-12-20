import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { LEASE_MS, SWEEP_LOG_WINDOW_MS } from './constants.ts';
import type { TrackerComment } from './documents.ts';
import { CheckFailed, TrackerError } from './errors.ts';
import type { StateError } from './errors.ts';
import { endLine, parseEndLine, parseStartLine, startLine } from './markers.ts';
import type { StartLineFields, StartSlot } from './markers.ts';
import { isoOf } from './model.ts';
import type { DirectorState } from './model.ts';
import type { Log, TrackerPort } from './ports.ts';
import type { SlotPlan } from './slots.ts';
import { SETUP_FIX } from './slots.ts';
import type { StateCell } from './state-cell.ts';
import type { EndLineInput, EndLineResult, SlotReport } from './steps.ts';
import { tried } from './try-op.ts';

export const NAME_WINDOW_MS = SWEEP_LOG_WINDOW_MS;
export const SWEEP_LOG_CHECK = 'sweep-log';
export const MACHINE_CHECK = 'machine-name';
export const MACHINE_FIX = `${SETUP_FIX} with another machine name`;
export const SWEEP_LOG_FIX = 'ask a person to open the sweep log (label kind:sweep-log)';
export const END_NOT_POSTED = 'end-line-not-posted';

export interface Self {
  readonly login: string;
  readonly machine: string;
}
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

function isSelf(line: StartLineFields, self: Self): boolean {
  return line.login === self.login && line.machine === self.machine;
}

export function takenNames(
  comments: readonly TrackerComment[],
  self: Self,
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
  self: Self,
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
    readonly self: Self;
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

function clashMessage(self: Self, twins: readonly StartLineFields[]): string {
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
  input: { readonly plans: readonly SlotPlan[]; readonly self: Self },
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

function ownStart(
  comments: readonly TrackerComment[],
  state: DirectorState,
): TrackerComment | undefined {
  return comments.find(
    (comment) =>
      comment.author === state.login && parseStartLine(comment.body)?.startId === state.startId,
  );
}

function ownEnd(
  comments: readonly TrackerComment[],
  login: string,
  startID: string,
): TrackerComment | undefined {
  return comments.find(
    (comment) => comment.author === login && parseEndLine(comment.body)?.startId === startID,
  );
}

function failure(message: string): TrackerError {
  return new TrackerError({ message, class: 'unrecognized', status: undefined, write: false });
}

function crashLines(
  state: DirectorState,
  previous: DirectorState | undefined,
  comments: readonly TrackerComment[],
  now: number,
): readonly string[] {
  const self = { login: state.login, machine: state.machine };
  const lines: string[] = [];
  const base = {
    at: isoStamp(now),
    login: state.login,
    machine: state.machine,
    reason: 'crash',
  } as const;
  const old = previous;
  if (
    old !== undefined &&
    old.sweepLog.startCommentId !== null &&
    old.sweepLog.endCommentId === null &&
    old.startId !== state.startId &&
    ownEnd(comments, state.login, old.startId) === undefined
  ) {
    lines.push(
      endLine({
        ...base,
        startId: old.startId,
        runs: old.counters.runs,
        outcomes: new Map<string, number>(),
        liveClaims: old.slots.flatMap((slot) => (slot.run === null ? [] : [slot.run.issue])),
      }),
    );
  }
  for (const open of openStarts(comments, self, state.startId, now)) {
    if (open.startId === old?.startId) continue;
    lines.push(
      endLine({
        ...base,
        startId: open.startId,
        runs: 0,
        outcomes: new Map<string, number>(),
        liveClaims: 'unknown',
      }),
    );
  }
  return lines;
}

function postCrashLines(deps: SweepDeps, log: number, lines: readonly string[]): Op<void> {
  return op('post-crash-lines')(async (ctx) => {
    for (const line of lines) {
      const posted = await ctx.use(tried(deps.tracker.postComment(log, line)));
      if (!posted.ok) {
        deps.log.event({
          event: END_NOT_POSTED,
          detail: { line, why: posted.error.message },
        });
      }
    }
  });
}

function logOf(deps: SweepDeps): Op<number, TrackerError> {
  return op<{ errors: TrackerError }>('sweep-log-issue')(async (ctx) => {
    const known = deps.book.get().sweepLog.issue;
    if (known > 0) return known;
    const found = await ctx.use(deps.tracker.sweepLog());
    return found === undefined ? ctx.fail(failure('no open sweep log')) : found.number;
  });
}

export function postStartLine(
  deps: SweepDeps,
  input: {
    readonly reports: readonly SlotReport[];
    readonly previous: DirectorState | undefined;
    readonly liftHold: boolean;
  },
): Op<number, TrackerError | StateError> {
  return op<{ errors: TrackerError | StateError }>('post-start-line')(async (ctx) => {
    const state = deps.book.get();
    const log = await ctx.use(logOf(deps));
    const now = deps.clock.now();
    const since = isoStamp(Date.parse(state.startedAt) - NAME_WINDOW_MS);
    const comments = await ctx.use(deps.tracker.comments(log, since));
    await ctx.use(postCrashLines(deps, log, crashLines(state, input.previous, comments, now)));
    const done = ownStart(comments, state);
    let id = done?.id;
    if (id === undefined) {
      await ctx.use(
        deps.book.update((current) => ({
          ...current,
          sweepLog: { issue: log, startCommentId: null, endCommentId: null },
        })),
      );
      const line = startLineOf(state, input.reports, now);
      const posted = await ctx.use(tried(deps.tracker.postComment(log, line)));
      if (posted.ok) id = posted.value.id;
      else if (posted.error.class === 'ambiguous-write') {
        const again = await ctx.use(deps.tracker.comments(log, since));
        id = ownStart(again, state)?.id;
        if (id === undefined) return ctx.fail(posted.error);
      } else return ctx.fail(posted.error);
    }
    const commentID = id;
    await ctx.use(
      deps.book.update((current) => ({
        ...current,
        hold: input.liftHold ? null : current.hold,
        sweepLog: { ...current.sweepLog, issue: log, startCommentId: commentID },
      })),
    );
    return commentID;
  });
}

function printed(deps: SweepDeps, line: string): EndLineResult {
  deps.log.say(line);
  return { kind: 'refused', line };
}

export function postEndLine(deps: SweepDeps, input: EndLineInput): Op<EndLineResult, StateError> {
  return op<{ errors: StateError }>('post-end-line')(async (ctx) => {
    const state = deps.book.get();
    const { sweepLog } = state;
    if (sweepLog.endCommentId !== null) return { kind: 'posted', id: sweepLog.endCommentId };
    const line = endLine({
      at: isoStamp(deps.clock.now()),
      startId: state.startId,
      login: state.login,
      machine: state.machine,
      reason: input.reason,
      runs: state.counters.runs,
      outcomes: input.outcomes,
      liveClaims: input.liveClaims,
    });
    if (sweepLog.startCommentId === null) return printed(deps, line);
    const record = async (id: number): Promise<EndLineResult> => {
      await ctx.use(
        deps.book.update((current) => ({
          ...current,
          sweepLog: { ...current.sweepLog, endCommentId: id },
        })),
      );
      return { kind: 'posted', id };
    };
    const since = isoStamp(Date.parse(state.startedAt));
    const read = await ctx.use(tried(deps.tracker.comments(sweepLog.issue, since)));
    if (!read.ok) {
      deps.log.event({ event: END_NOT_POSTED, detail: { line, why: read.error.message } });
      return printed(deps, line);
    }
    const existing = ownEnd(read.value, state.login, state.startId);
    if (existing !== undefined) return record(existing.id);
    const posted = await ctx.use(tried(deps.tracker.postComment(sweepLog.issue, line)));
    if (posted.ok) return record(posted.value.id);
    deps.log.event({ event: END_NOT_POSTED, detail: { line, why: posted.error.message } });
    return printed(deps, line);
  });
}
