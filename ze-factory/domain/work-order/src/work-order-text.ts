import { preparedText } from './prepare-steps.ts';
import { CHANGE_HANDOFF_LINE, CODE_CHANGE_TEXT } from './change-handoff-text.ts';
import { workflowCheck, isWorkflow, STAGES } from '@better-effect/tools-pick';
import { NO_LIMIT } from '@better-effect/zf-model';
import type { OrderInput, WorkOrder } from '@better-effect/zf-model';
import {
  baseText,
  codeOrderLines,
  gateNamesOf,
  ownIssueText,
  reviewFileLines,
} from './code-order-lines.ts';
import { failedChecksText } from './failed-checks.ts';
import { GATE_LOG_INDEX } from './gate-log-inputs.ts';
import { MEASURE_INDEX } from './measure-kit.ts';
import { LIST_NOTE } from './input-cut.ts';
import { changeBaseOf, evidenceLines, exampleLines, swapExampleOf } from './result-example.ts';
import { mainConflictLines } from './main-conflict.ts';
import { mergedMainLines } from './merged-main-text.ts';
import { BODY_MAX } from './result-files.ts';
import { packLines, routeSteps } from '@better-effect/zf-process-rules';
import type { StatePack } from '@better-effect/zf-process-rules';
import { PREPARE_FAULT_FILE, RESUMED_FILE } from '@better-effect/zf-worktrees';
import { DATA_RULE } from './order-rules.ts';
import { markerLines } from './marker-lines.ts';
import { pointerLines } from './pointer-lines.ts';
import { TEST_REPORT_FILE } from './test-report.ts';
import { threadLines } from './thread-lines.ts';

const NONE = 'none';

function inRunFolder(order: WorkOrder, path: string): string {
  const folder = `${order.runDir}/`;
  return path.startsWith(folder) ? path.slice(folder.length) : path;
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').replaceAll('`', "'").trim();
}

const TITLE_MAX = 200;

function titleLine(text: string): string {
  const line = oneLine(text);
  return line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX)} [cut]`;
}

function whoLines(order: WorkOrder): readonly string[] {
  const round = order.round === null ? NONE : String(order.round);
  return [
    '## Who you are',
    '',
    `You are worker ${order.agentId}, model ${order.model}, vendor ${order.vendor}. This is run ${order.runId} on issue #${String(order.issue.number)} "${titleLine(order.issue.title)}" (${order.issue.url}) of ${order.repository}, state \`${order.state}\`, round ${round}.`,
    'The agent-director claimed this item for you and beats the claim while you work. It posts nothing that your result file does not ask for.',
  ];
}

function inputLine(order: WorkOrder, input: OrderInput): string {
  const size = input.bytes === undefined ? '' : ` (${String(input.bytes)} bytes)`;
  return `- \`${inRunFolder(order, input.path)}\`${size}: ${input.what}`;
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

function prepareFaultLines(order: WorkOrder): readonly string[] {
  const found = order.inputs.find((item) => item.name === PREPARE_FAULT_FILE);
  return found === undefined
    ? []
    : [
        `The prepare failed on your branch: fix it. Read \`${found.path}\` first. It names the files of your branch that broke the build. Fix them and commit before the step of your order.`,
      ];
}

function pullLines(order: WorkOrder): readonly string[] {
  const { pull } = order;
  if (pull === null)
    return NO_PR_STATES.includes(order.state) ? ['No PR exists for this item yet.'] : [];
  return [
    `The PR is #${String(pull.number)} on \`${pull.branch}\`, head \`${pull.headSha}\`, ${pull.draft ? 'a draft' : 'ready for review'}.`,
  ];
}

function behindLines(order: WorkOrder): readonly string[] {
  const behind = order.worktree?.behindMain ?? 0;
  const conflicts = mainConflictLines(order);
  if (conflicts.length > 0) return conflicts;
  if (behind <= 0) return [];
  const commits = `${String(behind)} commits behind origin/main`;
  return order.allowedEffects.includes('push')
    ? [
        `Your worktree is ${commits}. The agent-director only fast-forwards it, and a branch with commits of its own is not moved, so this is no sign of a conflict. Do not merge main yourself: a commit or a merge that you make moves the head, and the agent-director ends the run. The gate main-merge checks that your head merges with main, and it names each conflict in a follow-up.`,
      ]
    : [`The worktree is ${commits}.`];
}

function whereLines(order: WorkOrder, steps?: readonly string[]): readonly string[] {
  const { worktree, pull } = order;
  const lines: string[] = ['## Where you work', ''];
  const index = measured(order);
  if (worktree === null && index !== undefined) {
    lines.push(
      `No worktree of your own: this run is read only. Read the code in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. The agent-director made a scratch worktree and ran the measurements of this stage in it: \`${index.path}\` names the worktree and its commit of \`origin/main\`. Read the supplied measurements only.${baseText(order)} If absent, request a scratch-worktree from the director.`,
    );
  } else if (worktree === null) {
    lines.push(
      `No worktree: this run is read only. Read the code in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. For a missing snapshot, answer with the outcome \`needs-input\` and the request \`scratch-worktree\`.`,
    );
  } else {
    const target = pull?.branch ?? `issue-${String(order.issue.number)}`;
    const pushes = order.allowedEffects.includes('push');
    const detached = pushes
      ? `detached (the agent-director pushes it to \`${target}\`)`
      : 'detached; nothing in it is pushed';
    const where = worktree.branch === null ? detached : `on the branch \`${worktree.branch}\``;
    lines.push(
      `Your worktree is \`${worktree.path}\`, ${where}, at \`${worktree.baseSha}\`. ${preparedText(steps)}`,
      ...behindLines(order),
      ...mergedMainLines(order),
      ...resumedLines(order),
      ...prepareFaultLines(order),
    );
  }
  lines.push(...pullLines(order));
  lines.push(
    `The run folder is \`${order.runDir}\`. Write each body of an effect into \`${order.runDir}/bodies/\`.`,
  );
  return lines;
}

const NO_PR_STATES: readonly string[] = Object.freeze(['red', 'green', 'code-review', 'merge']);
const CI_NOTES: Readonly<Record<string, string>> = Object.freeze({
  red: ' The gate red-proof runs only the specs that your RED commits change. Each new case must fail on a stub or on an assertion. The full preflight runs in CI at GREEN.',
  green:
    ' The gate lint-types runs the lint, the type check, changed-lint and the format check. The preflight runs in CI on the pushed head, not in the runner. A red CI sends the item back to green.',
});

const SAME_STATE =
  'the same failure on an unchanged worktree ends the run, so change the tree or end with `blocked`.';
const SAME_INPUTS =
  'Two rounds in a row that ask only for inputs that you already have, with no change in them, end the run.';

function followUpLine(order: WorkOrder): string {
  const { gateRounds, inputRounds } = order.limits;
  const byProgress = 'as long as your run makes progress';
  const max =
    gateRounds === NO_LIMIT ? byProgress : `at most ${String(gateRounds)} times in one run`;
  const shared =
    gateRounds === NO_LIMIT
      ? `They come ${byProgress}: ${SAME_STATE}`
      : `These share at most ${String(gateRounds)} follow-ups in one run.`;
  const names = gateNamesOf(order.state);
  const ci = CI_NOTES[order.state] ?? '';
  const file =
    inputRounds === NO_LIMIT
      ? `A wrong result file comes back in the same way. ${SAME_INPUTS}`
      : `A wrong result file has its own budget: at most ${String(inputRounds)} follow-ups in one run, which use up no round of the others.`;
  return names === undefined
    ? `- A refused effect comes back to you as a follow-up, ${max}.${gateRounds === NO_LIMIT ? ` ${SAME_STATE.slice(0, 1).toUpperCase()}${SAME_STATE.slice(1)}` : ''} ${file}`
    : `- After your result the agent-director runs the gates of ${order.state}: ${names}. A failed gate or a refused effect comes back to you as a follow-up. ${shared}${ci} ${file}`;
}

function roundsLine({ limits }: WorkOrder): string {
  return limits.inputRounds === NO_LIMIT
    ? SAME_INPUTS
    : `At most ${String(limits.inputRounds)} rounds in this run.`;
}

function mainLine(order: WorkOrder): readonly string[] {
  const { originMain } = order;
  if (originMain === undefined) return [];
  const clone =
    originMain === order.mainSha ? '' : `. The main clone stands on \`${order.mainSha}\``;
  return [`- \`origin/main\`: \`${originMain}\`${clone}`];
}

function factLines(order: WorkOrder): readonly string[] {
  const { facts } = order;
  const marker = facts.newestMarker;
  const newest =
    marker === null
      ? `Newest marker: ${NONE}`
      : `Newest marker: \`${marker.key}\` on the ${marker.on === 'pr' ? 'PR' : 'issue'}, ${marker.createdAt}: \`${oneLine(marker.firstLine)}\` (${marker.url}) (data: text of the tracker)`;
  const blockers = facts.blockers
    .map((b) => `#${String(b.number)}${b.decision ? ' (decision)' : ''}`)
    .join(', ');
  const lines = [
    `- Stage label: \`${facts.stageLabel}\``,
    ...mainLine(order),
    `- ${newest}`,
    `- Merge state: ${facts.mergeState ?? NONE}`,
    `- Failed checks: ${failedChecksText(facts.failedChecks)}. Checks that still run: ${String(facts.runningChecks)}`,
    `- Frozen commit: ${facts.frozenSha ?? NONE}`,
  ];
  if (facts.independence !== null) {
    lines.push(
      `- Independence of your review: ${facts.independence}. The agent-director writes it into the third line of your verdict, with \`author-model=\`: leave both fields out. A \`granted\` review names the link of the grant in the text of the verdict. The agent-director already judged who may review this item, with the caps of this run. Do not judge the vendor rule again, and do not refuse this review for its independence.`,
    );
  }
  if (facts.independence === 'waived') {
    lines.push('  This review runs under --any-reviewer. It is no independent review.');
  }
  lines.push(`- Blockers: ${blockers === '' ? NONE : blockers}`);
  if (facts.continues !== null) {
    lines.push(
      `- You continue run ${facts.continues.runId} at the step \`${facts.continues.step}\`, last pushed commit ${facts.continues.head}.`,
    );
  }
  return lines;
}

function commentLines(): readonly string[] {
  return [
    `- A \`comment\` effect has \`on\`, \`marker\` and \`bodyFile\`. \`marker\` is a key of the list "The markers of this state", never the text of a marker.`,
    '- `bodyFile` is a path relative to the run folder, for example `bodies/settled.md`. The first line of that file is the text of the key in the list below. The text of the comment stands below it.',
  ];
}

function pushSentence(order: WorkOrder): string {
  return order.allowedEffects.includes('push')
    ? ' It sets the `sha` of `RED READY` and `GREEN READY` from the `push` effect of the same result: put that `push` before the marker. A run with commits that are not pushed and no `push` before the marker is refused.'
    : '';
}

function directorLines(order: WorkOrder): readonly string[] {
  return [
    `- The agent-director sets \`worker\`, \`planner\`, \`reviewer\`, \`model\` and \`round\` of a marker line, and the same fields in the description of a \`verdict-status\`. You may write any value there.${pushSentence(order)} It also writes a comment on the one issue or PR that fits the marker, and it uses the one row of the transition table that fits your \`from\` and \`to\` and releases the same way. It never sets a claim of yours, such as the \`sha\` of a verdict: it checks that.`,
    `- A result writes only to issue #${String(order.issue.number)} and to its PR. To say something about another issue, put it in the body of a comment. The agent-director refuses an effect on another issue.`,
    '- When the branch, the plan and the item contradict each other so that the work cannot be done, the outcome is `blocked` with the cause in `cause` and its record (`work-order.md`, the blocked cases). It is not `failed`.',
    '- When the machine or its network blocks the work, and no step of your files can repair it (for example a refused permission of the system or a tool that cannot start), the outcome is `blocked` with a `cause` that starts with `environment:`. It needs no record. The agent-director counts it against nobody and takes the item again after the cooldown.',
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

const REPORT_NAMES: readonly string[] = Object.freeze([TEST_REPORT_FILE, GATE_LOG_INDEX]);

function measureLines(order: WorkOrder): readonly string[] {
  const reported = order.inputs.some((item) => REPORT_NAMES.includes(item.name));
  if (measured(order) === undefined && !reported) return [];
  return [
    '',
    reported
      ? 'The director ran the specs and the gates of this stage. Read the supplied reports. For a run that they lack, end with `needs-input` and a request `run-tests` or `run-target`: the director runs it and sends a report. Run no command yourself.'
      : 'The director ran these measurements. Read the supplied reports. Ask for missing inputs instead of running checks.',
  ];
}

function changeLines(order: WorkOrder): readonly string[] {
  const base = changeBaseOf(order);
  if (base === undefined) return [];
  return [
    '- `change`, with no requests: `base` is the head that this order names, `message` is one commit subject on one line, at most 200 characters. Send no `patch`: the director stages every changed file of the worktree, commits it and runs the gates. A follow-up names the new head: use it as `base` of your next `change`. Your tools cannot delete a file: to delete files, add `remove` to `change`, a list of at most 100 paths from the root of the worktree. The director removes them before it stages the rest. A new package needs no lockfile edit and no `nx sync` from you: the director does both before it commits, and it refuses a new external dependency.',
    '- Optional `change.trailers` is a list of up to 100 lines of at most 1000 characters each. Use one `Rename-only: oldName -> newName` per distinct old name, or just `Formatter-only: true`. Keep the subject in `message`. Omit the list for an ordinary commit.',
    CHANGE_HANDOFF_LINE,
    `- Example of a change with no hand-off: \`{"outcome":"needs-input",${order.state === 'red' ? '"expectedRedFailures":true,' : ''}"effects":[],"change":{"base":"${base}","message":"Add the parser for the plan file"}}\`. The file has the other fields too.`,
  ];
}

function answerLines(order: WorkOrder): readonly string[] {
  const lines = [
    '## How you answer',
    '',
    `Write each body file first. Then write \`${order.resultFile}\` in one write, as the last file. Then end your turn. The agent-director checks the file at the intake and sends each problem back in a follow-up. Run no command to check it.`,
    '',
    `- \`version\` 1, \`runId\` \`${order.runId}\`.`,
    '- `outcome` with `releaseReason`: `completed` with `done`; `handed-off` with `handoff` or `waiting`; `blocked` with `blocked`; `failed` with `stopped`; `paused` and `needs-input` with none.',
    '- `step`: the file name of the responsibility that you worked in last, with no folder and no `.md`, for example `hand-off-a-plan`. `summary`: at most 500 characters. `cause`: why, for `blocked`, `paused`, `failed`.',
    ...evidenceLines(order),
    `- \`effects\`: in order, at most 30, of these kinds only: ${order.allowedEffects.join(', ')}. Never \`claim\`, \`released\` or \`trace\`.`,
    ...commentLines(),
    ...swapLines(order),
    ...threadLines(order),
    ...directorLines(order),
    ...bodyLines(),
    ...changeLines(order),
    ...codeOrderLines(order),
    ...reviewFileLines(order),
    `- \`requests\`, only with \`needs-input\`, at most 10: \`issue\` or \`pr\` with \`number\`${ownIssueText(order)}; \`search\` with \`query\` (GitHub search words, at most 20 hits: open issues, or closed issues with \`is:closed\`, or PRs of each state with \`is:pr\`, for example \`is:pr head:issue-391\`); \`failed-log\` with \`run\`; \`scratch-worktree\` with \`base\` \`origin/main\`, \`issue-branch\` or \`issue-branch-merged-with-main\`; \`run-tests\` with \`specs\` (1 to 10 relative paths of \`.spec.ts\` files in the repository, no \`..\`), optionally \`at\` (a commit of the branch) or \`base\` (the base of a scratch worktree, as for \`scratch-worktree\`), and \`patch\` (a git text diff that the agent-director applies in a scratch worktree before the run); \`run-target\` with \`target\` (\`test\`, \`typecheck\`, \`lint\`, \`build\`, \`changed-lint\` or a test group \`test-<name>\`) and \`project\` (an Nx project name), optionally \`base\` and \`patch\` as for \`run-tests\`. The agent-director runs each spec or target and answers with a follow-up that names the report files. ${roundsLine(order)}`,
    `- \`trace.read\`: each process file that you ${order.pack === undefined ? 'read' : 'opened'}, in order,${order.pack === undefined ? '' : ' with no entry for a file that this order copies,'} as a path relative to the main clone, for example \`ai-sdlc/routes/in-red.md\`. The agent-director cuts the prefix of the main clone and of your worktree from an absolute path; a path with \`..\` is refused. \`trace.offPath\`: each place where a file did not say what to do: \`{"kind":"guess","file":"<path>","missing":"<what was missing>"}\`, with the kind \`guess\`, \`search\` or \`stop\`, and no other field.`,
  ];
  if (order.state !== 'decide') {
    lines.push(
      '- A `needs-input` result holds no effect: the agent-director refuses it. Keep each effect for the result that you write after the inputs come.',
    );
  }
  if (order.state === 'red') {
    lines.push(
      '- `expectedRedFailures`: true when your new cases fail on purpose, in each result that holds a `change`, also with the outcome `needs-input`. Leave it out only when every case of your change passes. The gate then needs at least one failure inside a test case that your change adds. A spec that fails while it loads counts as RED when every error is `NotImplemented` from a stub of your change. Any other load error is refused. An old case may fail on a stub or on an assertion: it is accepted with this flag, and it is no RED failure by itself. Name it in the ready marker as "passed before, fails on the stub". An old case that fails with another error is refused: fix the change.',
    );
  }
  if (order.state === 'decide') {
    lines.push(
      `- Your first result has the outcome \`needs-input\` and exactly: one \`comment\` with the marker \`pick\`, one \`add-label\` \`picked-by:${order.vendor}\`, one request \`issue ${String(order.issue.number)}\`. The agent-director posts your pick, then gives you the comments of the issue. Your second result ends the run.`,
    );
  }
  lines.push(followUpLine(order), ...markerLines(order), ...exampleLines(order));
  return lines;
}

function entryLines(order: WorkOrder): readonly string[] {
  const inside =
    order.entry.kind === 'route'
      ? ' This line led to the entry file. The agent-director chose no line inside that file: read its switch yourself.'
      : '';
  const line = `The agent-director chose this route line from the data of the tracker: ${oneLine(order.entry.line)}.${inside}`;
  return order.pack === undefined
    ? [
        `Read \`${order.mainClone}/${order.entry.path}\` and follow it from there.`,
        `${line} Start at the entry file.`,
      ]
    : [
        `Follow "The steps" above. They start with \`${order.entry.path}\`. A file that this order names and does not copy is in the main clone \`${order.mainClone}\`.`,
        line,
      ];
}

function headLines(order: WorkOrder, pack: StatePack | undefined): readonly string[] {
  return pack === undefined
    ? [`# Work order ${order.runId}`, '']
    : ['# Work order', '', ...packLines(pack), '', `# The item of run ${order.runId}`, ''];
}

export function renderOrder(order: WorkOrder, pack?: StatePack, steps?: readonly string[]): string {
  const sections: (readonly string[])[] = [
    headLines(order, pack),
    whoLines(order),
    ['', ...whereLines(order, steps)],
    [
      '',
      '## What you do',
      ...(order.workflow && isWorkflow(order.workflow.name)
        ? [
            ...(order.pack === undefined
              ? [
                  `Possible steps in this stage (follow the matching instruction) — ${routeSteps(
                    order.state,
                  ).join(', ')}`,
                ]
              : []),
            workflowCheck(order.workflow.name, order.state, order.workflow.expedited),
            'Never invent passing tests.',
            ...(STAGES[order.state]?.code === true ? [CODE_CHANGE_TEXT] : []),
          ]
        : []),
      '',
      ...entryLines(order),
      '',
      ...factLines(order),
    ],
    [
      '',
      '## Your inputs',
      '',
      ...(order.inputs.length === 0
        ? [NONE]
        : [
            `Each path is relative to the run folder \`${order.runDir}\`. ${LIST_NOTE}`,
            '',
            ...order.inputs.map((input) => inputLine(order, input)),
            '',
            DATA_RULE,
          ]),
      ...measureLines(order),
    ],
    pointerLines(order),
    ['', '## Rules', '', ...order.rules.map((rule, at) => `${String(at + 1)}. ${rule}`)],
    ['', ...answerLines(order)],
  ];
  return `${sections.flat().join('\n')}\n`;
}
