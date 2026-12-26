import { isDeepStrictEqual } from 'node:util';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { earlyNameOf } from '@better-effect/zf-model';
import type { CommitFacts, Log, LogEvent } from '@better-effect/zf-ports';
import { CACHED_GATES, MAIN_TIP_GATES, sameKey } from './gate-pass.ts';
import type { GatePass, PassKey } from './gate-pass.ts';
import { memoryPassStore } from './gate-pass-memory.ts';
import { firstFound } from './gate-lanes.ts';
import { gatesFor } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import type { EarlyPasses, GateDeps, GateInput } from './gate-types.ts';
import { runGates } from './gates.ts';

const EARLY_FOLDER = 'early';
const EARLY_POLL_MS = 200;
const NEVER_EARLY: readonly string[] = Object.freeze(['preflight']);

export type EarlyDeps = Omit<GateDeps, 'passes' | 'remote' | 'early' | 'began' | 'mainSides'>;
export interface EarlyInput {
  readonly snapshot: CommitFacts;
  readonly gates: readonly string[];
  readonly place: Op<string | undefined>;
  readonly deps: EarlyDeps;
  readonly input: GateInput;
}
export interface EarlyRun {
  readonly work: Op<void>;
  readonly passes: EarlyPasses;
}

type Phase = 'preparing' | 'running' | 'over';

interface EarlyState {
  phase: Phase;
  discarded: boolean;
  readonly passes: GatePass[];
  readonly began: Map<GateName, PassKey | undefined>;
  readonly stop: PromiseWithResolvers<true>;
}

export function earlyGatesFor(
  state: 'red' | 'green',
  local: readonly string[] | undefined,
  skip: readonly string[],
): readonly string[] {
  return gatesFor(state, local).filter(
    (name) => CACHED_GATES.includes(name) && !NEVER_EARLY.includes(name) && !skip.includes(name),
  );
}

export function sameCommit(one: CommitFacts, other: CommitFacts): boolean {
  return (
    one.tree === other.tree &&
    one.message === other.message &&
    isDeepStrictEqual(one.parents, other.parents)
  );
}

function agreesWith(found: PassKey, key: PassKey, snapshot: string): boolean {
  return found.head === snapshot && sameKey({ ...found, head: key.head }, key);
}

function earlyLog(log: Log): Log {
  return {
    ...log,
    event: (event: LogEvent) => {
      log.event({ ...event, event: earlyNameOf(event.event) });
    },
  };
}

function noted(input: EarlyInput, event: LogEvent['event'], detail: LogEvent['detail'] = {}): void {
  const { slot, runID, issue } = input.input;
  const { tree } = input.snapshot;
  input.deps.log.event({ slot, runId: runID, event, detail: { issue, tree, ...detail } });
}

function gatesRun(input: EarlyInput, state: EarlyState): Op<true> {
  return op('early-gates-run')(async (ctx): Promise<true> => {
    try {
      const worktree = await ctx.use(input.place);
      if (worktree === undefined) {
        noted(input, 'early-gates-ended', { result: 'no-tree' });
        return true;
      }
      state.phase = 'running';
      noted(input, 'early-gates-ready');
      const deps: GateDeps = {
        ...input.deps,
        log: earlyLog(input.deps.log),
        passes: {
          ...memoryPassStore(),
          save: (pass) =>
            op('early-pass-save')(async () => {
              state.passes.push(pass);
              return Promise.resolve();
            }),
        },
        began: (gate, key) => {
          state.began.set(gate, key);
        },
      };
      const { runDir } = input.input;
      const ended = await ctx.use(
        settle(
          runGates(deps, {
            ...input.input,
            worktree,
            runDir: `${runDir}/${EARLY_FOLDER}`,
            localGates: input.gates,
          }),
        ),
      );
      const result = ended.kind === 'ok' ? ended.value : undefined;
      noted(input, 'early-gates-ended', {
        result: result?.kind ?? ended.kind,
        ...(result?.kind === 'follow-up' ? { gate: result.gate } : {}),
        passes: state.passes.map((pass) => pass.gate),
      });
      return true;
    } finally {
      state.phase = 'over';
      state.stop.resolve(true);
    }
  });
}

function sameGround(own: PassKey, key: PassKey): boolean {
  const tips = [own, key].filter(({ gate }) => MAIN_TIP_GATES.includes(gate)).length;
  return (
    own.modules === key.modules &&
    own.runner === key.runner &&
    (tips === 1 || own.base === key.base)
  );
}

function cannotPass(state: EarlyState, key: PassKey, snapshot: string): boolean {
  if (state.discarded || state.phase === 'over') return true;
  if (!state.began.has(key.gate)) {
    return [...state.began.values()].some((own) => own !== undefined && !sameGround(own, key));
  }
  const own = state.began.get(key.gate);
  return own === undefined || !agreesWith(own, key, snapshot);
}

function passesOf(input: EarlyInput, state: EarlyState): EarlyPasses {
  const { snapshot, gates } = input;
  const refusalOf = (commit: CommitFacts): string | undefined => {
    if (!sameCommit(commit, snapshot)) return 'another-tree';
    return state.phase === 'preparing' ? 'not-ready' : undefined;
  };
  const discard = (why: string): void => {
    state.discarded = true;
    noted(input, 'early-gates-discarded', { why });
    state.stop.resolve(true);
  };
  return {
    passOf: (key, commit) =>
      op('early-pass-of')(async (ctx) => {
        if (state.discarded || !gates.includes(key.gate)) return undefined;
        const why = refusalOf(commit);
        if (why !== undefined) {
          discard(why);
          return undefined;
        }
        for (;;) {
          const found = state.passes.find((pass) => pass.gate === key.gate);
          if (found !== undefined && agreesWith(found, key, snapshot.sha)) return found;
          if (cannotPass(state, key, snapshot.sha)) return undefined;
          await ctx.sleep(EARLY_POLL_MS);
        }
      }),
  };
}

export function earlyRun(input: EarlyInput): EarlyRun {
  const state: EarlyState = {
    phase: 'preparing',
    discarded: false,
    passes: [],
    began: new Map(),
    stop: Promise.withResolvers(),
  };
  const stopped = op('early-gates-stop')(async () => state.stop.promise);
  const work = op('early-gates')(async (ctx) => {
    await ctx.use(firstFound<true>([gatesRun(input, state), stopped]));
  });
  return {
    work,
    passes: passesOf(input, state),
  };
}
