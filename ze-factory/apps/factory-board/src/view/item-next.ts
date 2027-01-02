import { workflow } from '@better-effect/tools-pick/workflows';
import type { RecordItem } from '../model/history.ts';

export interface NextInput {
  readonly entry: RecordItem;
  readonly issue: RecordItem | undefined;
  readonly pull: RecordItem | undefined;
  readonly stage: string;
  readonly claim: string | undefined;
  readonly skip: string | undefined;
  readonly tracking: boolean;
}

const ROLES: ReadonlyMap<string, string> = new Map([
  ['plan', 'The planner writes or updates the plan.'],
  ['plan-review', 'A reviewer checks the plan and decides whether new tests are needed.'],
  ['red', 'A test writer reproduces the problem or defines the new behavior.'],
  ['red-review', 'A reviewer checks the tests.'],
  ['green', 'The developer proposes a patch. The director applies it and runs the tests.'],
  ['code-review', 'A reviewer checks the latest code and test results.'],
  ['merge', 'The merge worker checks whether the approved version can join the queue.'],
  ['decide', 'Independent reviewers consider the options.'],
]);

function settledText({ entry }: NextInput): string | undefined {
  if (entry.state === 'MERGED')
    return 'GitHub merged this change. Check the linked issue for any remaining work.';
  return entry.state === 'CLOSED'
    ? 'This record is closed. No further step is scheduled here.'
    : undefined;
}

function holderText({ issue, claim }: NextInput): string | undefined {
  if (issue?.labels.includes('wait:owner') === true)
    return 'A person needs to answer the latest question on the issue.';
  if (issue?.labels.includes('wait:batch') === true)
    return 'Follow the batch issue. Individual work resumes if the batch releases this issue.';
  return claim === undefined || claim === ''
    ? undefined
    : `${claim} has the reservation. Watch for a handoff or a release.`;
}

function trackingText({ entry, issue, tracking }: NextInput): string | undefined {
  if (!tracking || !issue || entry.kind !== 'Issue') return undefined;
  return issue.total > issue.completed
    ? 'Follow the unfinished child issues below. Their owners move each piece forward.'
    : 'The owner can check the scope and decide whether to close this tracking issue.';
}

function gateText({ issue, stage, skip }: NextInput): string | undefined {
  if (stage === 'approval') return 'A person must approve or reject the proposed decision.';
  const dependent = stage === 'no stage' || skip?.includes('dependenc') === true;
  return issue && issue.blockers.length > 0 && dependent
    ? 'Open the unfinished dependencies below. Check again when they close.'
    : undefined;
}

function queueText({ pull }: NextInput): string | undefined {
  return pull?.queued === true
    ? 'GitHub is checking the queued change. It can merge if those checks pass.'
    : undefined;
}

function openPullText({ issue, pull, stage }: NextInput): string | undefined {
  if (pull?.state !== 'OPEN') return undefined;
  const awaited = stage === 'code-review' || stage === 'merge' || !issue;
  const rows: readonly (readonly [boolean, string])[] = [
    [
      pull.draft,
      'The author can keep working on the draft. It needs to be ready before final review.',
    ],
    [
      pull.mergeable === 'CONFLICTING',
      'The conflicting changes need to be reconciled before merging.',
    ],
    [
      pull.checks === 'PENDING' && awaited,
      'Wait for the current automatic checks. If one fails, the developer investigates before the change can merge.',
    ],
    [
      ['ERROR', 'FAILURE'].includes(pull.checks),
      'Check the failed tests on the latest commit. The change needs passing checks before it can merge.',
    ],
    [
      pull.review === 'CHANGES_REQUESTED',
      'The author needs to address the review comments and request another review.',
    ],
    [
      stage === 'merge' && issue?.labels.includes('system-change') === true,
      'A person must merge this system change.',
    ],
  ];
  return rows.find(([applies]) => applies)?.[1];
}

function unstagedText({ entry, issue }: NextInput): string {
  if (entry.kind === 'PR')
    return 'Check the latest PR review and checks. No delivery stage has been recorded for this change.';
  const labels = issue?.labels ?? [];
  if (labels.includes('priority:hotfix'))
    return 'A free worker checks the history. A new unblocked hotfix without a PR can enter planning automatically.';
  return workflow(labels) === 'Process'
    ? 'Check the latest process request and its validation results. These tasks may have no delivery stage.'
    : 'Check the last handoff. A worker can restore a missing stage from history. New work without a handoff waits for intake.';
}

function stageText(input: NextInput): string | undefined {
  const { stage, skip } = input;
  if (stage === 'no stage') return unstagedText(input);
  if (skip !== undefined && skip !== '')
    return 'The picker skipped this work. Check the reported reason before trying again.';
  return stage === 'conflicting stages'
    ? 'Check the most recent handoff before correcting the conflicting labels.'
    : ROLES.get(stage);
}

export function nextStep(input: NextInput): string {
  return (
    settledText(input) ??
    holderText(input) ??
    trackingText(input) ??
    gateText(input) ??
    queueText(input) ??
    openPullText(input) ??
    stageText(input) ??
    'Check the latest recorded update for the next action.'
  );
}
