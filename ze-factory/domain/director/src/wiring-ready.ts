import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CandidatePorts, Claimed } from '@better-effect/zf-claims';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { DEFAULT_READY_BUFFER, agentIDOf, runIDOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { markerPrefixesOf } from '@better-effect/zf-process-rules';
import { runFilesOf } from '@better-effect/zf-state';
import { fillKit, prepareOrder } from '@better-effect/zf-work-order';
import type { FillContext, OrderKit, PrepareContext, Prepared } from '@better-effect/zf-work-order';
import type { WiringContext } from './loop-context.ts';
import { noteKit, takeKit } from './ready-adopt.ts';
import type { AdoptKitPorts } from './ready-adopt.ts';
import { READY_SLOT, maxAgeMsOf, readyPass } from './ready-pass.ts';
import type { ReadyPorts } from './ready-pass.ts';
import type { ReadyEntry } from './ready-state.ts';
import type { Steps } from './steps.ts';
import { backgroundPlaceOf } from './wiring-background.ts';
import { instanceOf } from './wiring-leftovers.ts';
import { orderConfigOf, orderTimesOf } from './wiring-order-tuning.ts';

function fillContextOf(
  c: WiringContext,
  entry: Pick<ReadyEntry, 'issue' | 'flag'>,
  kit: OrderKit,
): FillContext {
  const { config, mainClone, repository } = c.plan;
  const { measureMs } = orderTimesOf(c);
  return {
    tracker: mayOf(c.tracker),
    git: c.git,
    exec: queuedExec(
      c.heavy,
      {
        kind: 'upkeep',
        slot: READY_SLOT,
        issue: entry.issue,
        cancelled: () => entry.flag.aborted,
        background: () => true,
        beside: true,
        noteWait: (waitMs) =>
          op('ready-note-wait')(async () => {
            kit.waited.ms += waitMs;
            return Promise.resolve();
          }),
      },
      c.deps.exec,
    ),
    files: runFilesOf(c.deps.files.runs),
    lock: c.lock,
    instance: instanceOf(c),
    repository,
    mainClone,
    worktreesFolder: config.worktreesFolder,
    nxCacheFolder: config.nxCacheFolder,
    builtFiles: config.builtFiles,
    questionQueue: config.questionQueue,
    markerTexts: markerPrefixesOf(c.knowledge.markerTexts),
    rows: c.knowledge.transitions,
    signal: entry.flag,
    now: () => c.deps.clock.now(),
    ...(measureMs === undefined ? {} : { measureMs }),
    ...orderConfigOf(c),
  };
}

export function readyPortsOf(c: WiringContext, candidates: CandidatePorts): ReadyPorts {
  const { config, mainClone } = c.plan;
  const now = (): number => c.deps.clock.now();
  const { login, machine, runDirOf } = backgroundPlaceOf(c);
  return {
    config: config.readyBuffer ?? DEFAULT_READY_BUFFER,
    candidates,
    git: c.git,
    tracker: mayOf(c.tracker),
    questionQueue: config.questionQueue,
    mainClone,
    budgetLow: () => c.tracker.budget?.()?.low === true,
    breakerMs: c.knowledge.limits.breaker,
    log: c.deps.log,
    now,
    runDir: runDirOf(runIDOf(agentIDOf(login(), machine(), READY_SLOT), now())),
    fill: (entry, ask, kit) => fillKit(fillContextOf(c, entry, kit), ask, kit),
  };
}

function enabled(c: WiringContext): boolean {
  return (c.plan.config.readyBuffer ?? DEFAULT_READY_BUFFER).size > 0;
}

export function readyStepOf(
  c: WiringContext,
  candidates: CandidatePorts,
): Pick<Steps, 'readyBuffer'> {
  if (!enabled(c)) return {};
  const ports = readyPortsOf(c, candidates);
  return { readyBuffer: (input) => readyPass(ports, c.memory.ready, input.now) };
}

function adoptPortsOf(c: WiringContext): AdoptKitPorts {
  return {
    log: c.deps.log,
    now: () => c.deps.clock.now(),
    maxAgeMs: maxAgeMsOf(c.plan.config.readyBuffer ?? DEFAULT_READY_BUFFER),
  };
}

export function orderWithKit(
  c: WiringContext,
  context: PrepareContext,
  claimed: Claimed,
): Op<Prepared, StateError> {
  if (!enabled(c)) return prepareOrder(context, claimed);
  const ports = adoptPortsOf(c);
  const { ready } = c.memory;
  return op<{ errors: StateError }>('order-with-kit')(async (ctx) => {
    const taken = takeKit(ports, ready, claimed);
    const from = ports.now();
    const asked = taken === undefined ? context : { ...context, kit: taken.kit };
    const prepared = await ctx.use(prepareOrder(asked, claimed));
    noteKit(ports, ready, { claimed, taken, orderMs: ports.now() - from });
    return prepared;
  });
}
