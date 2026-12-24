import { STAGES } from '@better-effect/tools-pick';
import type { RunRecord } from '@better-effect/zf-model';

export function editableTreeOf(run: RunRecord): string | undefined {
  const tree = run.worktree;
  if (tree === null || tree.scratch) return undefined;
  return STAGES[run.state]?.code === true ? tree.path : undefined;
}

export function editsCode(run: RunRecord): boolean {
  return STAGES[run.state]?.code === true;
}
