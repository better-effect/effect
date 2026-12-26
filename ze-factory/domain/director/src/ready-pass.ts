import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readyLines } from '@better-effect/zf-claims';
import type { AheadLine, CandidatePorts } from '@better-effect/zf-claims';
import { WORK_STATE_NAMES, attemptGit, messageOf, readOf } from '@better-effect/zf-model';
import type { ReadyBufferConfig, StateError, WorkState } from '@better-effect/zf-model';
import type { GitPort, IssueTrackerPort, Log } from '@better-effect/zf-ports';
import { newKit } from '@better-effect/zf-work-order';
import type { FillAsk, Filled, OrderKit } from '@better-effect/zf-work-order';
import { MAIN_REF } from '@better-effect/zf-worktrees';
import { say } from './ahead-pass.ts';
import { askBoard } from './board-read.ts';
import { orderSealed } from './order-seal.ts';
import { levelOf } from './ready-state.ts';
import type { ReadyEntry, ReadyMemory, ReadyReport } from './ready-state.ts';

const MS_PER_MINUTE = 60_000;
const REASON_LIMIT = 300;
export const READY_SLOT = 'ready';
export const READY_BOARD_EVERY_MS = 300_000;
export const READY_DRY_EVERY_MS = 60_000;
export const READY_SKIP_MS = 300_000;
const WANT_FACTOR = 2;
const REFRESH_PART = 0.5;

export interface ReadyPorts {
  readonly config: ReadyBufferConfig;
  readonly candidates: CandidatePorts;
  readonly git: GitPort;
  readonly tracker: Pick<IssueTrackerPort, 'newestQuestion'>;
  readonly questionQueue: number;
  readonly mainClone: string;
  readonly budgetLow: () => boolean;
  readonly breakerMs: number;
  readonly log: Log;
  readonly now: () => number;
  readonly runDir: string;
  readonly fill: (
    entry: Pick<ReadyEntry, 'issue' | 'flag'>,
    ask: FillAsk,
    kit: OrderKit,
  ) => Op<Filled, StateError>;
}

function stateOf(text: string): WorkState | undefined {
  return WORK_STATE_NAMES.find((name) => name === text);
}

export function maxAgeMsOf(config: ReadyBufferConfig): number {
  return config.maxAgeMinutes * MS_PER_MINUTE;
}

function drop(ports: ReadyPorts, memory: ReadyMemory, entry: ReadyEntry, why: string): void {
  entry.flag.aborted = true;
  if (memory.entries.get(entry.issue) === entry) memory.entries.delete(entry.issue);
  const { issue, state } = entry;
  say(ports, 'ready-dropped', { issue, state, why, level: levelOf(memory) });
}

function runsIssue(ports: ReadyPorts, issue: number): boolean {
  return ports.candidates.state.get().slots.some((slot) => slot.run?.issue === issue);
}

function waitsForRun(ports: ReadyPorts, entry: ReadyEntry): boolean {
  if (ports.config.keepForRun !== true) return false;
  return ports.candidates.state
    .get()
    .slots.some(
      ({ run }) => run?.issue === entry.issue && run.state === entry.state && !orderSealed(run),
    );
}

function openEntries(ports: ReadyPorts, memory: ReadyMemory): number {
  return [...memory.entries.values()].filter((entry) => !waitsForRun(ports, entry)).length;
}

function sweep(ports: ReadyPorts, memory: ReadyMemory): number {
  let dropped = 0;
  for (const entry of memory.entries.values()) {
    if (!runsIssue(ports, entry.issue) || waitsForRun(ports, entry)) continue;
    drop(ports, memory, entry, 'a slot runs the item');
    dropped += 1;
  }
  return dropped;
}

function heldBy(ports: ReadyPorts, memory: ReadyMemory, now: number): string | undefined {
  if (now < memory.heldUntil) return 'rate-limited';
  return ports.budgetLow() ? 'github-budget' : undefined;
}

function noteHeld(ports: ReadyPorts, memory: ReadyMemory, why: string | undefined): void {
  if (why !== undefined && memory.heldWhy !== why) {
    say(ports, 'ready-held', { why, level: levelOf(memory) });
  }
  memory.heldWhy = why;
}

function boardDue(ports: ReadyPorts, memory: ReadyMemory, now: number): boolean {
  const age = memory.boardAt === undefined ? Infinity : now - memory.boardAt;
  if (openEntries(ports, memory) >= ports.config.size) return age >= READY_BOARD_EVERY_MS;
  return !memory.dry || age >= READY_DRY_EVERY_MS;
}

function activeSkips(memory: ReadyMemory, now: number): ReadonlySet<number> {
  for (const [issue, until] of memory.skipUntil) {
    if (until <= now) memory.skipUntil.delete(issue);
  }
  return new Set(memory.skipUntil.keys());
}

function linesOf(
  ports: ReadyPorts,
  memory: ReadyMemory,
  now: number,
): Op<readonly AheadLine[] | undefined> {
  return op('ready-board-lines')(async (ctx) => {
    if (!boardDue(ports, memory, now)) return undefined;
    memory.boardAt = now;
    const asked = await ctx.use(askBoard(ports.candidates, now));
    if (asked.kind === 'failed') {
      if (asked.limited) memory.heldUntil = now + ports.breakerMs;
      say(ports, 'ready-board-failed', { reason: asked.reason });
      return undefined;
    }
    const { board, details } = asked.read;
    return ctx.use(
      readyLines(ports.candidates, {
        board,
        details,
        now,
        states: WORK_STATE_NAMES,
        want: ports.config.size * WANT_FACTOR,
        skip: activeSkips(memory, now),
      }),
    );
  });
}

function follow(ports: ReadyPorts, memory: ReadyMemory, lines: readonly AheadLine[]): number {
  let dropped = 0;
  for (const entry of memory.entries.values()) {
    const line = lines.find((each) => each.number === entry.issue && each.state === entry.state);
    if (line === undefined) {
      if (waitsForRun(ports, entry)) continue;
      drop(ports, memory, entry, 'left the list');
      dropped += 1;
    } else if (line.pull?.headSha !== entry.pull?.headSha) {
      entry.pull = line.pull;
      entry.filledAt = 0;
      stale(ports, memory, entry, 'the head of the PR moved');
    }
  }
  return dropped;
}

function stale(ports: ReadyPorts, memory: ReadyMemory, entry: ReadyEntry, why: string): void {
  const { issue, state } = entry;
  say(ports, 'ready-stale', { issue, state, why, level: levelOf(memory) });
}

function newEntries(
  ports: ReadyPorts,
  memory: ReadyMemory,
  lines: readonly AheadLine[],
  now: number,
): readonly ReadyEntry[] {
  const made: ReadyEntry[] = [];
  for (const line of lines) {
    const state = stateOf(line.state);
    if (openEntries(ports, memory) >= ports.config.size) break;
    if (state === undefined || memory.entries.has(line.number)) continue;
    if (runsIssue(ports, line.number)) continue;
    const entry: ReadyEntry = {
      issue: line.number,
      state,
      since: now,
      cells: {},
      flag: { aborted: false },
      pull: line.pull,
      main: undefined,
      filledAt: 0,
      filling: false,
      ready: false,
    };
    memory.entries.set(line.number, entry);
    made.push(entry);
  }
  memory.dry = openEntries(ports, memory) < ports.config.size;
  return made;
}

function toRefresh(
  ports: ReadyPorts,
  memory: ReadyMemory,
  input: { readonly main: string | undefined; readonly now: number },
): readonly ReadyEntry[] {
  const { main, now } = input;
  const old = maxAgeMsOf(ports.config) * REFRESH_PART;
  return [...memory.entries.values()].filter((entry) => {
    if (entry.filling || !entry.ready) return false;
    if (entry.main !== main) {
      stale(ports, memory, entry, 'main moved');
      return true;
    }
    return now - entry.filledAt >= old;
  });
}

function askOf(ports: ReadyPorts, entry: ReadyEntry): FillAsk {
  return {
    slot: READY_SLOT,
    runId: READY_SLOT,
    runDir: ports.runDir,
    issue: entry.issue,
    state: entry.state,
    pull: entry.pull?.number,
    snapshot: { claimRefs: [] },
  };
}

function leftForLater(ports: ReadyPorts, memory: ReadyMemory, entry: ReadyEntry): false {
  if (!entry.ready) drop(ports, memory, entry, 'the GitHub budget is low');
  return false;
}

function fillOne(
  ports: ReadyPorts,
  memory: ReadyMemory,
  entry: ReadyEntry,
  main: string | undefined,
): Op<boolean> {
  return op('ready-fill-one')(async (ctx) => {
    if (entry.flag.aborted || memory.entries.get(entry.issue) !== entry) return false;
    const fresh = !entry.ready;
    if (ports.budgetLow()) return leftForLater(ports, memory, entry);
    const from = ports.now();
    entry.filling = true;
    const kit = newKit(ports.now, maxAgeMsOf(ports.config) * REFRESH_PART, entry.cells);
    try {
      const done = await ctx.use(settle(ports.fill(entry, askOf(ports, entry), kit)));
      if (memory.entries.get(entry.issue) !== entry) return false;
      const filled: Filled =
        done.kind === 'ok'
          ? done.value
          : { kind: 'failed', why: messageOf(done).slice(0, REASON_LIMIT) };
      if (filled.kind !== 'filled') {
        if (ports.budgetLow()) return leftForLater(ports, memory, entry);
        const why = filled.kind === 'failed' ? filled.why : 'stopped';
        memory.skipUntil.set(entry.issue, ports.now() + READY_SKIP_MS);
        drop(ports, memory, entry, why);
        return false;
      }
      entry.ready = true;
      entry.main = main;
      entry.filledAt = from;
      if (fresh) {
        const { issue, state } = entry;
        const ms = ports.now() - from;
        say(ports, 'ready-made', { issue, state, ms, level: levelOf(memory) });
      }
      return true;
    } finally {
      entry.filling = false;
    }
  });
}

function askQuestion(ports: ReadyPorts, memory: ReadyMemory): Op<void> {
  return op('ready-ask-question')(async (ctx) => {
    if (memory.asked) return;
    const read = await ctx.use(readOf(ports.tracker.newestQuestion(ports.questionQueue)));
    memory.asked = read.ok;
  });
}

export function readyPass(
  ports: ReadyPorts,
  memory: ReadyMemory,
  now: number,
): Op<ReadyReport, StateError> {
  return op<{ errors: StateError }>('ready-pass')(async (ctx) => {
    let dropped = sweep(ports, memory);
    const none = { made: 0, refreshed: 0 };
    const held = heldBy(ports, memory, now);
    noteHeld(ports, memory, held);
    if (held !== undefined) return { ...none, dropped, level: levelOf(memory) };
    const read = await ctx.use(attemptGit(ports.git.revParse(MAIN_REF, ports.mainClone)));
    const main = read.ok ? read.value : undefined;
    const lines = await ctx.use(linesOf(ports, memory, now));
    if (lines !== undefined) dropped += follow(ports, memory, lines);
    const again = toRefresh(ports, memory, { main, now });
    const fresh = lines === undefined ? [] : newEntries(ports, memory, lines, now);
    const work = [...fresh, ...again].map((entry) => fillOne(ports, memory, entry, main));
    const { filled } = await ctx.use(
      all({
        filled: all(work, { concurrency: ports.config.parallel }),
        asked: askQuestion(ports, memory),
      }),
    );
    const made = filled.slice(0, fresh.length).filter(Boolean).length;
    const refreshed = filled.slice(fresh.length).filter(Boolean).length;
    return { made, refreshed, dropped, level: levelOf(memory) };
  });
}
