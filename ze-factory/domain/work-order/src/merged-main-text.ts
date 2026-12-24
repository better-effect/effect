import type { WorkOrder } from '@better-effect/zf-model';

export function mergedMainLines(order: Pick<WorkOrder, 'worktree'>): readonly string[] {
  const sha = order.worktree?.mergedMain;
  if (sha === undefined) return [];
  return [
    `The agent-director merged origin/main into your branch before this run, with no conflict: the merge commit is \`${sha}\`. It is part of your head. Keep it, and make no other merge of main. The effect \`push\` pushes it with your work.`,
  ];
}
