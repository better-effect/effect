import { createHash } from 'node:crypto';
import type { EffectKind, ResultFile, WorkState } from '@better-effect/zf-model';

export interface SettledChange {
  readonly settledBase?: string | undefined;
  readonly settledDigest?: string | undefined;
}

interface ChangeProblem {
  readonly path: string;
  readonly message: string;
}

export const CHANGE_HANDOFF_KINDS: readonly EffectKind[] = Object.freeze([
  'push',
  'open-pr',
  'mark-pr-ready',
  'convert-pr-to-draft',
  'edit-pr-body',
  'comment',
  'reply-thread',
  'resolve-thread',
  'swap-state-label',
]);

export function isChangeHandoff(result: ResultFile): boolean {
  return result.change !== undefined && result.outcome === 'handed-off';
}

export function changeDigest(change: NonNullable<ResultFile['change']>): string {
  const { base, message, patch = null, remove = [] } = change;
  return createHash('sha256')
    .update(JSON.stringify([base, message, patch, remove]))
    .digest('hex');
}

export function isSettledHandoff(result: ResultFile, settled: SettledChange): boolean {
  const { change } = result;
  if (change === undefined || !isChangeHandoff(result)) return false;
  if (change.base !== settled.settledBase) return false;
  return settled.settledDigest === undefined || changeDigest(change) === settled.settledDigest;
}

export function changeScopeProblems(
  result: ResultFile,
  ctx: SettledChange & {
    readonly done: readonly unknown[];
    readonly state: WorkState;
  },
): readonly ChangeProblem[] {
  const settled = isSettledHandoff(result, ctx);
  const late = ctx.done.length > 0 && !settled;
  return result.change && (late || !['green', 'red'].includes(ctx.state))
    ? [
        {
          path: '/change',
          message:
            'Only test and implementation authors may send a change before publishing effects.',
        },
      ]
    : [];
}

function handoffProblems(result: ResultFile, requests: number): readonly ChangeProblem[] {
  const kinds = result.effects.map((effect) => effect.kind);
  const whole = kinds.includes('push') && kinds.includes('swap-state-label');
  const problems: ChangeProblem[] = [];
  if (requests > 0 || result.releaseReason !== 'handoff' || !whole) {
    problems.push({
      path: '/change',
      message:
        'A change with a hand-off needs the whole hand-off: the release reason handoff, one push, the swap of the stage, and no requests.',
    });
  }
  for (const [index, kind] of kinds.entries()) {
    if (CHANGE_HANDOFF_KINDS.includes(kind)) continue;
    problems.push({
      path: `/effects/${String(index)}/kind`,
      message: `${kind} is no effect of a hand-off: a result with a change holds only ${CHANGE_HANDOFF_KINDS.join(', ')}`,
    });
  }
  return problems;
}

export function changeShapeProblems(
  result: ResultFile,
  requests: number,
): readonly ChangeProblem[] {
  if (isChangeHandoff(result)) return handoffProblems(result, requests);
  return result.outcome === 'needs-input' && requests === 0 && result.effects.length === 0
    ? []
    : [
        {
          path: '/change',
          message:
            'A change goes alone with needs-input, no effects and no other requests, or together with the whole hand-off.',
        },
      ];
}

export function changeBodyProblems(result: ResultFile): readonly ChangeProblem[] {
  return result.change?.patch === ''
    ? [
        {
          path: '/change/patch',
          message:
            'An empty patch is no change. Leave the patch out to have the director commit the files that you changed in the worktree.',
        },
      ]
    : [];
}
