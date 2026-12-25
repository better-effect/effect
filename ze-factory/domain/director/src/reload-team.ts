import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { Answer, StateError } from '@better-effect/zf-model';
import { askDecideGapAgain } from '@better-effect/zf-claims';
import { teamChangeOf } from '@better-effect/zf-sessions';
import type { TeamChange } from '@better-effect/zf-sessions';
import { coreIsHeld } from './holds.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { jobsOfPlan, poolPlanOf } from './pool-plan.ts';
import type { JobsPlan, ReloadPort } from './reload-types.ts';
import { wakeTick } from './stop-seams.ts';

export const TEAM_KEY = 'team-reload';
export const TEAM_CHECK_MS = 30_000;
const READ_AGAIN = '';
const WHY_LIMIT = 300;

const FIXED: readonly ('login' | 'machine' | 'prefix')[] = Object.freeze([
  'login',
  'machine',
  'prefix',
]);

function teamReloads(context: LoopContext): boolean {
  const { hotReload, hotReloadTeam } = context.plan.config.base;
  return (hotReloadTeam ?? hotReload) === true;
}

export function teamWaits(memory: LoopMemory): boolean {
  return memory.reload.team.next !== undefined;
}

export function teamChanging(memory: LoopMemory, slot: string): boolean {
  return memory.reload.team.changing.has(slot);
}

function jobsFor(context: LoopContext, answer: Answer): JobsPlan {
  const { plan, deps } = context;
  return deps.reload?.jobsOf(answer, plan.config) ?? { jobs: jobsOfPlan(plan), leftOut: [] };
}

function changeOf(context: LoopContext, answer: Answer): ReturnType<typeof teamChangeOf> {
  const { plan, cell } = context;
  return teamChangeOf(
    {
      answer: poolPlanOf({ ...plan, answer }).answer,
      jobs: jobsFor(context, answer).jobs,
      vendorOf: (model) => plan.vendorPolicy.vendorOf(model),
    },
    cell.get().slots,
  );
}

function problemOf(context: LoopContext, answer: Answer): string | undefined {
  const was = context.plan.answer;
  const moved = FIXED.filter((key) => was[key] !== answer[key]);
  if (moved.length > 0) return `only a new start takes a new ${moved.join(' and a new ')}`;
  const change = changeOf(context, answer);
  return change.kind === 'ok' ? undefined : change.error.message;
}

function refused(context: LoopContext, why: string): void {
  context.deps.log.event({
    event: 'team-reload-refused',
    detail: { why: why.slice(0, WHY_LIMIT) },
  });
  context.deps.log.warn(
    `contribute: the changed answer.json is not taken, so the team stays as it is: ${why}`,
  );
}

function readStep(
  context: LoopContext,
  memory: LoopMemory,
  reload: ReloadPort,
): Op<void, StateError> {
  return op<{ errors: StateError }>('team-reload-read')(async (task) => {
    const { team } = memory.reload;
    const read = await task.use(settle(context.deps.files.answers.read()));
    const text = read.kind === 'ok' ? read.value : undefined;
    if (text === undefined || text === team.seen) return;
    const first = team.seen === undefined;
    team.seen = text;
    if (first) return;
    const decoded = reload.answerOf(text);
    const problem =
      decoded.kind === 'ok' ? problemOf(context, decoded.value) : decoded.error.message;
    if (decoded.kind !== 'ok' || problem !== undefined) {
      refused(context, problem ?? '');
      return;
    }
    team.next = decoded.value;
    wakeTick(memory);
  });
}

function applyStep(
  context: LoopContext,
  memory: LoopMemory,
  input: { readonly answer: Answer; readonly change: TeamChange },
): Op<void, StateError> {
  return op<{ errors: StateError }>('team-reload-apply')(async (task) => {
    const { answer, change } = input;
    const { plan, deps, steps } = context;
    const { team } = memory.reload;
    const { jobs, leftOut } = jobsFor(context, answer);
    const ensured = await task.use(
      settle(
        steps.ensureSlots({
          answer: poolPlanOf({ ...plan, answer }).answer,
          coreId: memory.coreID,
          jobs,
          leftOut: plan.leftOut ?? [],
          only: new Set(change.now),
        }),
      ),
    );
    if (ensured.kind !== 'ok') {
      team.changing.clear();
      team.seen = READ_AGAIN;
      const why = messageOf(ensured).slice(0, WHY_LIMIT);
      deps.log.event({ event: 'team-reload-failed', detail: { why } });
      return;
    }
    for (const warning of ensured.value.warnings) deps.log.warn(warning);
    context.swap?.({ answer, jobs });
    askDecideGapAgain(memory.candidates.decideGap);
    for (const { job, reason } of leftOut) {
      deps.log.event({ event: 'job-left-out', detail: { job, reason } });
    }
    team.changing.clear();
    deps.log.event({
      event: 'team-reloaded',
      detail: {
        slots: ensured.value.reports.map(({ slot, start }) => `${slot} ${start}`),
        later: [...change.pending.keys()],
        retiring: change.retiring,
      },
    });
    deps.log.say('contribute: this runner took the changed answer.json without a restart.');
    wakeTick(memory);
  });
}

function takeTeam(context: LoopContext, memory: LoopMemory, answer: Answer): void {
  const { team } = memory.reload;
  if (memory.claimTask !== undefined || memory.jobsTask !== undefined) return;
  const found = changeOf(context, answer);
  if (found.kind !== 'ok') {
    team.next = undefined;
    refused(context, found.error.message);
    return;
  }
  const change = found.value;
  if (change.now.some((slot) => memory.tasks.has(slot))) return;
  team.next = undefined;
  memory.pending = change.pending;
  memory.retiring = change.retiring;
  for (const slot of change.now) team.changing.add(slot);
  memory.start(TEAM_KEY, applyStep(context, memory, { answer, change }));
}

export function teamStep(context: LoopContext, memory: LoopMemory): void {
  const { reload } = context.deps;
  if (reload === undefined || !teamReloads(context)) return;
  if (memory.signal.kind !== 'none' || memory.tasks.has(TEAM_KEY)) return;
  const { team } = memory.reload;
  if (team.next !== undefined) {
    if (!coreIsHeld(context)) takeTeam(context, memory, team.next);
    return;
  }
  const now = context.deps.clock.now();
  if (team.checkedAt !== undefined && now - team.checkedAt < TEAM_CHECK_MS) return;
  team.checkedAt = now;
  memory.start(TEAM_KEY, readStep(context, memory, reload));
}
