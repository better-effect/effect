import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt, checkStateOf } from '@better-effect/zf-model';
import type { PullSnapshot } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import type { WaitBoard } from './waits.ts';
interface MergeLine {
  readonly text: string;
  readonly toMerge?: number;
  readonly unknownMerge?: boolean;
}
const CHECKS_MAX = 3;
const NOT_KNOWN = 'its merge state is not known yet';
const MERGE_WORDS: ReadonlyMap<string, string> = new Map([
  ['dirty', 'it conflicts with main'],
  ['blocked', 'it is blocked'],
  ['unstable', 'its checks are unstable'],
  ['behind', 'it is behind main'],
]);
function stateOf(pull: PullSnapshot): string | undefined {
  if (pull.mergeable === 'false' || pull.mergeState === 'dirty') return 'it conflicts with main';
  if (pull.mergeState !== 'clean') return MERGE_WORDS.get(pull.mergeState) ?? NOT_KNOWN;
  return ['true', 'MERGEABLE'].includes(pull.mergeable) ? undefined : NOT_KNOWN;
}
function checkReasons(pull: PullSnapshot): readonly string[] {
  const reasons: string[] = [];
  const failed = pull.checks.filter((c) => checkStateOf(c) === 'failure').slice(0, CHECKS_MAX);
  if (failed.length > 0) reasons.push(`failed checks: ${failed.map((c) => c.name).join(', ')}`);
  if (pull.checks.some((c) => checkStateOf(c) === 'pending'))
    reasons.push('checks are still pending');
  return reasons;
}
function reasonsOf(pull: PullSnapshot, sha: string | undefined): readonly string[] {
  const reasons: string[] = [];
  if (pull.state !== 'open') reasons.push('it is closed');
  if (pull.draft) reasons.push('it is a draft');
  if (sha === undefined) reasons.push('the marker has no valid head');
  else if (sha !== pull.headSha) reasons.push('it has a newer head');
  const state = stateOf(pull);
  if (state !== undefined) reasons.push(state);
  reasons.push(...checkReasons(pull));
  return reasons;
}
export function mergeSaid(
  ports: JobPassPorts,
  board: WaitBoard,
  n: number,
  sha: string | undefined,
): Op<MergeLine> {
  return op('questions-merge')(async (ctx) => {
    const branch = `issue-${String(n)}`;
    const pr = board.pulls.find((p) => p.branch === branch && p.trusted && p.sameRepository);
    if (pr === undefined) return { text: 'it has no open pull request' };
    const text = `PR #${String(pr.number)}`;
    const read = await ctx.use(attempt(mayOf(ports.tracker).pull(pr.number)));
    if (read.kind !== 'ok')
      return { text: `${text} was not read in this pass`, unknownMerge: true };
    const pull = read.value;
    if (
      !pull.trusted ||
      pull.headRepository.toLowerCase() !== ports.setup.repository.toLowerCase() ||
      pull.branch !== branch
    )
      return { text: 'it has no open pull request' };
    const reasons = reasonsOf(pull, sha);
    return reasons.length === 0
      ? { text: `${text} is ready for your merge`, toMerge: pr.number }
      : {
          text: `${text} is not ready for your merge: ${reasons.join(', ')}`,
          unknownMerge: reasons.includes(NOT_KNOWN),
        };
  });
}
