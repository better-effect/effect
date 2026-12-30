import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { CODE_HARNESS, CheckFailed, isCodeHarness } from '@better-effect/zf-model';
import type { Answer, JobChoice, JobName, SlotRecord } from '@better-effect/zf-model';
import type { EnsureReport } from './session-types.ts';
import { SETUP_FIX, diffSlots, jobSlotsOf, slotsOf } from './slots.ts';
import type { SlotChange, SlotPlan } from './slots.ts';

export interface TeamInput {
  readonly answer: Answer;
  readonly jobs?: readonly JobName[];
  readonly vendorOf: (model: string) => string | undefined;
}

export interface TeamChange {
  readonly now: readonly string[];
  readonly pending: EnsureReport['pendingChange'];
  readonly retiring: readonly string[];
}

function jobPlansOf(
  input: TeamInput,
  workers: readonly SlotPlan[],
): OpResult<readonly SlotPlan[], CheckFailed> {
  const wanted = input.jobs ?? [];
  const jobs: JobChoice[] = [];
  for (const line of input.answer.jobs) {
    if (!wanted.includes(line.job)) continue;
    const vendor = isCodeHarness(line.harness) ? CODE_HARNESS : input.vendorOf(line.model);
    if (vendor === undefined) {
      return err(
        new CheckFailed({
          check: 'vendor',
          message: `${line.model} has no vendor: ${line.job} cannot start`,
          fix: SETUP_FIX,
        }),
      );
    }
    jobs.push({ ...line, vendor });
  }
  const made = jobSlotsOf({
    login: input.answer.login,
    machine: input.answer.machine,
    prefix: input.answer.prefix,
    jobs,
  });
  return made.kind === 'failure' ? made : ok([...workers, ...made.value]);
}

export function teamPlansOf(input: TeamInput): OpResult<readonly SlotPlan[], CheckFailed> {
  const workers = slotsOf(input.answer, (line) => input.vendorOf(line.model));
  return workers.kind === 'failure' ? workers : jobPlansOf(input, workers.value);
}

export function pendingOf(changes: readonly SlotChange[]): EnsureReport['pendingChange'] {
  return new Map(
    changes.flatMap((change) => {
      if (change.kind !== 'changed' || change.record.run === null) return [];
      const { slot, harness, model, vendor } = change.plan;
      return [[slot, { harness, model, vendor }] as const];
    }),
  );
}

function slotOf(change: SlotChange): string {
  return change.kind === 'gone' ? change.record.slot : change.plan.slot;
}

export function teamChangeOf(
  input: TeamInput,
  records: readonly SlotRecord[],
): OpResult<TeamChange, CheckFailed> {
  const plans = teamPlansOf(input);
  if (plans.kind === 'failure') return plans;
  const changes = diffSlots(plans.value, records);
  return ok({
    now: changes
      .filter(
        (change) => change.kind === 'new' || (change.kind !== 'same' && change.record.run === null),
      )
      .map(slotOf),
    pending: pendingOf(changes),
    retiring: changes
      .filter((change) => change.kind === 'gone' && change.record.run !== null)
      .map(slotOf),
  });
}
