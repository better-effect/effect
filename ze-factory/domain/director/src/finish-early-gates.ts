import { op, scope, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { earlyGatesFor, earlyRun } from '@better-effect/zf-gates';
import type { EarlyDeps, EarlyRun } from '@better-effect/zf-gates';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { DEFAULT_GATE_REUSE, attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { CommitFacts } from '@better-effect/zf-ports';
import type { Held, Step } from './finish-common.ts';
import { ownDepsOf } from './finish-gate-deps.ts';
import { gateInputOf, gateStateOf } from './finish-gate-input.ts';
import type { ActInput } from './finish-stage.ts';
import type { EarlyGates, EarlyTrees } from './finish-types.ts';

export const EARLY_OWNER = 'early:';

interface Started {
  readonly run: EarlyRun;
  readonly drop: Op<void>;
}

interface EarlyWork {
  readonly path: string;
  readonly message: string;
}

export function withEarlyGates(
  input: ActInput,
  work: (a: ActInput) => Op<Step, StateError>,
): Op<Step, StateError> {
  if (input.d.gating.earlyTrees === undefined) return work(input);
  const go = Promise.withResolvers<Started | undefined>();
  let current: Started | undefined;
  const earlyGates: EarlyGates = {
    start: (run, drop) => {
      if (current !== undefined) return;
      current = { run, drop };
      go.resolve(current);
    },
    passes: () => current?.run.passes,
  };
  const beside = op('finish-early-gates')(async (ctx) => {
    const started = await go.promise;
    if (started !== undefined) await ctx.use(settle(started.run.work));
  });
  const main = op<{ errors: StateError }>('finish-beside-early-gates')(async (ctx) => {
    try {
      return await ctx.use(work({ ...input, d: { ...input.d, earlyGates } }));
    } finally {
      go.resolve(undefined);
    }
  });
  const both = scope<Result<Step, StateError>, StateError>(
    async (children) => {
      children.spawn(beside);
      return children.spawn(main).done;
    },
    { onExit: 'abort' },
  );
  const ended: Op<Step, StateError> = async (given, ctx) => {
    const outer = await both(given, ctx);
    return outer.kind === 'ok' ? outer.value : outer;
  };
  return op<{ errors: StateError }>('finish-with-early-gates')(async (ctx) => {
    try {
      return await ctx.use(ended);
    } finally {
      if (current !== undefined) input.d.later(`early-tree:${input.r.slot}`, current.drop);
    }
  });
}

function earlyDepsOf(a: ActInput, held: Held, runner: string): EarlyDeps {
  const { d } = a;
  const { slot } = held.slot;
  return {
    ...ownDepsOf(d, runner),
    exec: queuedExec(
      d.gating.queue,
      {
        kind: 'gate',
        slot: `${EARLY_OWNER}${slot}`,
        issue: held.run.issue,
        claimedAt: held.run.phaseAt,
        cancelled: () => d.stopped(slot),
        beside: true,
      },
      d.exec,
    ),
  };
}

function snapshotOf(a: ActInput, input: EarlyWork): Op<CommitFacts | undefined> {
  return op('early-gates-snapshot')(async (ctx) => {
    const { git } = a.d;
    const merging = await ctx.use(attempt(git.operationIn(input.path)));
    if (merging.kind !== 'ok' || merging.value !== undefined) return undefined;
    const made = await ctx.use(attempt(git.snapshotCommit(input.path, input.message)));
    return made.kind === 'ok' ? made.value : undefined;
  });
}

function runStarted(
  a: ActInput,
  held: Held,
  input: { readonly early: EarlyGates; readonly trees: EarlyTrees; readonly from: string },
  work: Pick<Parameters<typeof earlyRun>[0], 'gates' | 'snapshot'> & {
    readonly state: 'red' | 'green';
    readonly runner: string;
  },
): void {
  const { early, trees, from } = input;
  const { gates, snapshot, state, runner } = work;
  const { slot } = held.slot;
  const { runId, issue, runDir } = held.run;
  const { sha, tree } = snapshot;
  early.start(
    earlyRun({
      snapshot,
      gates,
      place: trees.make({ slot, runId, issue, sha, from, runDir: `${runDir}/early` }),
      deps: earlyDepsOf(a, held, runner),
      input: gateInputOf(a.d, a.result, held, state, undefined, a.order.facts.frozenSha),
    }),
    trees.drop({ slot, sha }),
  );
  const detail = { issue, sha, tree, gates };
  a.d.log.event({ slot, runId, event: 'early-gates-started', detail });
}

export function earlyGatesStarted(a: ActInput, held: Held, input: EarlyWork): Op<void> {
  return op('early-gates-started')(async (ctx) => {
    const { gating, earlyGates: early, localGates } = a.d;
    const { earlyTrees: trees } = gating;
    const state = gateStateOf(a.order.state);
    if (early === undefined || trees === undefined || state === undefined) return;
    if ((gating.reuse ?? DEFAULT_GATE_REUSE).key === 'off') return;
    const gates = earlyGatesFor(state, localGates?.[state], trees.skip);
    const runner = gates.length === 0 ? undefined : await ctx.use(gating.runner());
    if (runner === undefined) return;
    const snapshot = await ctx.use(snapshotOf(a, input));
    if (snapshot === undefined) return;
    runStarted(a, held, { early, trees, from: input.path }, { gates, snapshot, state, runner });
  });
}
