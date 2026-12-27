import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { ResultFile, WorkOrder } from '@better-effect/zf-model';
import type { GateInput } from '@better-effect/zf-gates';
import type { Held } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

export function pullOf(d: FinishDeps, held: Held): Op<GateInput['pull']> {
  return op('gate-pull')(async (ctx) => {
    if (held.run.pull === null) return undefined;
    const pull = await ctx.use(attempt(d.tracker.pull(held.run.pull)));
    return pull.kind === 'ok'
      ? { number: pull.value.number, branch: pull.value.branch, body: pull.value.body }
      : undefined;
  });
}

export function gateStateOf(state: WorkOrder['state']): 'red' | 'green' | undefined {
  return state === 'red' || state === 'green' ? state : undefined;
}

const ACCEPTED = 'dispute-accepted';

function disputeOf(result: ResultFile): Pick<GateInput, 'disputeAccepted'> {
  const accepted = result.effects.some(
    (effect) => effect.kind === 'comment' && effect.marker === ACCEPTED,
  );
  return accepted ? { disputeAccepted: true } : {};
}

export function gateInputOf(
  d: FinishDeps,
  result: ResultFile,
  held: Held,
  state: 'red' | 'green',
  pull: GateInput['pull'],
  frozenSha: string | null,
): GateInput {
  return {
    state,
    slot: held.slot.slot,
    issue: held.run.issue,
    frozenSha: frozenSha ?? undefined,
    branch: held.run.targetBranch,
    runID: held.run.runId,
    worktree: held.run.worktree?.path ?? '',
    mainClone: d.mainClone,
    runDir: held.run.runDir,
    round: held.run.gateRounds + 1,
    expectedRedFailures: result.expectedRedFailures === true,
    ...(d.faults?.testsAfterMain === true && result.outcome !== 'needs-input'
      ? { testsAfterMain: true }
      : {}),
    ...disputeOf(result),
    ...(result.expectedRedFailures === undefined ? { redFlagUnset: true } : {}),
    ...(d.localGates?.[state] === undefined ? {} : { localGates: d.localGates[state] }),
    repository: d.repository,
    pull,
    commands: d.commands,
    token: d.token,
    stopped: () => d.stopped(held.slot.slot),
  };
}
