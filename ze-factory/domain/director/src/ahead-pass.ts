import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { BOARD_LIMIT_MS, aheadLines } from '@better-effect/zf-claims';
import type { AheadLine, CandidatePorts } from '@better-effect/zf-claims';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { GhRateLimitError } from '@better-effect/tools-pick';
import { aheadMarkOf, dropAhead, makeAhead, scanAhead } from '@better-effect/zf-worktrees';
import type {
  AheadDeps,
  AheadFound,
  AheadMade,
  AheadNote,
  PrepareTimes,
} from '@better-effect/zf-worktrees';
import type { PrepareAheadConfig, SerialLock, StateError } from '@better-effect/zf-model';
import type { Exec, GitPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { isStateOf } from './ahead-state.ts';
import type { AheadEntry, AheadMemory, AheadReport } from './ahead-state.ts';

export { aheadPaths, newAheadMemory } from './ahead-state.ts';
export type { AheadEntry, AheadMemory, AheadReport } from './ahead-state.ts';

const MS_PER_MINUTE = 60_000;
const BYTES_PER_GB = 1_000_000_000;
const REASON_LIMIT = 300;
const MEMBERSHIP_FACTOR = 3;

export interface AdoptPorts {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly instance: string;
  readonly log: Log;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}
export interface AheadPorts extends AdoptPorts {
  readonly config: PrepareAheadConfig;
  readonly files: RunFiles;
  readonly execFor: (entry: AheadEntry) => Exec;
  readonly heavy: Pick<HeavyQueue, 'spare'>;
  readonly candidates: CandidatePorts;
  readonly login: () => string;
  readonly machine: () => string;
  readonly root: string;
  readonly mainClone: string;
  readonly nxCacheFolder: string;
  readonly times: PrepareTimes | undefined;
  readonly freeBytes: () => Op<number | undefined>;
  readonly runDirOf: (mark: string) => string;
  readonly breakerMs: number;
}

function ownerOf(ports: AheadPorts): string {
  return `${ports.login()}/${ports.machine()}/`;
}

function depsOf(ports: AheadPorts, entry: AheadEntry): AheadDeps {
  return {
    git: ports.git,
    lock: ports.lock,
    files: ports.files,
    exec: ports.execFor(entry),
  };
}

export function say(
  ports: Pick<AdoptPorts, 'log'>,
  event: string,
  detail: Record<string, string | number>,
): void {
  const cut: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(detail)) {
    cut[key] = typeof value === 'string' ? value.slice(0, REASON_LIMIT) : value;
  }
  ports.log.event({ event, detail: cut });
}

function runsIssue(ports: AheadPorts, issue: number): boolean {
  return ports.candidates.state.get().slots.some((slot) => slot.run?.issue === issue);
}

export function dropEntry(
  ports: AdoptPorts,
  memory: AheadMemory,
  entry: AheadEntry,
  why: string,
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('ahead-drop-entry')(async (ctx) => {
    memory.entries.delete(entry.issue);
    if (entry.path === undefined) return false;
    const dropped = await ctx.use(
      dropAhead(ports.git, ports.lock, {
        path: entry.path,
        mark: entry.mark,
        instance: ports.instance,
        ...(entry.branch === '' ? {} : { branch: entry.branch }),
        ...(entry.sha === undefined ? {} : { sha: entry.sha }),
      }),
    );
    if (dropped.kind === 'removed') {
      say(ports, 'ahead-dropped', { issue: entry.issue, path: entry.path, why });
      return true;
    }
    say(ports, 'ahead-kept', { issue: entry.issue, path: entry.path, why: dropped.reason });
    return false;
  });
}

function sinceOf(note: AheadNote | undefined, now: number): number {
  const at = note === undefined ? Number.NaN : Date.parse(note.at);
  return Number.isNaN(at) ? now : at;
}

function foundEntry(tree: AheadFound, now: number): AheadEntry {
  const { note } = tree;
  return {
    issue: note?.issue ?? 0,
    state: note !== undefined && isStateOf(note.state) ? note.state : 'red',
    branch: note?.branch ?? '',
    mark: tree.mark,
    since: sinceOf(note, now),
    status: 'ready',
    path: tree.path,
    sha: note?.sha,
    urgent: false,
    flag: { aborted: false },
  };
}

function scanOnce(ports: AheadPorts, memory: AheadMemory, now: number): Op<number, StateError> {
  return op<{ errors: StateError }>('ahead-scan-once')(async (ctx) => {
    if (memory.scanned) return 0;
    memory.scanned = true;
    const found = await ctx.use(
      scanAhead(ports.git, { root: ports.root, owner: ownerOf(ports), instance: ports.instance }),
    );
    let dropped = 0;
    for (const tree of found) {
      const entry = foundEntry(tree, now);
      if (tree.note === undefined) {
        dropped += (await ctx.use(dropEntry(ports, memory, entry, 'no note'))) ? 1 : 0;
      } else {
        memory.entries.set(entry.issue, entry);
      }
    }
    return dropped;
  });
}

function stale(ports: AheadPorts, entry: AheadEntry, now: number): string | undefined {
  if (now - entry.since > ports.config.maxAgeMinutes * MS_PER_MINUTE) return 'too old';
  return runsIssue(ports, entry.issue) ? 'a slot runs the item' : undefined;
}

function sweep(ports: AheadPorts, memory: AheadMemory, now: number): Op<number, StateError> {
  return op<{ errors: StateError }>('ahead-sweep')(async (ctx) => {
    let dropped = 0;
    for (const entry of memory.entries.values()) {
      if (entry.status !== 'ready') continue;
      const why = stale(ports, entry, now);
      if (why === undefined) continue;
      dropped += (await ctx.use(dropEntry(ports, memory, entry, why))) ? 1 : 0;
    }
    return dropped;
  });
}

function heldBy(ports: AheadPorts): Op<string | undefined> {
  return op('ahead-held-by')(async (ctx) => {
    if (ports.heavy.spare?.('prepare') !== true) return 'lane';
    const free = await ctx.use(ports.freeBytes());
    return free !== undefined && free < ports.config.minFreeGb * BYTES_PER_GB ? 'disk' : undefined;
  });
}

function noteHeld(ports: AheadPorts, memory: AheadMemory, why: string | undefined): void {
  if (why !== undefined && memory.heldWhy !== why) say(ports, 'ahead-held', { why });
  memory.heldWhy = why;
}

type Lines =
  | { readonly kind: 'lines'; readonly lines: readonly AheadLine[] }
  | { readonly kind: 'failed' };

function activeSkips(memory: AheadMemory, now: number): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const [issue, until] of memory.skipUntil) {
    if (until > now) numbers.add(issue);
    else memory.skipUntil.delete(issue);
  }
  return numbers;
}

function linesOf(ports: AheadPorts, memory: AheadMemory, now: number): Op<Lines, StateError> {
  return op<{ errors: StateError }>('ahead-lines-of-board')(async (ctx) => {
    const read = await ctx.use(settle(timeout(ports.candidates.source.board(now), BOARD_LIMIT_MS)));
    if (read.kind !== 'ok') {
      const limited = read.kind === 'failure' && read.error instanceof GhRateLimitError;
      if (limited) memory.lastPassAt = now + ports.breakerMs;
      say(ports, 'ahead-board-failed', { reason: limited ? 'rate-limited' : read.kind });
      return { kind: 'failed' };
    }
    const lines = await ctx.use(
      aheadLines(ports.candidates, {
        board: read.value.board,
        details: read.value.details,
        now,
        states: ports.config.states,
        want: ports.config.count * MEMBERSHIP_FACTOR,
        skip: activeSkips(memory, now),
      }),
    );
    return { kind: 'lines', lines };
  });
}

function dropLeft(
  ports: AheadPorts,
  memory: AheadMemory,
  lines: readonly AheadLine[],
): Op<number, StateError> {
  return op<{ errors: StateError }>('ahead-drop-left')(async (ctx) => {
    let dropped = 0;
    for (const entry of memory.entries.values()) {
      if (entry.status !== 'ready' || lines.some((line) => line.number === entry.issue)) continue;
      dropped += (await ctx.use(dropEntry(ports, memory, entry, 'left the list'))) ? 1 : 0;
    }
    return dropped;
  });
}

function entryOf(ports: AheadPorts, line: AheadLine, now: number): AheadEntry | undefined {
  if (!isStateOf(line.state)) return undefined;
  return {
    issue: line.number,
    state: line.state,
    branch: line.branch,
    mark: aheadMarkOf(ports.login(), ports.machine(), now),
    since: now,
    status: 'making',
    path: undefined,
    sha: undefined,
    urgent: false,
    flag: { aborted: false },
  };
}

function afterMake(
  ports: AheadPorts,
  memory: AheadMemory,
  input: {
    readonly entry: AheadEntry;
    readonly made: AheadMade;
    readonly now: number;
    readonly ms: number;
  },
): void {
  const { entry, made, now } = input;
  if (made.kind === 'ready') {
    entry.status = 'ready';
    entry.path = made.path;
    entry.sha = made.sha;
    say(ports, 'ahead-made', {
      issue: entry.issue,
      state: entry.state,
      path: made.path,
      ms: input.ms,
    });
    return;
  }
  memory.entries.delete(entry.issue);
  if (made.kind === 'stopped') return;
  memory.skipUntil.set(entry.issue, now + ports.config.maxAgeMinutes * MS_PER_MINUTE);
  say(ports, 'ahead-skipped', { issue: entry.issue, kind: made.kind, why: made.why });
}

function makeOne(
  ports: AheadPorts,
  memory: AheadMemory,
  input: { readonly line: AheadLine; readonly now: number },
): Op<boolean, StateError> {
  const { line, now } = input;
  return op<{ errors: StateError }>('ahead-make-one')(async (ctx) => {
    const entry = entryOf(ports, line, now);
    if (entry === undefined || runsIssue(ports, line.number)) return false;
    memory.entries.set(line.number, entry);
    const started = ports.now();
    const made = await ctx.use(
      makeAhead(depsOf(ports, entry), {
        mainClone: ports.mainClone,
        root: ports.root,
        state: entry.state,
        issue: entry.issue,
        branch: entry.branch,
        pull: line.pull,
        mark: entry.mark,
        instance: ports.instance,
        nxCacheFolder: ports.nxCacheFolder,
        runDir: ports.runDirOf(entry.mark),
        signal: entry.flag,
        times: ports.times,
      }),
    );
    afterMake(ports, memory, { entry, made, now, ms: ports.now() - started });
    return made.kind === 'ready';
  });
}

function makingNow(memory: AheadMemory): boolean {
  return [...memory.entries.values()].some((entry) => entry.status !== 'ready');
}

function nextLine(memory: AheadMemory, lines: readonly AheadLine[]): AheadLine | undefined {
  return lines.find((line) => !memory.entries.has(line.number));
}

export function aheadPass(
  ports: AheadPorts,
  memory: AheadMemory,
  now: number,
): Op<AheadReport, StateError> {
  return op<{ errors: StateError }>('ahead-pass')(async (ctx) => {
    if (ports.config.count <= 0) return { made: 0, dropped: 0, held: undefined };
    let dropped = await ctx.use(scanOnce(ports, memory, now));
    dropped += await ctx.use(sweep(ports, memory, now));
    if (makingNow(memory) || memory.entries.size >= ports.config.count) {
      return { made: 0, dropped, held: undefined };
    }
    const held = await ctx.use(heldBy(ports));
    noteHeld(ports, memory, held);
    if (held !== undefined) return { made: 0, dropped, held };
    const read = await ctx.use(linesOf(ports, memory, now));
    if (read.kind === 'failed') return { made: 0, dropped, held: undefined };
    dropped += await ctx.use(dropLeft(ports, memory, read.lines));
    const line = nextLine(memory, read.lines);
    if (line === undefined) return { made: 0, dropped, held: undefined };
    const made = await ctx.use(makeOne(ports, memory, { line, now }));
    return { made: made ? 1 : 0, dropped, held: undefined };
  });
}
