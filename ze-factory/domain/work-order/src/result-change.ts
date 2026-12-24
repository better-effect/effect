import type { ResultFile, WorkState } from '@better-effect/zf-model';

interface ChangeProblem {
  readonly path: string;
  readonly message: string;
}

export function changeScopeProblems(
  result: ResultFile,
  ctx: { readonly done: readonly unknown[]; readonly state: WorkState },
): readonly ChangeProblem[] {
  return result.change && (ctx.done.length > 0 || !['green', 'red'].includes(ctx.state))
    ? [
        {
          path: '/change',
          message:
            'Only test and implementation authors may send a change before publishing effects.',
        },
      ]
    : [];
}

export function changeShapeProblems(
  result: ResultFile,
  requests: number,
): readonly ChangeProblem[] {
  return result.outcome === 'needs-input' && requests === 0 && result.effects.length === 0
    ? []
    : [
        {
          path: '/change',
          message: 'A change goes alone with needs-input, no effects and no other requests.',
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
