import { LOCAL_GATE_NAMES } from '@better-effect/zf-model';
import type { WorkOrder } from '@better-effect/zf-model';
import { SESSION_CHECK_START } from './session-check-rule.ts';

const CASE_LINE =
  '- For each new case, name in the body of the ready marker one wrong implementation that the case must fail, in the form `<case id>: rejects <wrong implementation>`. Examples: a function that does nothing, one that handles only the first element, one that ignores an option. When that implementation passes the case, change the case before you hand off: red review sends such a case back.';
const PULL_BODY_LINE =
  '- When your change adds, removes or renames a case, add the effect `edit-pr-body` with the whole body of `inputs/pr.json` and the new list of cases and counts. Keep line 1 and the `RED-SHA` line, when it has one, as they are.';
const RUN_PLACE_LINE =
  '- A `run-tests` or `run-target` request with no `at`, no `base` and no `patch` runs in your worktree as it is now, with your edits that nobody committed. With a `patch`, a `base`, or an `at` that is not the head of your worktree, it runs in a scratch worktree of pushed commits only.';
const RENAME_LINE =
  '- Rename by hand in each file that the plan lists. The type check of the gates proves the result.';
const STATIC_CHECK_LINE =
  '- Before the first `change` with your edits, end one turn with `needs-input`, no `change` and these `run-target` requests: `typecheck` and `lint` for each project that you edited, and `changed-lint` for the project `tools`, with no `base` and no `patch`. Repair each finding, then send the `change`. A finding that a gate reports costs a commit and a whole gate round.';

function hasSessionCheck(order: WorkOrder): boolean {
  return order.rules.some((rule) => rule.startsWith(SESSION_CHECK_START));
}

export function codeOrderLines(order: WorkOrder): readonly string[] {
  const { state, pull, worktree } = order;
  if ((state !== 'red' && state !== 'green') || worktree === null) return [];
  return [
    ...(state === 'red' ? [CASE_LINE] : []),
    ...(state === 'red' && pull !== null ? [PULL_BODY_LINE] : []),
    RUN_PLACE_LINE,
    RENAME_LINE,
    ...(hasSessionCheck(order) ? [] : [STATIC_CHECK_LINE]),
  ];
}

const REPEAT_LINE =
  '- Check each open finding of the last round on this head before you repeat it.';
const REVIEW_STATES: readonly WorkOrder['state'][] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

export function reviewRoundLines(order: WorkOrder): readonly string[] {
  return REVIEW_STATES.includes(order.state) && (order.round ?? 1) > 1 ? [REPEAT_LINE] : [];
}

export function reviewFileLines(order: WorkOrder): readonly string[] {
  if (!order.allowedEffects.includes('review')) return [];
  const example = {
    commit_id: order.pull?.headSha ?? '<the head sha of the PR>',
    event: 'COMMENT',
    body: '<the summary>',
    comments: [{ path: '<file>', line: 12, side: 'RIGHT', body: '<the finding>' }],
  };
  return [
    `- The \`file\` of a \`review\` effect is a JSON file with exactly these keys, for example \`bodies/review.json\`: \`${JSON.stringify(example)}\`. \`event\` is always \`COMMENT\`, \`side\` is always \`RIGHT\`, and \`line\` is an integer: the line of the file at that commit.`,
  ];
}

const NOT_NAMED: readonly string[] = Object.freeze(['preflight', 'repo-checks']);

export function gateNamesOf(state: WorkOrder['state']): string | undefined {
  return state === 'red' || state === 'green'
    ? LOCAL_GATE_NAMES[state].filter((name) => !NOT_NAMED.includes(name)).join(', ')
    : undefined;
}

export function ownIssueText(order: WorkOrder): string {
  return order.state === 'decide'
    ? ''
    : ` (\`issue\` with ${String(order.issue.number)}, the issue of this run, reads its inputs from the tracker again: use it when an input holds an \`error\`)`;
}

export function baseText(order: WorkOrder): string {
  return order.state === 'plan'
    ? ' For the product code and for the `Base:` line of the plan, take that worktree and its commit. The commit of the main clone counts only for the process files.'
    : '';
}
