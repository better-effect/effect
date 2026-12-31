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

const FORMATTER_LINE = 'Formatter-only: true';
const RENAME_KEY = 'Rename-only: ';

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
  const { base, message, patch = null, remove = [], trailers = [] } = change;
  const parts = [base, message, patch, remove];
  return createHash('sha256')
    .update(JSON.stringify(trailers.length === 0 ? parts : [...parts, trailers]))
    .digest('hex');
}

export function isSettledHandoff(result: ResultFile, settled: SettledChange): boolean {
  const { change } = result;
  if (change === undefined || !isChangeHandoff(result)) return false;
  const { settledBase, settledDigest } = settled;
  const plain = (change.trailers?.length ?? 0) === 0;
  return (plain && change.base === settledBase) || changeDigest(change) === settledDigest;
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

function trailerProblems(trailers: readonly string[]): readonly ChangeProblem[] {
  const formatter = trailers[0] === FORMATTER_LINE;
  const seen = new Set<string>();
  const index = trailers.findIndex((line, at) => {
    if (formatter) return at > 0;
    if (line === FORMATTER_LINE) return true;
    const [from = '', to] = line.slice(RENAME_KEY.length).split(' -> ');
    const bad = from === to || seen.has(from);
    seen.add(from);
    return bad;
  });
  return index === -1
    ? []
    : [
        {
          path: `/change/trailers/${String(index)}`,
          message:
            'Send one rename line per distinct old name, each with a new name that differs, or the formatter line alone.',
        },
      ];
}

function patchProblems(patch: string | undefined): readonly ChangeProblem[] {
  return patch === ''
    ? [
        {
          path: '/change/patch',
          message:
            'An empty patch is no change. Leave the patch out to have the director commit the files that you changed in the worktree.',
        },
      ]
    : [];
}

export function changeBodyProblems(result: ResultFile): readonly ChangeProblem[] {
  const { change } = result;
  return [...trailerProblems(change?.trailers ?? []), ...patchProblems(change?.patch)];
}
