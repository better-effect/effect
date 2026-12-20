import type { Verdict } from '@better-effect/tools-otel-report';

export const NEXT_STEPS: Readonly<Record<string, string>> = Object.freeze({
  'hung-tool': 'restart the slot; the next run takes the claim over',
  'hung-model': 'restart the slot; the next run takes the claim over',
  died: 'restart the slot; the next run takes the claim over',
  'provider-errors': 'no restart; name the vendor and the status in the watch note',
  'provider-stopped':
    'no restart; the provider stopped the session, the slot runs again after the limit resets',
  unpushed: 'push the commits to the issue branch',
  uncommitted: 'name the worktree and the files on the issue; the next worker continues there',
  'git-broken': 'repair the worktree before the next run',
  'claim-without-worker': 'the lease ran out; a worker takes the claim over',
  'queued-behind-failed-run': 'stop the queued run and start the slot again',
  'failed-at-start': 'read the first lines of the failed run; the provider refused it',
  'waiting-for-answer': 'answer or cancel the pending request of the thread',
  'usage-limit': 'no restart; the slot runs again after the limit resets',
  'restart-loop': 'do not restart again; name the slot as stuck in the watch note',
  'ended-early': 'start the slot again; its run ended with no work',
  looping: 'stop the run and start the slot again',
  'wrong-place': 'move the work out of the main clone into a worktree',
  'stalled-pr': 'open the PR of the branch, or wake its mover',
});

export function nextOf(verdicts: readonly Verdict[]): string {
  const first = verdicts.find((verdict) => NEXT_STEPS[verdict.kind] !== undefined);
  return first === undefined ? '' : (NEXT_STEPS[first.kind] ?? '');
}
