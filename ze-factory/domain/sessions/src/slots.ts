import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { SLOT_NAME_PATTERN, CheckFailed, agentIDOf, JOB_NAMES } from '@better-effect/zf-model';
import type {
  Answer,
  AnswerLine,
  HarnessID,
  JobChoice,
  JobName,
  SlotRecord,
  SlotRole,
} from '@better-effect/zf-model';
import type { SlotReport } from './session-types.ts';

export const SLOT_NAME_TEXT = '[a-z][a-z0-9_-]{0,31}';
export const SETUP_FIX = 'pnpm contribute --setup';

export interface SlotOwner {
  readonly login: string;
  readonly machine: string;
}
export interface SlotPlan {
  readonly slot: string;
  readonly agentId: string;
  readonly role: SlotRole;
  readonly harness: HarnessID;
  readonly model: string;
  readonly vendor: string;
  readonly states?: readonly string[];
}
export type SlotChange =
  | { readonly kind: 'new'; readonly plan: SlotPlan }
  | { readonly kind: 'same'; readonly plan: SlotPlan; readonly record: SlotRecord }
  | { readonly kind: 'changed'; readonly plan: SlotPlan; readonly record: SlotRecord }
  | { readonly kind: 'gone'; readonly record: SlotRecord };

export function slotName(prefix: string, n: number): string {
  return `${prefix}-worker-${String(n)}`;
}

export function jobSlotName(prefix: string, job: JobName): string {
  return `${prefix}-${job}`;
}

export function whereLabel(slot: string, model: string, extra?: string): string {
  const base = `${slot} ${model}`;
  return extra === undefined || extra === '' ? base : `${base} ${extra}`;
}

function failed(check: string, message: string): CheckFailed {
  return new CheckFailed({ message, check, fix: SETUP_FIX });
}

export function slotStatesOf(answer: Answer): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, readonly string[]>();
  let count = 0;
  for (const line of answer.lines) {
    for (let each = 0; each < line.workers; each += 1) {
      count += 1;
      if (line.states !== undefined) found.set(slotName(answer.prefix, count), line.states);
    }
  }
  return found;
}

export function slotsOf(
  answer: Answer,
  vendorOf: (line: AnswerLine) => string | undefined,
): OpResult<readonly SlotPlan[], CheckFailed> {
  if (answer.prefix === '') {
    return err(failed('prefix', 'the prefix is necessary (epic §A1, decision 18)'));
  }
  const plans: SlotPlan[] = [];
  for (const line of answer.lines) {
    const vendor = vendorOf(line);
    for (let each = 0; each < line.workers; each += 1) {
      const slot = slotName(answer.prefix, plans.length + 1);
      if (!SLOT_NAME_PATTERN.test(slot)) {
        return err(failed('slot-name', `${slot} does not match ${SLOT_NAME_TEXT}`));
      }
      if (vendor === undefined) {
        return err(failed('vendor', `${line.model} has no vendor: ${slot} cannot start`));
      }
      plans.push({
        slot,
        agentId: agentIDOf(answer.login, answer.machine, slot),
        role: 'worker',
        harness: line.harness,
        model: line.model,
        vendor,
        ...(line.states === undefined ? {} : { states: line.states }),
      });
    }
  }
  return ok(plans);
}

export function jobSlotsOf(input: {
  readonly login: string;
  readonly machine: string;
  readonly prefix: string;
  readonly jobs: readonly JobChoice[];
}): OpResult<readonly SlotPlan[], CheckFailed> {
  if (input.prefix === '') {
    return err(failed('prefix', 'the prefix is necessary (epic §A1, decision 18)'));
  }
  const plans: SlotPlan[] = [];
  for (const job of JOB_NAMES) {
    const choice = input.jobs.find((each) => each.job === job);
    if (choice === undefined) continue;
    const slot = jobSlotName(input.prefix, job);
    if (!SLOT_NAME_PATTERN.test(slot)) {
      return err(failed('slot-name', `${slot} does not match ${SLOT_NAME_TEXT}`));
    }
    plans.push({
      slot,
      agentId: agentIDOf(input.login, input.machine, slot),
      role: job,
      harness: choice.harness,
      model: choice.model,
      vendor: choice.vendor,
    });
  }
  return ok(plans);
}

function changeOf(plan: SlotPlan, record: SlotRecord | undefined): SlotChange {
  if (record === undefined) return { kind: 'new', plan };
  const same = record.harness === plan.harness && record.model === plan.model;
  return { kind: same ? 'same' : 'changed', plan, record };
}

export function diffSlots(
  plans: readonly SlotPlan[],
  records: readonly SlotRecord[],
): readonly SlotChange[] {
  const known = new Set(plans.map((plan) => plan.slot));
  const planned = plans.map((plan) =>
    changeOf(
      plan,
      records.find((record) => record.slot === plan.slot),
    ),
  );
  const gone = records
    .filter((record) => !known.has(record.slot))
    .map((record): SlotChange => ({ kind: 'gone', record }));
  return [...planned, ...gone];
}

export function summaryLines(reports: readonly SlotReport[]): readonly string[] {
  return reports.map((report) => {
    const head = `${report.slot}  ${report.harness}  ${report.model}  ${report.start}`;
    return report.why === undefined ? head : `${head}: ${report.why}`;
  });
}

export function usable(reports: readonly SlotReport[]): number {
  return reports.filter((report) => report.start === 'ready' || report.start === 'reused').length;
}

export function waiting(reports: readonly SlotReport[]): number {
  return reports.filter((report) => report.start === 'needs-person').length;
}
