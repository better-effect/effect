import path from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorFiles, GitPort } from '@better-effect/zf-ports';
import { parseStrayStatus, strayFolderOf, strayPlanOf } from './stray-plan.ts';
import type { StrayEntry, StrayPlan } from './stray-plan.ts';

export interface HealInput {
  readonly git: GitPort;
  readonly files: DirectorFiles;
  readonly mainClone: string;
  readonly home: string;
  readonly now: number;
}

export type HealOutcome =
  | { readonly kind: 'clean' }
  | { readonly kind: 'healed'; readonly files: number; readonly folder: string }
  | { readonly kind: 'failed'; readonly reason: string; readonly folder: string | undefined };

type Tried<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly detail: string };

const UNTRACKED_FOLDER = 'untracked';
const IGNORED = '!';

function good<A>(value: A): Tried<A> {
  return { ok: true, value };
}

function bad(detail: string): Tried<never> {
  return { ok: false, detail };
}

function tried<A, E extends { readonly message: string }>(work: Op<A, E>): Op<Tried<A>> {
  return op('heal-tried')(async (ctx) => {
    const result = await ctx.use(settle(work));
    if (result.kind === 'ok') return good(result.value);
    if (result.kind === 'failure') return bad(result.error.message);
    return panic(causeOf(result));
  });
}

function failed(reason: string, folder: string | undefined): HealOutcome {
  return { kind: 'failed', reason, folder };
}

function statusText(entries: readonly StrayEntry[]): string {
  return entries
    .map(
      (entry) =>
        `${entry.index}${entry.tree} ${entry.path}${entry.from === undefined ? '' : ` (from ${entry.from})`}\n`,
    )
    .join('');
}

function readPatches(
  input: HealInput,
): Op<Tried<{ readonly staged: string; readonly working: string }>> {
  return op('heal-read-patches')(async (ctx) => {
    const staged = await ctx.use(tried(input.git.diffCached(input.mainClone)));
    if (!staged.ok) return bad(staged.detail);
    const working = await ctx.use(tried(input.git.diffWorking(input.mainClone)));
    if (!working.ok) return bad(working.detail);
    return good({ staged: staged.value, working: working.value });
  });
}

function writeSaved(
  input: HealInput,
  folder: string,
  writes: readonly (readonly [string, string])[],
): Op<string | undefined> {
  return op('heal-write-saved')(async (ctx) => {
    for (const [name, text] of writes) {
      const written = await ctx.use(tried(input.files.runs.write(folder, name, text)));
      if (!written.ok) return `save-failed: ${written.detail}`;
    }
    return undefined;
  });
}

function copyUntracked(
  input: HealInput,
  folder: string,
  untracked: readonly string[],
): Op<string | undefined> {
  return op('heal-copy-untracked')(async (ctx) => {
    for (const file of untracked) {
      const from = path.join(input.mainClone, file);
      const to = path.join(folder, UNTRACKED_FOLDER, file);
      const copied = await ctx.use(tried(input.files.strays.copy(from, to)));
      if (!copied.ok) return `save-failed: ${copied.detail}`;
    }
    return undefined;
  });
}

function saveStrays(
  input: HealInput,
  folder: string,
  seen: { readonly entries: readonly StrayEntry[]; readonly plan: StrayPlan },
): Op<string | undefined> {
  return op('heal-save')(async (ctx) => {
    const patches = await ctx.use(readPatches(input));
    if (!patches.ok) return `save-failed: ${patches.detail}`;
    const { staged, working } = patches.value;
    const { entries, plan } = seen;
    if (plan.restore.length > 0 && staged.trim() === '' && working.trim() === '') {
      return 'empty-patch';
    }
    const writes: (readonly [string, string])[] = [
      ['staged.patch', staged],
      ['working.patch', working],
      ['status.txt', statusText(entries)],
    ];
    if (plan.untracked.length > 0) writes.push(['untracked.txt', `${plan.untracked.join('\n')}\n`]);
    const written = await ctx.use(writeSaved(input, folder, writes));
    if (written !== undefined) return written;
    return ctx.use(copyUntracked(input, folder, plan.untracked));
  });
}

function restoreStrays(input: HealInput, folder: string, plan: StrayPlan): Op<string | undefined> {
  return op('heal-restore')(async (ctx) => {
    if (plan.restore.length > 0) {
      const restored = await ctx.use(tried(input.git.restorePaths(input.mainClone, plan.restore)));
      if (!restored.ok) return `restore-failed: ${restored.detail}`;
    }
    for (const file of plan.untracked) {
      const from = path.join(input.mainClone, file);
      const copy = path.join(folder, UNTRACKED_FOLDER, file);
      const moved = await ctx.use(tried(input.files.strays.moveCopied(from, copy)));
      if (!moved.ok) return `move-failed: ${moved.detail}`;
    }
    return undefined;
  });
}

function verifyClean(input: HealInput): Op<string | undefined> {
  return op('heal-verify')(async (ctx) => {
    const status = await ctx.use(tried(input.git.strayStatus(input.mainClone)));
    if (!status.ok) return `status-failed: ${status.detail}`;
    const left = parseStrayStatus(status.value);
    if (left === undefined) return 'status-unreadable';
    const remaining = left.filter((entry) => entry.index !== IGNORED).length;
    return remaining === 0 ? undefined : `still-dirty: ${String(remaining)}`;
  });
}

export function healMainClone(input: HealInput): Op<HealOutcome> {
  return op('heal-main-clone')(async (ctx) => {
    const status = await ctx.use(tried(input.git.strayStatus(input.mainClone)));
    if (!status.ok) return failed(`status-failed: ${status.detail}`, undefined);
    const entries = parseStrayStatus(status.value);
    if (entries === undefined) return failed('status-unreadable', undefined);
    const planned = strayPlanOf(entries);
    if (planned.kind === 'unsafe') return failed(`unsafe-path: ${planned.path}`, undefined);
    const { plan } = planned;
    if (plan.count === 0) return { kind: 'clean' };
    const folder = strayFolderOf(input.home, input.now);
    const unsaved = await ctx.use(saveStrays(input, folder, { entries, plan }));
    if (unsaved !== undefined) return failed(unsaved, folder);
    const unrestored = await ctx.use(restoreStrays(input, folder, plan));
    if (unrestored !== undefined) return failed(unrestored, folder);
    const dirty = await ctx.use(verifyClean(input));
    if (dirty !== undefined) return failed(dirty, folder);
    return { kind: 'healed', files: plan.count, folder };
  });
}
