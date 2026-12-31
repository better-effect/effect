import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { disputeHandoff } from '@better-effect/zf-effects';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { branchOf } from './finish-worktree.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import type { Held } from './finish-common.ts';

const SHORT_SHA = 12;

interface Range {
  readonly path: string;
  readonly base: string;
  readonly head: string;
}

function wanted(a: ActInput, held: Held): string | undefined {
  const path = held.run.worktree?.path;
  const waits = a.result.effects.some((effect) => effect.kind === 'push');
  return a.r.from === 'result' && !waits && disputeHandoff(a.result.effects) ? path : undefined;
}

function rangeOf(a: ActInput, held: Held, path: string): Op<Range | undefined> {
  return op('dispute-range')(async (ctx) => {
    const remote = await ctx.use(attempt(a.d.git.remoteHead(branchOf(held.run))));
    const base = remote.kind === 'ok' ? (remote.value ?? a.order.worktree?.baseSha) : undefined;
    const head = await ctx.use(attempt(a.d.git.head(path)));
    return base === undefined || head.kind !== 'ok' || head.value === base
      ? undefined
      : { path, base, head: head.value };
  });
}

export const disputePatch: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-dispute-patch')(async (ctx) => {
    const path = wanted(a, held);
    const range = path === undefined ? undefined : await ctx.use(rangeOf(a, held, path));
    if (range === undefined) return GO;
    const diff = await ctx.use(
      attempt(a.d.git.diff(range.path, `${range.base}..${range.head}`, false)),
    );
    if (diff.kind !== 'ok' || diff.value.trim() === '') return GO;
    const name = `dispute-${range.head.slice(0, SHORT_SHA)}.patch`;
    const wrote = await ctx.use(attempt(a.d.files.write(held.run.runDir, name, diff.value)));
    return wrote.kind === 'ok'
      ? {
          kind: 'go',
          extra: [
            `dispute patch: ${held.run.runDir}/${name} (base ${range.base}, head ${range.head})`,
          ],
        }
      : GO;
  });
