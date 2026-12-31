import { allowedTarget, isWorkflow, STAGES, WORKFLOWS } from '@better-effect/tools-pick';
import type {
  EffectKind,
  ResultEffect,
  ResultFile,
  WorkOrder,
  WorkState,
} from '@better-effect/zf-model';

export const EVIDENCE_EFFECTS: readonly EffectKind[] = Object.freeze([
  'swap-state-label',
  'queue-pr',
  'enqueue-pr',
  'close-issue',
  'push',
]);

interface SwapExample {
  readonly to: string;
  readonly row: string;
}
interface BodyExample {
  readonly file: string;
  readonly lines: readonly string[];
}
interface Example {
  readonly step: string;
  readonly summary: string;
  readonly verification: string;
  readonly effects: readonly ResultEffect[];
  readonly bodies: readonly BodyExample[];
}

export function swapExampleOfState(state: WorkState): SwapExample | undefined {
  switch (state) {
    case 'plan':
      return { to: 'plan-review', row: 'plan-handoff' };
    case 'plan-review':
      return { to: 'plan', row: 'plan-changes' };
    case 'red':
      return { to: 'red-review', row: 'red-handoff' };
    case 'red-review':
      return { to: 'red', row: 'tests-changes' };
    case 'green':
      return { to: 'code-review', row: 'green-handoff' };
    case 'code-review':
      return { to: 'green', row: 'code-changes' };
    case 'merge':
      return { to: 'green', row: 'merge-return' };
    case 'decide':
      return undefined;
    default:
      return state satisfies never;
  }
}

function swapOf(state: WorkState): readonly ResultEffect[] {
  const example = swapExampleOfState(state);
  return example === undefined
    ? []
    : [{ kind: 'swap-state-label', from: state, to: example.to, row: example.row }];
}

export function swapExampleOf(state: WorkState): string | undefined {
  const [swap] = swapOf(state);
  return swap === undefined ? undefined : JSON.stringify(swap);
}

function roundOf(order: WorkOrder): string {
  return String(order.round ?? 1);
}

function comment(on: 'issue' | 'pr', marker: string, bodyFile: string): ResultEffect {
  return { kind: 'comment', on, marker, bodyFile };
}

function readyLine(order: WorkOrder, word: string, role: string, sha = ''): string {
  return `${word} round=${roundOf(order)} ${role}=${order.agentId} model=${order.model}${sha}`;
}

function planExample(order: WorkOrder): Example {
  return {
    step: 'hand-off-a-plan',
    summary: '<what the plan changes, in one or two sentences>',
    verification:
      '<your evidence: the issue and the files that you read, the exit code in inputs/plan-base-check.txt, each report that you asked for with its counts>',
    effects: [
      { kind: 'edit-issue-body', bodyFile: 'bodies/plan.md' },
      comment('issue', 'plan-ready', 'bodies/plan-ready.md'),
      ...swapOf(order.state),
    ],
    bodies: [
      { file: 'bodies/plan.md', lines: ['<the whole new body of the issue: the plan>'] },
      { file: 'bodies/plan-ready.md', lines: [readyLine(order, 'PLAN READY', 'planner')] },
    ],
  };
}

function verdictShaOf(order: WorkOrder): string {
  if (order.state === 'plan-review') return '-';
  if (order.state === 'code-review' && order.pull !== null) return order.pull.headSha;
  return '<the sha= of the newest RED READY marker>';
}

function verdictBody(order: WorkOrder): BodyExample {
  return {
    file: 'bodies/verdict.md',
    lines: [
      'VERDICT: CHANGES_REQUESTED',
      `ROUND: ${roundOf(order)}`,
      `stage=${order.state} round=${roundOf(order)} reviewer=${order.agentId} model=${order.model} sha=${verdictShaOf(order)}`,
      '',
      '<the findings>',
    ],
  };
}

const REVIEW_READS: Readonly<Partial<Record<WorkState, string>>> = Object.freeze({
  'plan-review':
    '<your evidence: the files of the plan that you read, the exit code in inputs/plan-base-check.txt, each report that you asked for with its counts>',
  'red-review':
    '<your evidence: the specs that you read, and the counts and the error types in inputs/test-report.md>',
  'code-review':
    '<your evidence: the files of the diff that you read, the test checks of the head in inputs/pr-checks.json, the logs that inputs/gate-logs/index.md lists>',
});

function reviewExample(order: WorkOrder): Example {
  const status: readonly ResultEffect[] =
    order.state === 'code-review'
      ? [
          {
            kind: 'verdict-status',
            state: 'failure',
            description: `CHANGES REQUESTED round ${roundOf(order)} by ${order.model}`,
          },
        ]
      : [];
  return {
    step: 'request-changes',
    summary: '<the verdict and the count of the findings>',
    verification: REVIEW_READS[order.state] ?? '',
    effects: [
      comment(
        order.state === 'plan-review' ? 'issue' : 'pr',
        'verdict-changes-requested',
        'bodies/verdict.md',
      ),
      ...status,
      ...swapOf(order.state),
    ],
    bodies: [verdictBody(order)],
  };
}

function openPull(order: WorkOrder): readonly ResultEffect[] {
  return order.pull === null
    ? [{ kind: 'open-pr', draft: order.state === 'red', bodyFile: 'bodies/pr.md' }]
    : [];
}

function pullBody(order: WorkOrder): readonly BodyExample[] {
  return order.pull === null
    ? [{ file: 'bodies/pr.md', lines: [`Closes #${String(order.issue.number)}`] }]
    : [];
}

export function changeBaseOf(order: WorkOrder): string | undefined {
  return order.workflow === undefined || STAGES[order.state]?.code !== true
    ? undefined
    : order.worktree?.baseSha;
}

function redExample(order: WorkOrder): Example {
  return {
    step: 'hand-off-failing-tests',
    summary: '<which new cases fail, and why>',
    verification:
      '<your evidence: the files that you read, the new cases, and the error that each case gives and why. Name no gate result>',
    effects: [
      { kind: 'push' },
      ...openPull(order),
      comment('issue', 'tests-ready', 'bodies/ready.md'),
      ...swapOf(order.state),
    ],
    bodies: [
      ...pullBody(order),
      {
        file: 'bodies/ready.md',
        lines: [readyLine(order, 'RED READY', 'worker', ' sha=none')],
      },
    ],
  };
}

function greenExample(order: WorkOrder): Example {
  const ready: readonly ResultEffect[] =
    order.pull?.draft === true ? [{ kind: 'mark-pr-ready' }] : [];
  return {
    step: 'hand-off-an-implementation',
    summary: '<what the change does>',
    verification:
      '<your evidence: the files that you read, the frozen specs that the change answers, and each report that you read with its counts. Name no gate result>',
    effects: [
      { kind: 'push' },
      ...openPull(order),
      ...ready,
      comment('issue', 'implementation-ready', 'bodies/ready.md'),
      ...swapOf(order.state),
    ],
    bodies: [
      ...pullBody(order),
      {
        file: 'bodies/ready.md',
        lines: [readyLine(order, 'GREEN READY', 'worker', ' sha=none')],
      },
    ],
  };
}

function mergeExample(order: WorkOrder): Example {
  const head = order.pull?.headSha ?? '<the approved head sha>';
  return {
    step: 'queue-a-merge',
    summary: '<the PR and the head that you queue>',
    verification:
      '<your evidence: the approving verdict and its head, the checks, the open threads>',
    effects: [{ kind: 'queue-pr' }, comment('issue', 'queued', 'bodies/queued.md')],
    bodies: [{ file: 'bodies/queued.md', lines: [`QUEUED sha=${head}`] }],
  };
}

function decideExample(order: WorkOrder): Example {
  return {
    step: 'pick-an-option',
    summary: '<the option that you picked>',
    verification: '',
    effects: [
      comment('issue', 'pick', 'bodies/pick.md'),
      { kind: 'add-label', label: `picked-by:${order.vendor}` },
    ],
    bodies: [
      {
        file: 'bodies/pick.md',
        lines: [
          `PICK option=<id> vendor=${order.vendor} model=${order.model} run=${order.runId} order=<ids in the shown order, with commas> confidence=<low|medium|high>: <reason>`,
        ],
      },
    ],
  };
}

function exampleOf(order: WorkOrder): Example {
  switch (order.state) {
    case 'plan':
      return planExample(order);
    case 'plan-review':
    case 'red-review':
    case 'code-review':
      return reviewExample(order);
    case 'red':
      return redExample(order);
    case 'green':
      return greenExample(order);
    case 'merge':
      return mergeExample(order);
    case 'decide':
      return decideExample(order);
    default:
      return order.state satisfies never;
  }
}

function endOf(order: WorkOrder): Partial<ResultFile> & Pick<ResultFile, 'outcome'> {
  if (order.state === 'decide') {
    return {
      outcome: 'needs-input',
      requests: [{ kind: 'issue', number: order.issue.number }],
    };
  }
  return {
    outcome: 'handed-off',
    releaseReason: order.state === 'merge' ? 'waiting' : 'handoff',
  };
}

export function needsEvidence(order: WorkOrder): readonly EffectKind[] {
  return order.workflow === undefined
    ? []
    : EVIDENCE_EFFECTS.filter((kind) => order.allowedEffects.includes(kind));
}

export function exampleResultOf(order: WorkOrder): ResultFile {
  const example = exampleOf(order);
  const { outcome, ...end } = endOf(order);
  const base = changeBaseOf(order);
  const proven = needsEvidence(order).length > 0 && example.verification !== '';
  return {
    version: 1,
    runId: order.runId,
    outcome,
    ...end,
    step: example.step,
    summary: example.summary,
    ...(proven ? { verification: example.verification } : {}),
    ...(order.state === 'red' ? { expectedRedFailures: true } : {}),
    ...(base === undefined
      ? {}
      : { change: { base, message: '<one commit subject on one line, at most 200 characters>' } }),
    effects: example.effects.filter((effect) => order.allowedEffects.includes(effect.kind)),
    trace: { read: order.pack === undefined ? [order.entry.path] : [], offPath: [] },
  };
}

export function exampleBodiesOf(order: WorkOrder): readonly BodyExample[] {
  return exampleOf(order).bodies;
}

function proofOf(order: WorkOrder): string {
  const name = order.workflow?.name ?? '';
  return isWorkflow(name) ? ` This work needs: ${WORKFLOWS[name].proof}` : '';
}

export function evidenceLines(order: WorkOrder): readonly string[] {
  const kinds = needsEvidence(order);
  return kinds.length === 0
    ? []
    : [
        `- \`verification\`: REQUIRED in each result that holds one of the effects ${kinds.map((kind) => `\`${kind}\``).join(', ')}. A top-level field, 1 to 2000 characters: what you read and which report shows it. The agent-director refuses such a result without it.${proofOf(order)}`,
      ];
}

const NO_EDIT_LINE = 'When you changed no file of the worktree, leave `change` out.';

const APPROVALS: Readonly<Partial<Record<WorkState, string>>> = Object.freeze({
  'red-review':
    'To approve: the marker `verdict-approved` with the first line `VERDICT: APPROVED`, then `edit-pr-body` with the whole body of `inputs/pr.json` where line 2 is `RED-SHA: <the sha of your verdict>`, then the swap to `green` with the row `tests-approve`.',
  'code-review':
    'To approve: the marker `verdict-approved` with the first line `VERDICT: APPROVED`, then `verdict-status` with the state `success`, then `rerun-verdict`, then the swap to `merge` with the row `code-approve` and the release reason `waiting`.',
  merge:
    'To return the PR: the marker of the cause, then the swap to `green` with the row `merge-return` and the release reason `handoff`.',
  decide:
    'The second result has no request. It holds the effects that come after the pick, or none, and ends the run.',
});

function skipsRed(order: WorkOrder): boolean {
  const { workflow } = order;
  if (workflow === undefined) return true;
  const { name } = workflow;
  return isWorkflow(name) && allowedTarget(name, 'plan-review', 'plan-approve-no-red', 'green');
}

function planApprovalOf(order: WorkOrder): string {
  const noRed = skipsRed(order)
    ? ' (to `green` with the row `plan-approve-no-red` when the plan lists no RED files)'
    : '';
  return `To approve: the marker \`verdict-approved\` with the first line \`VERDICT: APPROVED\`, and the swap to \`red\` with the row \`plan-approve\`${noRed}.`;
}

function otherOf(order: WorkOrder): string | undefined {
  if (order.state === 'plan-review') return planApprovalOf(order);
  return changeBaseOf(order) === undefined ? APPROVALS[order.state] : NO_EDIT_LINE;
}

function otherLines(order: WorkOrder): readonly string[] {
  const other = otherOf(order);
  return [
    ...(other === undefined ? [] : [`- ${other}`]),
    '- `blocked`: `releaseReason` `blocked`, a `cause`, and one record in `effects`: `add-dependency`, a `comment` with the marker `question`, or a `comment` with the marker `needs-a-person` and then `add-label` with `wait:owner`.',
    ...(order.state === 'decide'
      ? []
      : [
          '- `needs-input`: no `releaseReason`, `"effects": []`, and `requests`, for example `[{"kind":"issue","number":12}]`.',
        ]),
  ];
}

function bodyLinesOf(body: BodyExample): readonly string[] {
  return [`\`${body.file}\` starts with:`, '```', ...body.lines, '```'];
}

export function exampleLines(order: WorkOrder): readonly string[] {
  return [
    '',
    '### A full valid result of this state',
    '',
    'Copy the form. Replace each text in `<...>` with the facts of your run.',
    '',
    '```json',
    JSON.stringify(exampleResultOf(order), undefined, 2),
    '```',
    '',
    ...exampleBodiesOf(order).flatMap(bodyLinesOf),
    '',
    'The other outcomes:',
    '',
    ...otherLines(order),
  ];
}
