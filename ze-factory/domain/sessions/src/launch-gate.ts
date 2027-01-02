import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, tried, valueOp } from '@better-effect/zf-model';
import { matchDialog, showsDialog } from './dialogs.ts';
import type { StateError, AgentStatus, RunRecord, SlotRecord } from '@better-effect/zf-model';
import { answerDialog } from './launch-dialog.ts';
import { failed, keyOf, lineOf, runFile, soft, waiting } from './launch-kit.ts';
import type { LaunchDeps, Mode, Target } from './launch-kit.ts';
import { sameOccupant } from './launch-turn.ts';
import { noteBoxBefore } from './launch-box.ts';
import {
  forgetLaunch,
  launchDiffOf,
  launchFactsOf,
  launchKeyOf,
  rememberLaunch,
} from './launch-key.ts';
import { forgetEndedRuns } from './launch-memory.ts';
import { startOutcomeOf } from './launch-start-outcome.ts';
import { endSession } from './session-end.ts';
import { slotOf } from '@better-effect/zf-state';
import { dialogsOf, liveCore, startedHere } from './session-kit.ts';
import { startSession } from './session-start.ts';
import type { Ownership, SendOutcome } from './launch-types.ts';

export const MAX_START_TRIES = 2;

export interface GateInput {
  readonly slot: string;
  readonly ownership: Ownership;
  readonly coreId: string | undefined;
  readonly mode: Mode;
}
export type Ready =
  | { readonly go: true; readonly line: string; readonly target: Target }
  | { readonly go: false; readonly outcome: SendOutcome };

interface Facts {
  readonly input: GateInput;
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly target: Target;
}
type Check = (deps: LaunchDeps, facts: Facts) => Op<SendOutcome | undefined, StateError>;
type Opening =
  | { readonly open: true; readonly facts: Facts; readonly line: string }
  | { readonly open: false; readonly outcome: SendOutcome };

function opening(deps: LaunchDeps, input: GateInput): Opening {
  const record = slotOf(deps.book.get(), input.slot);
  const run = record?.run ?? null;
  if (record === undefined || run === null) return { open: false, outcome: waiting('no run') };
  const wanted = input.mode.kind === 'order' ? 'ordered' : 'running';
  if (record.phase !== wanted) return { open: false, outcome: waiting(`phase ${record.phase}`) };
  const made = lineOf(record, run, input.mode);
  if ('unsafe' in made) return { open: false, outcome: failed('unsafe-line') };
  const key = keyOf(run, input.mode, made.proof);
  const target: Target = {
    slot: input.slot,
    coreId: input.coreId,
    mode: input.mode,
    key,
    proof: made.proof,
  };
  if (!deps.memory.firstTry.has(key)) deps.memory.firstTry.set(key, deps.clock.now());
  return { open: true, facts: { input, record, run, target }, line: made.line };
}

function softOf(deps: LaunchDeps, facts: Facts, why: string): SendOutcome {
  return soft(deps, deps.memory, facts.target.key, why);
}

function startSoft(deps: LaunchDeps, facts: Facts, why: string): SendOutcome {
  deps.memory.startWhy.set(facts.target.key, why);
  return softOf(deps, facts, why);
}

const warmCheck: Check = (deps, facts) => {
  const { key } = facts.target;
  const stored = facts.input.mode.kind === 'order' ? deps.memory.warmOutcomes.get(key) : undefined;
  deps.memory.warmOutcomes.delete(key);
  return valueOp<SendOutcome | undefined>(stored);
};

const ownerCheck: Check = (_deps, facts) => {
  switch (facts.input.ownership) {
    case 'lost':
      return valueOp<SendOutcome | undefined>(failed('ownership-lost'));
    case 'unknown':
      return valueOp<SendOutcome | undefined>(waiting('ownership unknown'));
    case 'own':
      return valueOp<SendOutcome | undefined>(undefined);
    default:
      return facts.input.ownership satisfies never;
  }
};

function begin(deps: LaunchDeps, facts: Facts): Op<SendOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('gate-begin')(async (ctx) => {
    const { record, input } = facts;
    if (record.terminal === null) return softOf(deps, facts, 'no terminal for the slot');
    const tries = deps.memory.starts.get(facts.target.key) ?? 0;
    if (tries >= deps.times.startTries) {
      return failed(
        'session-not-ready',
        deps.memory.startWhy.get(facts.target.key) ?? 'session start tries used',
      );
    }
    deps.memory.starts.set(facts.target.key, tries + 1);
    forgetLaunch(deps, input.slot);
    const place = await ctx.use(deps.placeOf(input.slot));
    if (place === undefined) return startSoft(deps, facts, 'no folder for the run');
    const started = await ctx.use(
      startSession(deps, {
        slot: input.slot,
        harness: record.harness,
        model: record.model,
        coreId: input.coreId,
        place,
      }),
    );
    const verdict = await ctx.use(
      startOutcomeOf(deps, { slot: input.slot, run: facts.run }, started),
    );
    if (verdict === undefined) {
      rememberLaunch(deps, {
        slot: input.slot,
        harness: record.harness,
        model: record.model,
        role: record.role,
        place,
      });
      return undefined;
    }
    return verdict.kind === 'soft' ? startSoft(deps, facts, verdict.why) : verdict;
  });
}

function reborn(deps: LaunchDeps, facts: Facts): Op<SendOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('gate-end-then-begin')(async (ctx) => {
    const ended = await ctx.use(
      endSession(deps, {
        slot: facts.input.slot,
        next: undefined,
        deadline: undefined,
        coreId: facts.input.coreId,
      }),
    );
    if (ended !== 'ended') return softOf(deps, facts, 'the old harness did not end');
    return ctx.use(begin(deps, facts));
  });
}

function statusCheck(
  deps: LaunchDeps,
  facts: Facts,
  status: AgentStatus,
): Op<SendOutcome | undefined, StateError> {
  switch (status) {
    case 'blocked':
      return op<{ errors: StateError }>('gate-blocked')(async (ctx): Promise<SendOutcome> => ({
        kind: 'blocked',
        dialog: await ctx.use(answerDialog(deps, { slot: facts.input.slot })),
      }));
    case 'working':
    case 'error':
    case 'unknown':
      return valueOp<SendOutcome | undefined>(softOf(deps, facts, `status ${status}`));
    case 'idle':
    case 'done':
      return valueOp<SendOutcome | undefined>(undefined);
    default:
      return status satisfies never;
  }
}

function launchKeyCheck(deps: LaunchDeps, facts: Facts): Op<SendOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('gate-launch-key')(
    async (ctx): Promise<SendOutcome | undefined> => {
      const { slot, mode } = facts.input;
      const stored = deps.memory.launchKeys.get(slot);
      if (stored === undefined || mode.kind !== 'order') return undefined;
      const place = await ctx.use(deps.placeOf(slot));
      if (place === undefined) return softOf(deps, facts, 'no folder for the run');
      const { harness, model, role } = facts.record;
      const launch = { slot, harness, model, role, place };
      const key = launchKeyOf(deps, launch);
      const hit = key === stored;
      deps.log.event({
        slot,
        event: hit ? 'session-warm-hit' : 'session-launch-mismatch',
        detail: hit
          ? { harness }
          : {
              harness,
              differs: launchDiffOf(deps.memory.launchFacts.get(slot), launchFactsOf(launch)),
            },
      });
      if (!hit) return ctx.use(reborn(deps, facts));
      forgetLaunch(deps, slot);
      return undefined;
    },
  );
}

function settled(
  deps: LaunchDeps,
  facts: Facts,
  status: AgentStatus,
): Op<SendOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('gate-settled')(
    async (ctx): Promise<SendOutcome | undefined> => {
      const stopped = await ctx.use(statusCheck(deps, facts, status));
      return stopped ?? ctx.use(launchKeyCheck(deps, facts));
    },
  );
}

const agentCheck: Check = (deps, facts) =>
  op<{ errors: StateError }>('gate-agent')(async (ctx): Promise<SendOutcome | undefined> => {
    const found = await ctx.use(tried(deps.core.agent(facts.input.slot)));
    if (!found.ok) return softOf(deps, facts, `${deps.core.name}: ${found.error.code}`);
    const agent = found.value;
    if (agent === undefined) {
      return facts.input.mode.kind === 'follow'
        ? softOf(deps, facts, 'no harness for the follow-up')
        : ctx.use(begin(deps, facts));
    }
    if (!sameOccupant(facts.record, agent)) {
      return softOf(deps, facts, 'another harness holds the terminal');
    }
    const sight = await ctx.use(liveCore(deps, facts.input.coreId));
    if (!startedHere(facts.record, sight.id)) {
      if (sight.unread) return softOf(deps, facts, `${deps.core.name} id unread`);
      if (facts.input.mode.kind === 'follow') return softOf(deps, facts, 'session of another life');
      return ctx.use(reborn(deps, facts));
    }
    return ctx.use(settled(deps, facts, agent.status));
  });

function orderSession(deps: LaunchDeps, facts: Facts): Op<SendOutcome | undefined, StateError> {
  const state = (slotOf(deps.book.get(), facts.input.slot) ?? facts.record).session.state;
  const resend = facts.run.promptAttempts > 0 && (state === 'used' || state === 'cleared');
  if (resend || state === 'cleared') return valueOp<SendOutcome | undefined>(undefined);
  return state === 'used'
    ? reborn(deps, facts)
    : valueOp<SendOutcome | undefined>(softOf(deps, facts, `session ${state}`));
}

const sessionCheck: Check = (deps, facts) => {
  if (facts.input.mode.kind === 'order') return orderSession(deps, facts);
  const { state } = (slotOf(deps.book.get(), facts.input.slot) ?? facts.record).session;
  return valueOp<SendOutcome | undefined>(
    state === 'used' ? undefined : softOf(deps, facts, `session ${state}`),
  );
};

function neededFile(facts: Facts): string | undefined {
  const { mode } = facts.input;
  if (mode.kind === 'order') return mode.explicit?.file ?? runFile(facts.run, RUN_FILES.orderText);
  return mode.followUp.kind === 'nudge' ? undefined : mode.followUp.file;
}

const fileCheck: Check = (deps, facts) =>
  op<{ errors: StateError }>('gate-file')(async (ctx): Promise<SendOutcome | undefined> => {
    const path = neededFile(facts);
    if (path === undefined) return undefined;
    const there = await ctx.use(deps.exists(path));
    if (there) return undefined;
    return softOf(
      deps,
      facts,
      facts.input.mode.kind === 'order' ? 'no work order' : 'no follow-up file',
    );
  });

const screenCheck: Check = (deps, facts) =>
  op<{ errors: StateError }>('gate-screen')(async (ctx): Promise<SendOutcome | undefined> => {
    const read = await ctx.use(tried(deps.core.read(facts.input.slot)));
    if (!read.ok) return softOf(deps, facts, `${deps.core.name}: ${read.error.code}`);
    const known = matchDialog(
      read.value,
      deps.dialogs ?? dialogsOf(deps, facts.record.harness),
      'run',
    );
    if (known === undefined && !showsDialog(read.value)) {
      noteBoxBefore(deps, facts.input.slot, facts.target.key, read.value);
      return undefined;
    }
    return {
      kind: 'blocked',
      dialog: await ctx.use(answerDialog(deps, { slot: facts.input.slot })),
    };
  });

const CHECKS: readonly Check[] = Object.freeze([
  ownerCheck,
  warmCheck,
  agentCheck,
  sessionCheck,
  fileCheck,
  screenCheck,
]);

export function gate(deps: LaunchDeps, input: GateInput): Op<Ready, StateError> {
  return op<{ errors: StateError }>('launch-gate')(async (ctx): Promise<Ready> => {
    forgetEndedRuns(deps, deps.memory);
    const opened = opening(deps, input);
    if (!opened.open) return { go: false, outcome: opened.outcome };
    for (const check of CHECKS) {
      const stop = await ctx.use(check(deps, opened.facts));
      if (stop !== undefined) return { go: false, outcome: stop };
    }
    return { go: true, line: opened.line, target: opened.facts.target };
  });
}
