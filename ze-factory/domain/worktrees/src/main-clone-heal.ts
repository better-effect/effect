import path from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorFiles, GitPort } from '@better-effect/zf-ports';
import {
  foldersOf,
  ignoredLossOf,
  lossyPathOf,
  missingHeaderOf,
  parseStrayStatus,
  strayFolderOf,
  strayPlanOf,
  unmergedPathOf,
} from './stray-plan.ts';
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

interface Seen {
  readonly entries: readonly StrayEntry[];
  readonly plan: StrayPlan;
}

interface Patches {
  readonly staged: string;
  readonly working: string;
}

function readPatches(input: HealInput, paths: readonly string[]): Op<Tried<Patches>> {
  return op('heal-read-patches')(async (ctx) => {
    const staged = await ctx.use(tried(input.git.diffCached(input.mainClone, paths)));
    if (!staged.ok) return bad(staged.detail);
    const working = await ctx.use(tried(input.git.diffWorking(input.mainClone, paths)));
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

function saveStrays(input: HealInput, folder: string, seen: Seen): Op<Tried<Patches>> {
  return op('heal-save')(async (ctx) => {
    const { entries, plan } = seen;
    const patches = await ctx.use(readPatches(input, plan.restore));
    if (!patches.ok) return bad(`save-failed: ${patches.detail}`);
    const { staged, working } = patches.value;
    if (plan.restore.length > 0 && staged.trim() === '' && working.trim() === '') {
      return bad('empty-patch');
    }
    const headless = missingHeaderOf(plan.restore, [staged, working]);
    if (headless !== undefined) return bad(`no-patch-header: ${headless}`);
    const lossy = lossyPathOf([staged, working]);
    if (lossy !== undefined) return bad(`lossy-patch: ${lossy}`);
    const writes: (readonly [string, string])[] = [
      ['staged.patch', staged],
      ['working.patch', working],
      ['status.txt', statusText(entries)],
    ];
    if (plan.untracked.length > 0) writes.push(['untracked.txt', `${plan.untracked.join('\n')}\n`]);
    const written = await ctx.use(writeSaved(input, folder, writes));
    if (written !== undefined) return bad(written);
    const copied = await ctx.use(copyUntracked(input, folder, plan.untracked));
    return copied === undefined ? good(patches.value) : bad(copied);
  });
}

function unchanged(input: HealInput, plan: StrayPlan, saved: Patches): Op<string | undefined> {
  return op('heal-recheck')(async (ctx) => {
    const again = await ctx.use(readPatches(input, plan.restore));
    if (!again.ok) return `recheck-failed: ${again.detail}`;
    const same = again.value.staged === saved.staged && again.value.working === saved.working;
    return same ? undefined : 'changed-during-heal';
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

function freeFolder(input: HealInput): Op<string> {
  return op('heal-free-folder')(async (ctx) => {
    for (let again = 0; ; again += 1) {
      const folder = strayFolderOf(input.home, input.now, again);
      const taken = await ctx.use(settle(input.files.runs.exists(folder, 'staged.patch')));
      if (taken.kind !== 'ok' || !taken.value) return folder;
    }
  });
}

function ignoredRefusal(input: HealInput, restore: readonly string[]): Op<string | undefined> {
  return op('heal-ignored')(async (ctx) => {
    if (restore.length === 0) return undefined;
    const inside = await ctx.use(tried(input.git.ignoredIn(input.mainClone, restore)));
    if (!inside.ok) return `ignored-failed: ${inside.detail}`;
    const above = await ctx.use(
      tried(input.git.ignoredIn(input.mainClone, foldersOf(restore), true)),
    );
    if (!above.ok) return `ignored-failed: ${above.detail}`;
    const lost = ignoredLossOf(restore, inside.value, above.value);
    return lost === undefined ? undefined : `ignored-path: ${lost}`;
  });
}

function refusal(input: HealInput, seen: Seen): Op<string | undefined> {
  return op('heal-refusal')(async (ctx) => {
    const unmerged = unmergedPathOf(seen.entries);
    if (unmerged !== undefined) return `unmerged: ${unmerged}`;
    const running = await ctx.use(tried(input.git.operationIn(input.mainClone)));
    if (!running.ok) return `git-dir-failed: ${running.detail}`;
    if (running.value !== undefined) return `operation-in-progress: ${running.value}`;
    return ctx.use(ignoredRefusal(input, seen.plan.restore));
  });
}

function seenOf(input: HealInput): Op<Tried<Seen>> {
  return op('heal-seen')(async (ctx) => {
    const status = await ctx.use(tried(input.git.strayStatus(input.mainClone)));
    if (!status.ok) return bad(`status-failed: ${status.detail}`);
    const entries = parseStrayStatus(status.value);
    if (entries === undefined) return bad('status-unreadable');
    const planned = strayPlanOf(entries);
    if (planned.kind === 'unsafe') return bad(`unsafe-path: ${planned.path}`);
    if (planned.kind === 'overlap') return bad(`tracked-and-untracked: ${planned.path}`);
    if (planned.kind === 'lossy') return bad(`lossy-path: ${planned.path}`);
    return good({ entries, plan: planned.plan });
  });
}

export function healMainClone(input: HealInput): Op<HealOutcome> {
  return op('heal-main-clone')(async (ctx) => {
    const seen = await ctx.use(seenOf(input));
    if (!seen.ok) return failed(seen.detail, undefined);
    const { entries, plan } = seen.value;
    if (plan.count === 0) return { kind: 'clean' };
    const refused = await ctx.use(refusal(input, seen.value));
    if (refused !== undefined) return failed(refused, undefined);
    const folder = await ctx.use(freeFolder(input));
    const saved = await ctx.use(saveStrays(input, folder, { entries, plan }));
    if (!saved.ok) return failed(saved.detail, folder);
    const changed = await ctx.use(unchanged(input, plan, saved.value));
    if (changed !== undefined) return failed(changed, folder);
    const unrestored = await ctx.use(restoreStrays(input, folder, plan));
    if (unrestored !== undefined) return failed(unrestored, folder);
    const dirty = await ctx.use(verifyClean(input));
    if (dirty !== undefined) return failed(dirty, folder);
    return { kind: 'healed', files: plan.count, folder };
  });
}
