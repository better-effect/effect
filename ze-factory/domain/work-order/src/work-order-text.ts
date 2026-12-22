import type { OrderInput, WorkOrder, WorkState } from '@better-effect/zf-model';
import { baseCheckLine, ISSUE_FILE, MEASURE_INDEX } from './measure-kit.ts';
import { BODY_MAX } from './result.ts';
import { allowedMarkersOf } from '@better-effect/zf-process-rules';
import { RESUMED_FILE } from '@better-effect/zf-worktrees';

export type FollowUpCause =
  | {
      readonly kind: 'inputs';
      readonly asked: readonly string[];
      readonly files: readonly OrderInput[];
      readonly failed: readonly { readonly asked: string; readonly file: string }[];
      readonly scratch:
        | {
            readonly path: string;
            readonly base: string;
            readonly conflicts: readonly string[];
            readonly prepared: boolean;
          }
        | undefined;
    }
  | {
      readonly kind: 'gate';
      readonly gate: string;
      readonly log: string;
      readonly round: number;
      readonly free?: boolean;
    }
  | {
      readonly kind: 'refused';
      readonly lines: readonly string[];
      readonly effectsDone: number;
    };

export const GATES_RULE =
  'Run no gate yourself: no preflight, no `pnpm check` and no stub check. Run the tests of the files that you change. The agent-director runs the gates after your result and sends a failed gate back to you.';

export const WRITE_FIRST_RULE =
  'Work only in the worktree. Write other files only in the run folder.';
export const SCRATCH_END_TEXT =
  'The agent-director removes a scratch worktree at the end of the run, and first saves any change in it as a patch in the run folder. It keeps the room of your slot for the next order.';

export const READ_ONLY_FIRST_RULE = `Change no file of the repository. Use a scratch worktree only for measurements: the one that \`inputs/${MEASURE_INDEX}\` names, or the one that the agent-director makes for your \`scratch-worktree\` request. Write other files only in the run folder.`;

const RULES_BEFORE_HOST: readonly string[] = Object.freeze([
  'Do not call `gh`, also not through a command that calls it, such as `--issue` of the plan-base check. Do not push. Do not claim, beat, release or post. The agent-director does it from your result file.',
  'Read each process file from the main clone, not from the worktree. The copy in the worktree can be older: it can name a step that the agent-director does now.',
  'Commit in the worktree with the hooks and with explicit paths. No amend, no `--no-verify`, no stash, no reset.',
  'A step that tells you to post, to change a label, to open a PR or to push: write the effect into the result file in place of it.',
  'When you need a read of the tracker that the inputs do not hold: answer with the outcome `needs-input`.',
  'Never make a clone, a copy of the repository or a worktree, and never remove a worktree. The agent-director owns the worktrees.',
  'Give a token to no command. A worker session has no token.',
]);

const RULES_AFTER_HOST: readonly string[] = Object.freeze([
  GATES_RULE,
  'Write `result.json.tmp`, then rename it to `result.json`. Then end the turn.',
]);

export function mainCloneRuleOf(worktreePath: string): string {
  return `The main clone is read only for you. Run every git command and every file edit inside your worktree \`${worktreePath}\`: write \`git -C ${worktreePath} ...\`. Never stage, check out, restore or apply anything in the main clone.`;
}

export function orderRulesOf(
  worktreePath: string | null,
  hostRules: readonly string[],
): readonly string[] {
  return Object.freeze([
    worktreePath === null ? READ_ONLY_FIRST_RULE : WRITE_FIRST_RULE,
    ...RULES_BEFORE_HOST,
    ...(worktreePath === null ? [] : [mainCloneRuleOf(worktreePath)]),
    ...hostRules,
    ...RULES_AFTER_HOST,
  ]);
}

interface SwapExample {
  readonly to: string;
  readonly row: string;
}

function swapExampleOfState(state: WorkState): SwapExample | undefined {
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

export function swapExampleOf(state: WorkState): string | undefined {
  const example = swapExampleOfState(state);
  return example === undefined
    ? undefined
    : JSON.stringify({ kind: 'swap-state-label', from: state, to: example.to, row: example.row });
}

const NONE = 'none';

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').replaceAll('`', "'").trim();
}

function whoLines(order: WorkOrder): readonly string[] {
  const round = order.round === null ? NONE : String(order.round);
  return [
    '## Who you are',
    '',
    `You are worker ${order.agentId}, model ${order.model}, vendor ${order.vendor}. This is run ${order.runId} on issue #${String(order.issue.number)} "${oneLine(order.issue.title)}" (${order.issue.url}) of ${order.repository}, state \`${order.state}\`, round ${round}.`,
    'The agent-director claimed this item for you and beats the claim while you work. It posts nothing that your result file does not ask for.',
  ];
}

function measured(order: WorkOrder): OrderInput | undefined {
  return order.inputs.find((item) => item.name === MEASURE_INDEX);
}

function resumedLines(order: WorkOrder): readonly string[] {
  const found = order.inputs.find((item) => item.name === RESUMED_FILE);
  return found === undefined
    ? []
    : [
        `The worktree holds work of an earlier run that did not finish. Read \`${found.path}\` first. Continue from that work. Do not start again. Never reset, clean or delete the worktree.`,
      ];
}

function whereLines(order: WorkOrder): readonly string[] {
  const { worktree, pull } = order;
  const lines: string[] = ['## Where you work', ''];
  const index = measured(order);
  if (worktree === null && index !== undefined) {
    lines.push(
      `No worktree of your own: this run is read only. Read the code in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. The agent-director made a scratch worktree and ran the measurements of this stage in it: \`${index.path}\` names the worktree. To run a command that builds, tests, installs or writes a file, use that scratch worktree. When it is missing, answer with the outcome \`needs-input\` and the request \`scratch-worktree\`.`,
    );
  } else if (worktree === null) {
    lines.push(
      `No worktree: this run is read only. Read the code in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. To run a command that builds, tests, installs or writes a file, answer with the outcome \`needs-input\` and the request \`scratch-worktree\`.`,
    );
  } else {
    const target = pull?.branch ?? `issue-${String(order.issue.number)}`;
    const where =
      worktree.branch === null
        ? `detached (the agent-director pushes it to \`${target}\`)`
        : `on the branch \`${worktree.branch}\``;
    lines.push(
      `Your worktree is \`${worktree.path}\`, ${where}, at \`${worktree.baseSha}\`. It is installed and built, and its hooks are installed.`,
      ...resumedLines(order),
    );
  }
  if (pull !== null) {
    lines.push(
      `The PR is #${String(pull.number)} on \`${pull.branch}\`, head \`${pull.headSha}\`, ${pull.draft ? 'a draft' : 'ready for review'}.`,
    );
  }
  lines.push(
    `The run folder is \`${order.runDir}\`. Write each body of an effect into \`${order.runDir}/bodies/\`.`,
  );
  return lines;
}

function factLines(order: WorkOrder): readonly string[] {
  const { facts } = order;
  const marker = facts.newestMarker;
  const newest =
    marker === null
      ? `Newest marker: ${NONE}`
      : `Newest marker: \`${marker.key}\` on the ${marker.on === 'pr' ? 'PR' : 'issue'}, ${marker.createdAt}: \`${oneLine(marker.firstLine)}\` (${marker.url})`;
  const blockers = facts.blockers
    .map((b) => `#${String(b.number)}${b.decision ? ' (decision)' : ''}`)
    .join(', ');
  const lines = [
    `- Stage label: \`${facts.stageLabel}\``,
    `- ${newest}`,
    `- Merge state: ${facts.mergeState ?? NONE}`,
    `- Failed checks: ${facts.failedChecks.length === 0 ? NONE : facts.failedChecks.join(', ')}. Checks that still run: ${String(facts.runningChecks)}`,
    `- Frozen commit: ${facts.frozenSha ?? NONE}`,
  ];
  if (facts.independence !== null) {
    lines.push(
      `- Independence of your review: ${facts.independence}. Write it as it stands into the third line of your verdict. The agent-director already judged who may review this item, with the caps of this run. Do not judge the vendor rule again, and do not refuse this review for its independence.`,
    );
  }
  lines.push(`- Blockers: ${blockers === '' ? NONE : blockers}`);
  if (facts.continues !== null) {
    lines.push(
      `- You continue run ${facts.continues.runId} at the step \`${facts.continues.step}\`, last pushed commit ${facts.continues.head}.`,
    );
  }
  return lines;
}

function commentLines(order: WorkOrder): readonly string[] {
  return [
    `- A \`comment\` effect has \`on\`, \`marker\` and \`bodyFile\`. \`marker\` is a key from this list, never the text of a marker: ${allowedMarkersOf(order.state).join(', ')}. The key \`none\` is for a comment that starts with no marker word.`,
    '- `bodyFile` is a path relative to the run folder, for example `bodies/settled.md`. The first line of that file is the text that `ai-sdlc/common-knowledge/tracker/markers.md` gives for the key.',
    '- Example of a comment effect: `{"kind":"comment","on":"issue","marker":"settled","bodyFile":"bodies/settled.md"}`. The file `bodies/settled.md` starts with the line `SETTLED by DL-27: answer-plan-findings` and holds the text of the comment below it.',
  ];
}

function directorLines(order: WorkOrder): readonly string[] {
  return [
    '- The agent-director sets `worker`, `planner`, `reviewer`, `model` and `round` of a marker line, and the same fields in the description of a `verdict-status`. You may write any value there. It sets the `sha` of `RED READY` and `GREEN READY` from the `push` effect of the same result: put that `push` before the marker. A run with commits that are not pushed and no `push` before the marker is refused. It also writes a comment on the one issue or PR that fits the marker, and it uses the one row of the transition table that fits your `from` and `to` and releases the same way. It never sets a claim of yours, such as the `sha` of a verdict: it checks that.',
    `- A result writes only to issue #${String(order.issue.number)} and to its PR. To say something about another issue, put it in the body of a comment or in \`summary\`. The agent-director refuses an effect on another issue.`,
    '- When the branch, the plan and the item contradict each other so that the work cannot be done, the outcome is `blocked` with the cause in `cause`. It is not `failed`.',
  ];
}

function swapLines(order: WorkOrder): readonly string[] {
  const example = swapExampleOf(order.state);
  if (example === undefined || !order.allowedEffects.includes('swap-state-label')) return [];
  return [
    `- A \`swap-state-label\` effect has \`from\`, \`to\` and \`row\`. \`from\` and \`to\` are bare stage names: write \`${order.state}\`, never \`stage:${order.state}\`. The agent-director refuses a name with the \`stage:\` prefix. \`row\` is a key of the transition table in \`inputs/transitions.md\`.`,
    `- Example of a swap effect: \`${example}\`. Put the comment effect of the marker of the row before it.`,
  ];
}

function bodyLines(): readonly string[] {
  return [
    `- A body file holds 1 to ${String(BODY_MAX)} bytes. The agent-director refuses a file that is empty or larger, and it never cuts a file. When a text is larger, shorten it until the file fits: this holds for a plan too. Check the size of the file before you write the result file.`,
  ];
}

function measureLines(order: WorkOrder): readonly string[] {
  if (measured(order) === undefined) return [];
  return [
    '',
    `The agent-director ran the measurements above before it wrote this order. Read these files first. Run a measurement again only after you change the plan text.`,
    `To run the plan-base check again, run it on the saved body of the issue, from the root of the scratch worktree: \`${baseCheckLine(`${order.runDir}/inputs/${ISSUE_FILE}`)}\`. Never use \`--issue\`: it calls \`gh\`.`,
  ];
}

function answerLines(order: WorkOrder): readonly string[] {
  const lines = [
    '## How you answer',
    '',
    `Write \`${order.runDir}/result.json.tmp\`, rename it to \`${order.resultFile}\`, then end your turn. The schema is \`${order.resultSchema}\`.`,
    '',
    `- \`version\` 1, \`runId\` \`${order.runId}\`.`,
    '- `outcome` with `releaseReason`: `completed` with `done`; `handed-off` with `handoff` or `waiting`; `blocked` with `blocked`; `failed` with `stopped`; `paused` and `needs-input` with none.',
    '- `step`: the responsibility file that you worked in last, without `.md`. `summary`: at most 500 characters. `cause`: why, for `blocked`, `paused`, `failed`.',
    `- \`effects\`: in order, at most 30, of these kinds only: ${order.allowedEffects.join(', ')}. Never \`claim\`, \`released\` or \`trace\`.`,
    ...commentLines(order),
    ...swapLines(order),
    ...directorLines(order),
    ...bodyLines(),
    `- \`requests\`, only with \`needs-input\`, at most 10: \`issue\` or \`pr\` with \`number\`; \`search\` with \`query\`; \`failed-log\` with \`run\`; \`scratch-worktree\` with \`base\` \`origin/main\`, \`issue-branch\` or \`issue-branch-merged-with-main\`. At most ${String(order.limits.inputRounds)} rounds in this run.`,
    '- `trace.read`: each process file that you read, in order. `trace.offPath`: each place where a file did not say what to do: `guess`, `search` or `stop`, the file, what was missing.',
  ];
  if (order.state !== 'decide') {
    lines.push(
      '- A `needs-input` result holds no effect: the agent-director refuses it. Keep each effect for the result that you write after the inputs come.',
    );
  }
  if (order.state === 'red') {
    lines.push('- `expectedRedFailures`: true when your tests fail on purpose.');
  }
  if (order.state === 'decide') {
    lines.push(
      `- Your first result has the outcome \`needs-input\` and exactly: one \`comment\` with the marker \`pick\`, one \`add-label\` \`picked-by:${order.vendor}\`, one request \`issue ${String(order.issue.number)}\`. The agent-director posts your pick, then gives you the comments of the issue. Your second result ends the run.`,
    );
  }
  lines.push(
    `- After your result the agent-director runs the gates. A failed gate comes back to you as a follow-up, at most ${String(order.limits.gateRounds)} times.`,
  );
  return lines;
}

export function renderOrder(order: WorkOrder): string {
  const sections: (readonly string[])[] = [
    [`# Work order ${order.runId}`, ''],
    whoLines(order),
    ['', ...whereLines(order)],
    [
      '',
      '## What you do',
      '',
      `Read \`${order.mainClone}/${order.entry.path}\` and follow it from there.`,
      `The agent-director already took these lines with the data of the tracker: ${oneLine(order.entry.line)}.`,
      '',
      ...factLines(order),
    ],
    [
      '',
      '## Your inputs',
      '',
      ...(order.inputs.length === 0
        ? [NONE]
        : order.inputs.map((input) => `- \`${input.path}\`: ${input.what}`)),
      ...measureLines(order),
    ],
    ['', '## Rules', '', ...order.rules.map((rule, at) => `${String(at + 1)}. ${rule}`)],
    ['', ...answerLines(order)],
  ];
  return `${sections.flat().join('\n')}\n`;
}

function inputsPart(cause: Extract<FollowUpCause, { kind: 'inputs' }>): readonly string[] {
  const lines = [
    `You asked for: ${cause.asked.join(', ')}. The agent-director did it:`,
    ...cause.files.map((file) => `- \`${file.path}\`: ${file.what}`),
    ...cause.failed.map(
      (item) =>
        `- \`${item.file}\`: the request \`${item.asked}\` failed; the file holds the error. Decide without that input.`,
    ),
  ];
  if (cause.scratch !== undefined) {
    const { path, base, conflicts, prepared } = cause.scratch;
    const state = prepared ? 'installed and built' : 'not installed and not built';
    const stopped =
      conflicts.length === 0
        ? ''
        : ` The merge of main stopped with conflicts in: ${conflicts.join(', ')}. Take the side of main in each of them, install, and run the generators again.`;
    lines.push(
      `- Your scratch worktree is \`${path}\`, detached at \`${base}\`, ${state}.${stopped} ${SCRATCH_END_TEXT}`,
    );
  }
  return lines;
}

function refusedPart(cause: Extract<FollowUpCause, { kind: 'refused' }>): readonly string[] {
  const done =
    cause.effectsDone === 0
      ? 'No effect is done.'
      : `The first ${String(cause.effectsDone)} effects are done: put them first again, unchanged and in the same order. The agent-director does not do them twice. Change only the refused effect and the effects after it.`;
  return [`Your result was refused: ${cause.lines.join(' ')}`, done];
}

function freeGatePart(
  order: WorkOrder,
  cause: Extract<FollowUpCause, { kind: 'gate' }>,
): readonly string[] {
  const where = order.worktree === null ? '' : ` -C ${order.worktree.path}`;
  const place = order.worktree === null ? ' in your worktree' : '';
  return [
    `${cause.gate}. Its log is \`${cause.log}\`.`,
    `This round does not count against the ${String(order.limits.gateRounds)} rounds of your order: the fault is the tool of your branch, not your change. Each gate has one such free round in a run.`,
    `Merge \`origin/main\` into your branch: run \`git${where} fetch origin main\` and \`git${where} merge origin/main\`${place}, resolve each conflict, and commit with the hooks. This is the one case where a branch behind main is a blocker: in every other case a branch behind main is no blocker.`,
    'No effect of your result is done, because the gates run before the first effect. Keep each effect in the result that you write again.',
  ];
}

function partOf(order: WorkOrder, cause: FollowUpCause): readonly string[] {
  switch (cause.kind) {
    case 'inputs':
      return inputsPart(cause);
    case 'refused':
      return refusedPart(cause);
    case 'gate':
      return cause.free === true
        ? freeGatePart(order, cause)
        : [
            `The gate \`${cause.gate}\` failed after your result (round ${String(cause.round)} of ${String(order.limits.gateRounds)}). Its log is \`${cause.log}\`. Repair the cause in your worktree.`,
            'No effect of your result is done, because the gates run before the first effect. Keep each effect in the result that you write again.',
          ];
    default:
      return cause satisfies never;
  }
}

export function renderFollowUp(order: WorkOrder, k: number, cause: FollowUpCause): string {
  const part = partOf(order, cause);
  return `${[
    `# Work order ${order.runId}, round ${String(k)}`,
    '',
    ...part,
    '',
    `Your earlier result is \`${order.runDir}/result-${String(k - 1)}.json\`. Go on from where you stopped. Write \`result.json\` again, as "How you answer" of \`work-order.md\` says.`,
  ].join('\n')}\n`;
}
