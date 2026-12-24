import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DROPPED_TEXT, heavyQueue, queuedExec } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import {
  SESSION_CHECKS_MAX,
  SESSION_CHECK_REQUEST_BYTES,
  homeOf,
  messageOf,
  sessionCheckFiles,
  sessionCheckNumber,
  sessionCheckOfText,
} from '@better-effect/zf-model';
import type {
  RunRecord,
  SessionCheckAsk,
  SessionCheckResult,
  StateError,
} from '@better-effect/zf-model';
import { editableTreeOf } from '@better-effect/zf-sessions';
import { runFilesOf } from '@better-effect/zf-state';
import type { RunFiles } from '@better-effect/zf-state';
import { runSessionCheck } from '@better-effect/zf-work-order';
import type { SessionCheckRun } from '@better-effect/zf-work-order';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';

export const SESSION_CHECK_POLL_MS = 1000;
export const SESSION_CHECK_WAIT_MS = 120_000;
const REFUSED_FILE = '\0';
const OPEN_PHASES: readonly string[] = Object.freeze(['launched', 'running']);
const LIVE_SIGNALS: readonly string[] = Object.freeze(['none', 'drain']);

interface OpenRun {
  readonly slot: string;
  readonly run: RunRecord;
  readonly tree: string;
}

interface Watched extends OpenRun {
  readonly c: WiringContext;
  readonly files: RunFiles;
  readonly queue: HeavyQueue;
  readonly answered: Set<number>;
  readonly unclear: Map<number, string>;
}

function openRunsOf(c: WiringContext): readonly OpenRun[] {
  if (!LIVE_SIGNALS.includes(c.memory.signal.kind)) return [];
  return c.cell.get().slots.flatMap((record) => {
    const { run, slot } = record;
    if (record.role !== 'worker' || run === null || !OPEN_PHASES.includes(record.phase)) return [];
    const tree = editableTreeOf(run);
    return tree === undefined ? [] : [{ slot, run, tree }];
  });
}

function isOpen(c: WiringContext, watched: OpenRun): boolean {
  return openRunsOf(c).some(
    (open) =>
      open.slot === watched.slot &&
      open.run.runId === watched.run.runId &&
      open.tree === watched.tree,
  );
}

function checkQueueOf(c: WiringContext, width: number): HeavyQueue {
  const { deps } = c;
  const lanes = deps.lanes(width, 'check');
  return heavyQueue(
    {
      clock: deps.clock,
      log: deps.log,
      lanes,
      shortLanes: lanes,
      pid: deps.host.pid,
      home: homeOf(deps.env, deps.host.userHome),
    },
    { width, shortWidth: width, longGates: [], slowWaitMs: SESSION_CHECK_WAIT_MS },
  );
}

function refusedRun(text: string): SessionCheckRun {
  return { verdict: 'refused', text, log: undefined };
}

function ranFor(w: Watched, ask: SessionCheckAsk): Op<SessionCheckRun> {
  const { c } = w;
  const { mainClone, config } = c.plan;
  const waitUntil = c.deps.clock.now() + SESSION_CHECK_WAIT_MS;
  const moved = (): boolean => !isOpen(c, w);
  return runSessionCheck(
    {
      exec: queuedExec(
        w.queue,
        {
          kind: 'check',
          slot: w.slot,
          issue: w.run.issue,
          cancelled: () => moved() || c.deps.clock.now() > waitUntil,
        },
        c.deps.exec,
      ),
      files: w.files,
      mainClone,
      nxCacheFolder: config.nxCacheFolder,
      signal: {
        get aborted(): boolean {
          return moved();
        },
      },
      droppedText: DROPPED_TEXT,
      changes: (tree) => c.git.strayStatus(tree),
      gitDir: (tree) => c.git.adminDir(tree),
    },
    w.tree,
    ask,
  );
}

function answer(
  w: Watched,
  check: number,
  ask: SessionCheckAsk | undefined,
  ran: SessionCheckRun,
): Op<void, StateError> {
  return op<{ errors: StateError }>('session-check-answer')(async (ctx) => {
    const names = sessionCheckFiles(check);
    const { runDir } = w.run;
    if (ran.log !== undefined) {
      await ctx.use(w.files.writeText(`${runDir}/${names.log}`, ran.log));
    }
    const result: SessionCheckResult = {
      check,
      verdict: ran.verdict,
      text: ran.text,
      log: ran.log === undefined ? null : `${runDir}/${names.log}`,
    };
    await ctx.use(w.files.writeText(`${runDir}/${names.result}`, `${JSON.stringify(result)}\n`));
    w.c.deps.log.event({
      slot: w.slot,
      event: 'session-check',
      detail: {
        issue: w.run.issue,
        check,
        target: ask?.target ?? null,
        project: ask?.project ?? null,
        verdict: ran.verdict,
      },
    });
  });
}

function takeRequest(w: Watched, check: number): Op<void, StateError> {
  return op<{ errors: StateError }>('session-check-take')(async (ctx) => {
    const names = sessionCheckFiles(check);
    const done = (ran: SessionCheckRun, ask?: SessionCheckAsk): Op<void, StateError> => {
      w.answered.add(check);
      return answer(w, check, ask, ran);
    };
    const refusedAgain = async (seen: string, why: string): Promise<void> => {
      if (w.unclear.get(check) === seen) await ctx.use(done(refusedRun(why)));
      else w.unclear.set(check, seen);
    };
    if (await ctx.use(w.files.exists(`${w.run.runDir}/${names.result}`))) {
      w.answered.add(check);
      return;
    }
    if (check > SESSION_CHECKS_MAX) {
      await ctx.use(done(refusedRun(`a run has at most ${String(SESSION_CHECKS_MAX)} checks`)));
      return;
    }
    const read = await ctx.use(
      w.files.readSafe(`${w.run.runDir}/${names.request}`, SESSION_CHECK_REQUEST_BYTES),
    );
    if (read.kind === 'missing') return;
    if (read.kind === 'refused') {
      await refusedAgain(`${REFUSED_FILE}${read.why}`, `the request file is refused: ${read.why}`);
      return;
    }
    const asked = sessionCheckOfText(read.text);
    if (asked.kind === 'refused') {
      await refusedAgain(read.text, asked.why);
      return;
    }
    w.answered.add(check);
    const ran = await ctx.use(ranFor(w, asked.ask));
    await ctx.use(answer(w, check, asked.ask, ran));
  });
}

function nextRequest(w: Watched): Op<number | undefined, StateError> {
  return op<{ errors: StateError }>('session-check-next')(async (ctx) => {
    const names = await ctx.use(w.files.list(w.run.runDir));
    return names
      .flatMap((name) => sessionCheckNumber(name) ?? [])
      .filter((check) => !w.answered.has(check))
      .toSorted((a, b) => a - b)
      .at(0);
  });
}

function pass(w: Watched): Op<void, StateError> {
  return op<{ errors: StateError }>('session-check-pass')(async (ctx) => {
    const check = await ctx.use(nextRequest(w));
    if (check !== undefined) await ctx.use(takeRequest(w, check));
  });
}

function watch(w: Watched, ended: () => void): Op<void> {
  return op('session-check-watch')(async (ctx) => {
    let said = false;
    try {
      while (isOpen(w.c, w)) {
        const done = await ctx.use(settle(pass(w)));
        if (done.kind !== 'ok' && !said) {
          said = true;
          w.c.deps.log.event({
            slot: w.slot,
            event: 'session-check-failed',
            detail: { why: messageOf(done).slice(0, 300) },
          });
        }
        await w.c.deps.clock.sleep(SESSION_CHECK_POLL_MS, { signal: ctx.signal });
      }
    } finally {
      ended();
    }
  });
}

export function sessionChecksOf(c: WiringContext): Pick<Steps, 'sessionChecks'> {
  const config = c.plan.config.sessionChecks;
  if (config?.enabled !== true) return {};
  const queue = checkQueueOf(c, config.width);
  const files = runFilesOf(c.deps.files.runs);
  const answeredOf = new Map<string, Set<number>>();
  const live = new Set<string>();
  return {
    sessionChecks: () => {
      const held = new Set(c.cell.get().slots.flatMap((record) => record.run?.runId ?? []));
      for (const runID of answeredOf.keys()) if (!held.has(runID)) answeredOf.delete(runID);
      for (const open of openRunsOf(c)) {
        const { runId: runID } = open.run;
        if (live.has(runID)) continue;
        const answered = answeredOf.get(runID) ?? new Set<number>();
        answeredOf.set(runID, answered);
        live.add(runID);
        c.memory.spawn(
          watch({ ...open, c, files, queue, answered, unclear: new Map() }, () => {
            live.delete(runID);
          }),
        );
      }
    },
  };
}
