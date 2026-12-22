import type { WorkOrder } from '@better-effect/zf-model';

const THREAD_KINDS: readonly string[] = Object.freeze([
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
]);

export function threadLines(order: WorkOrder): readonly string[] {
  const lines: string[] = [];
  if (order.allowedEffects.some((kind) => THREAD_KINDS.includes(kind))) {
    lines.push(
      '- A `reply-thread`, `resolve-thread` or `reopen-thread` effect has `pr`, the number of the PR of the run, and `thread`, the node id of a thread in `inputs/pr-threads.json`. `reply-thread` also has `bodyFile`. The agent-director refuses a thread that is not a thread of that PR. A thread that is already in the wanted state counts as done.',
    );
  }
  if (order.allowedEffects.includes('convert-pr-to-draft')) {
    lines.push(
      '- A `convert-pr-to-draft` effect has no field. A PR that is already a draft counts as done.',
    );
  }
  return lines;
}
