import { all } from '@better-effect/core';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { CORE_LABELS } from '@better-effect/zf-model/internal/constants.ts';
import { CheckFailed } from '@better-effect/zf-model/internal/errors.ts';
import type { CoreError, StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { HarnessID, JobChoice } from '@better-effect/zf-model/internal/model.ts';
import { endHarness } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { decide, removed } from './session-place.ts';
import type { Action, View } from './session-place.ts';
import { startSession } from './session-start.ts';
import { SETUP_FIX, diffSlots, jobSlotsOf, slotsOf, whereLabel } from './slots.ts';
import type { SlotPlan } from './slots.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import type { EnsureInput, EnsureReport, SlotReport } from './session-types.ts';
import { tried, valueOp } from '@better-effect/zf-model/internal/try-op.ts';

export { endHarness } from './session-kit.ts';
export type { SessionDeps, SessionPaths } from './session-kit.ts';
export { clearSession } from './session-clear.ts';
export { retryStart, startSession } from './session-start.ts';

export const WORKER_LIMIT = 5;

function reportOf(plan: SlotPlan, start: SlotReport['start'], why: string | undefined): SlotReport {
  return { slot: plan.slot, harness: plan.harness, model: plan.model, start, why };
}

function startReport(
  deps: SessionDeps,
  plan: SlotPlan,
  coreID: string | undefined,
): Op<SlotReport, StateError> {
  return op<{ errors: StateError }>('ensure-start-report')(async (ctx) => {
    const result = await ctx.use(
      startSession(deps, {
        slot: plan.slot,
        harness: plan.harness,
        model: plan.model,
        coreId: coreID,
      }),
    );
    return reportOf(plan, result.start, result.start === 'ready' ? undefined : result.why);
  });
}

function restartOf(
  deps: SessionDeps,
  action: Extract<Action, { readonly kind: 'restart' }>,
  coreID: string | undefined,
): Op<SlotReport, StateError> {
  return op<{ errors: StateError }>('ensure-restart')(async (ctx) => {
    const { plan } = action;
    const old = deps.book.get().slots.find((each) => each.slot === plan.slot);
    const harness: HarnessID = old?.harness ?? plan.harness;
    const ended = await ctx.use(endHarness(deps, { target: plan.slot, harness }));
    if (!ended) return reportOf(plan, 'not-started', 'the old harness did not exit');
    if (action.reason === 'answer-changed') {
      await ctx.use(
        patchSlot(deps.book, plan.slot, (record) => ({
          ...record,
          harness: plan.harness,
          model: plan.model,
          vendor: plan.vendor,
        })),
      );
      await ctx.use(
        tried(
          deps.core.label(plan.slot, { [CORE_LABELS.where]: whereLabel(plan.slot, plan.model) }),
        ),
      );
    }
    deps.log.event({
      slot: plan.slot,
      event: 'session-restarted',
      detail: { reason: action.reason },
    });
    return ctx.use(startReport(deps, plan, coreID));
  });
}

function started(
  deps: SessionDeps,
  action: Action,
  coreID: string | undefined,
): Op<SlotReport, StateError> {
  switch (action.kind) {
    case 'reuse':
      return valueOp(reportOf(action.plan, 'reused', action.why));
    case 'restart':
      return restartOf(deps, action, coreID);
    case 'blocked':
      return valueOp(reportOf(action.plan, 'needs-person', action.why));
    case 'start':
      return op<{ errors: StateError }>('ensure-start')(async (ctx) => {
        return ctx.use(startReport(deps, action.plan, coreID));
      });
    default:
      return action satisfies never;
  }
}

function retire(
  deps: SessionDeps,
  view: View,
  planned: ReadonlySet<string>,
  retiring: string[],
): Op<void, StateError> {
  return op<{ errors: StateError }>('ensure-retire')(async (ctx) => {
    for (const record of deps.book.get().slots) {
      if (planned.has(record.slot)) continue;
      if (record.run !== null) {
        retiring.push(record.slot);
        view.warnings.push(`${record.slot} is not in your answer; it ends its run first`);
        continue;
      }
      if (record.terminal !== null) {
        view.warnings.push(
          `${record.slot}: left its terminal ${record.terminal.name} open; a person ends it`,
        );
      }
      deps.log.event({ slot: record.slot, event: 'slot-retired' });
      await ctx.use(deps.book.update((state) => removed(state, record.slot)));
    }
  });
}

function jobPlansOf(
  deps: SessionDeps,
  input: EnsureInput,
  workers: readonly SlotPlan[],
): OpResult<readonly SlotPlan[], CheckFailed> {
  const wanted = input.jobs ?? [];
  const jobs: JobChoice[] = [];
  for (const line of input.answer.jobs) {
    if (!wanted.includes(line.job)) continue;
    const vendor = deps.vendorOf(line.model);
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

export function ensureSlots(
  deps: SessionDeps,
  input: EnsureInput,
): Op<EnsureReport, CheckFailed | CoreError | StateError> {
  return op<{ errors: CheckFailed | CoreError | StateError }>('ensure-slots')(async (ctx) => {
    const workers = slotsOf(input.answer, (line) => deps.vendorOf(line.model));
    if (workers.kind === 'failure') return ctx.fail(workers.error);
    const plans = jobPlansOf(deps, input, workers.value);
    if (plans.kind === 'failure') return ctx.fail(plans.error);
    const start = deps.book.get();
    const self = { login: start.login, machine: start.machine };
    await ctx.use(deps.checkNames({ plans: plans.value, self }));
    const warnings: string[] = [];
    const rows = await ctx.use(deps.core.terminals());
    const view: View = { rows, coreId: input.coreId, made: [], warnings };
    const changes = diffSlots(plans.value, start.slots);
    const retiring: string[] = [];
    await ctx.use(retire(deps, view, new Set(plans.value.map((plan) => plan.slot)), retiring));
    const actions: Action[] = [];
    for (const change of changes) {
      if (change.kind !== 'gone') actions.push(await ctx.use(decide(deps, view, change)));
    }
    const reports = await ctx.use(
      all(
        actions.map((action) => started(deps, action, input.coreId)),
        { concurrency: WORKER_LIMIT },
      ),
    );
    const pendingChange = new Map(
      changes.flatMap((change) =>
        change.kind === 'changed' && change.record.run !== null
          ? [
              [
                change.plan.slot,
                {
                  harness: change.plan.harness,
                  model: change.plan.model,
                  vendor: change.plan.vendor,
                },
              ] as const,
            ]
          : [],
      ),
    );
    return { reports, warnings, pendingChange, retiring };
  });
}
