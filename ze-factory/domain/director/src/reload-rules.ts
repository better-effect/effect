import { op, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_HOT_RELOAD_WAIT_MINUTES, messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { BaseStand, NewerSelf } from '@better-effect/zf-worktrees';
import { readersOf } from './base-readers.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { changeKindOf } from './reload-kinds.ts';
import type { ReadyRules, RulesRead } from './reload-types.ts';
import { wakeTick } from './stop-seams.ts';

export const RELOAD_KEY = 'rules-reload';
export const RELOAD_READ_AGAIN_MS = 300_000;
const MINUTE_MS = 60_000;
const SHOWN = 5;
const WHY_LIMIT = 300;

export function hotReloads(context: LoopContext): boolean {
  return context.plan.config.base.hotReload === true && context.deps.reload !== undefined;
}

function configInPlace(context: LoopContext, newer: NewerSelf): boolean {
  const { base } = context.plan.config;
  const { reload } = context.deps;
  if (base.hotReload === true || base.hotReloadConfig !== true || reload === undefined)
    return false;
  return newer.paths.every((each) => each === reload.configPath);
}

export function reloadTakes(
  context: LoopContext,
  memory: LoopMemory,
  stand: BaseStand,
): NewerSelf | undefined {
  const { reload } = context.deps;
  const { newer } = stand;
  if (reload === undefined || newer === undefined) return undefined;
  if (!hotReloads(context) && !configInPlace(context, newer)) return undefined;
  if (context.steps.readRules === undefined || memory.reload.restartFor === newer.sha) {
    return undefined;
  }
  const { config } = context.plan;
  return newer.paths.every((each) => changeKindOf(config, reload.configPath, each) !== 'code')
    ? newer
    : undefined;
}

function refused(
  context: LoopContext,
  memory: LoopMemory,
  newer: NewerSelf,
  problems: readonly string[],
): void {
  if (memory.reload.refused === newer.sha) return;
  memory.reload.refused = newer.sha;
  context.deps.log.event({
    event: 'rules-reload-refused',
    detail: { sha: newer.sha, problems: problems.slice(0, SHOWN) },
  });
  context.deps.log.warn(
    `contribute: the newer process pages or the newer config on main do not decode, so this runner keeps the old values: ${problems.join('; ')}`,
  );
}

function needsRestart(
  context: LoopContext,
  memory: LoopMemory,
  input: { readonly sha: string; readonly why: string },
): void {
  memory.reload.restartFor = input.sha;
  memory.reload.ready = undefined;
  memory.baseCheckAt = undefined;
  context.deps.log.event({ event: 'rules-reload-restart', detail: { ...input } });
  wakeTick(memory);
}

function failed(context: LoopContext, sha: string, why: string): void {
  context.deps.log.event({
    event: 'rules-reload-failed',
    detail: { sha, why: why.slice(0, WHY_LIMIT) },
  });
}

function taken(context: LoopContext, memory: LoopMemory, newer: NewerSelf, read: RulesRead): void {
  switch (read.kind) {
    case 'refused':
      refused(context, memory, newer, read.problems);
      return;
    case 'restart':
      needsRestart(context, memory, {
        sha: newer.sha,
        why: configInPlace(context, newer)
          ? `these config keys need a new start: ${read.keys.join(', ')}`
          : `a start reads these config keys: ${read.keys.join(', ')}`,
      });
      return;
    case 'ready':
      memory.reload.since ??= context.deps.clock.now();
      memory.reload.ready = {
        ...newer,
        rules: read.rules,
        inPlace: configInPlace(context, newer),
      };
      wakeTick(memory);
      return;
    default:
      read satisfies never;
  }
}

function readStep(
  context: LoopContext,
  memory: LoopMemory,
  newer: NewerSelf,
): Op<void, StateError> {
  return op<{ errors: StateError }>('rules-reload-read')(async (task) => {
    const { readRules } = context.steps;
    if (readRules === undefined) return;
    const read = await task.use(
      settle(readRules({ ...newer, inPlace: configInPlace(context, newer) })),
    );
    if (read.kind === 'ok') taken(context, memory, newer, read.value);
    else failed(context, newer.sha, messageOf(read));
  });
}

export function noteReload(context: LoopContext, memory: LoopMemory, newer: NewerSelf): void {
  const { reload } = memory;
  if (reload.ready?.sha === newer.sha) return;
  reload.ready = undefined;
  if (memory.signal.kind !== 'none' || memory.tasks.has(RELOAD_KEY)) return;
  const now = context.deps.clock.now();
  if (reload.read?.sha === newer.sha && now - reload.read.at < RELOAD_READ_AGAIN_MS) return;
  reload.read = { sha: newer.sha, at: now };
  memory.start(RELOAD_KEY, readStep(context, memory, newer));
}

export function dropReload(memory: LoopMemory): void {
  memory.reload.ready = undefined;
  memory.reload.since = undefined;
}

function waitMsOf(context: LoopContext): number {
  const { hotReloadWaitMinutes } = context.plan.config.base;
  return (hotReloadWaitMinutes ?? DEFAULT_HOT_RELOAD_WAIT_MINUTES) * MINUTE_MS;
}

function cloneInUse(context: LoopContext): boolean {
  const state = context.cell.get();
  return readersOf(state) > 0 || state.slots.some((slot) => slot.phase === 'claimed');
}

function said(
  context: LoopContext,
  ready: ReadyRules,
  how: { readonly waitedMs: number; readonly inUse: boolean },
): void {
  const paths = ready.paths.slice(0, SHOWN);
  context.deps.log.event({
    event: 'rules-reloaded',
    detail: { sha: ready.sha, paths, keys: ready.rules.keys, inPlace: ready.inPlace, ...how },
  });
  context.deps.log.say(
    `contribute: this runner loaded newer process pages or a newer config from main without a restart (${paths.join(', ')}).`,
  );
}

function cloneMoved(context: LoopContext, memory: LoopMemory, ready: ReadyRules): Op<boolean> {
  return op('rules-reload-clone')(async (task) => {
    const { moveClone } = context.steps;
    if (moveClone === undefined) return false;
    const moved = await task.use(settle(moveClone({ sha: ready.sha })));
    memory.base = undefined;
    if (moved.kind === 'ok' && moved.value === 'moved') return true;
    memory.reload.ready = undefined;
    failed(context, ready.sha, moved.kind === 'ok' ? 'the clone is dirty' : messageOf(moved));
    return false;
  });
}

function applyStep(
  context: LoopContext,
  memory: LoopMemory,
  input: { readonly ready: ReadyRules; readonly since: number; readonly inUse: boolean },
): Op<void, StateError> {
  return op<{ errors: StateError }>('rules-reload-apply')(async (task) => {
    const { ready, since, inUse } = input;
    if (!ready.inPlace && !(await task.use(cloneMoved(context, memory, ready)))) return;
    const { config, knowledge } = ready.rules;
    const swapped = settleSync(() => context.swap?.({ config, knowledge }));
    if (swapped.kind !== 'ok') {
      needsRestart(context, memory, { sha: ready.sha, why: messageOf(swapped) });
      return;
    }
    await task.use(context.cell.update((state) => ({ ...state, startSha: ready.sha })));
    memory.base = undefined;
    memory.selfUpdate.dueAt = undefined;
    dropReload(memory);
    said(context, ready, { waitedMs: context.deps.clock.now() - since, inUse });
  });
}

export function reloadStep(context: LoopContext, memory: LoopMemory): void {
  const { ready } = memory.reload;
  if (ready === undefined || memory.signal.kind !== 'none' || memory.tasks.has(RELOAD_KEY)) return;
  const now = context.deps.clock.now();
  const since = memory.reload.since ?? now;
  const inUse = !ready.inPlace && cloneInUse(context);
  if (inUse && now - since < waitMsOf(context)) return;
  memory.start(RELOAD_KEY, applyStep(context, memory, { ready, since, inUse }));
}
