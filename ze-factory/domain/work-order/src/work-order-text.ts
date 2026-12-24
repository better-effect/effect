import { workflowCheck, isWorkflow, STAGES, WORKFLOWS } from '@better-effect/tools-pick';
import type { OrderInput, WorkOrder, WorkState } from '@better-effect/zf-model';
import { BRANCH_FILE } from './branch-inputs.ts';
import { GATE_LOG_INDEX } from './gate-log-inputs.ts';
import { MEASURE_INDEX } from './measure-kit.ts';
import { BODY_MAX } from './result-files.ts';
import { routeSteps, allowedMarkersOf } from '@better-effect/zf-process-rules';
import { MERGE_FILE, PREPARE_FAULT_FILE, RESUMED_FILE } from '@better-effect/zf-worktrees';
import { DATA_RULE, orderKindOf } from './order-rules.ts';
import type { OrderKind } from './order-rules.ts';
import type { Brief } from './stage-brief.ts';
import { TEST_REPORT_FILE } from './test-report.ts';
import { threadLines } from './thread-lines.ts';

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

function measured(order: WorkOrder): OrderInput | undefined {
  return order.inputs.find((item) => item.name === MEASURE_INDEX);
}

function baseLines(order: WorkOrder): readonly string[] {
  if (order.state !== 'plan') return [];
  const index = measured(order);
  const branch = order.inputs.find((item) => item.name === BRANCH_FILE);
  const places = [
    ...(index === undefined
      ? []
      : [`the first paragraph of \`${index.path}\` ("The commit of \`origin/main\` is")`]),
    ...(branch === undefined ? [] : [`the line \`origin/main:\` of \`${branch.path}\``]),
  ];
  if (places.length === 0) return [];
  return [
    `The \`Base:\` line of a plan holds the full sha of \`origin/main\`. Take it from ${places.join(', or when that names no sha from ')}. Search no other file for it, and ask for no scratch worktree to learn it.`,
  ];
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
  const merge = order.inputs.find((item) => item.name === MERGE_FILE);
  if (merge !== undefined) {
    return [
      `The agent-director merged origin/main into your worktree and did not conclude the merge. Read \`${merge.path}\` first. The conflicts are in the worktree as markers in the files that it lists. Resolve them by editing the files, and remove every marker. You run no git command. Then send \`change\`: the agent-director concludes the merge commit.`,
    ];
  }
  const behind = order.worktree?.behindMain ?? 0;
  if (behind <= 0) return [];
  const commits = `${String(behind)} commits behind origin/main`;
  return order.allowedEffects.includes('push')
    ? [
        `Your worktree is ${commits}. The agent-director merges origin/main into the worktree before a run, and this time it did not. You run no git command, so do not try to merge. The gate main-merge checks that your head merges with main. On a conflict the agent-director starts the merge in your worktree, and the follow-up lists the files that hold conflict markers. You resolve them by editing the files.`,
      ]
    : [`The worktree is ${commits}.`];
}

function whereLines(order: WorkOrder): readonly string[] {
  const { worktree, pull } = order;
  const lines: string[] = ['## Where you work', ''];
  const index = measured(order);
  if (worktree === null && index !== undefined) {
    lines.push(
      `No worktree of your own: this run is read only. Read the code in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. The agent-director made a scratch worktree and ran the measurements of this stage in it: \`${index.path}\` names the worktree. Read the supplied measurements only. If absent, request a scratch-worktree from the director.`,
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
      `Your worktree is \`${worktree.path}\`, ${where}, at \`${worktree.baseSha}\`. It is installed and built, and its hooks are installed.`,
      ...behindLines(order),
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
const GATE_NAMES: Readonly<Record<string, string>> = Object.freeze({
  red: 'clean-tree, has-commits, remote-moved, red-scope, clean-room, vocabulary, red-proof, red-lint-types',
  green:
    'clean-tree, has-commits, remote-moved, main-merge, frozen-paths, clean-room, vocabulary, lint-types',
});
const CI_NOTES: Readonly<Record<string, string>> = Object.freeze({
  red: ' The gate red-proof runs only the specs that your RED commits change. Each new case must fail on a stub or on an assertion. The full preflight runs in CI at GREEN.',
  green:
    ' The preflight runs in CI on the pushed head, not in the runner. A red CI sends the item back to green.',
});

function followUpLine(order: WorkOrder): string {
  const max = String(order.limits.gateRounds);
  const intake = String(order.limits.inputRounds);
  const names = GATE_NAMES[order.state];
  const ci = CI_NOTES[order.state] ?? '';
  const file = `A wrong result file has its own budget: at most ${intake} follow-ups in one run, which use up no round of the others.`;
  return names === undefined
    ? `- A refused effect comes back to you as a follow-up, at most ${max} times in one run. ${file}`
    : `- After your result the agent-director runs the gates of ${order.state}: ${names}. A failed gate or a refused effect comes back to you as a follow-up. These share at most ${max} follow-ups in one run.${ci} ${file}`;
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

function commentLines(order: WorkOrder): readonly string[] {
  return [
    `- A \`comment\` effect has \`on\`, \`marker\` and \`bodyFile\`. \`marker\` is a key from this list, never the text of a marker: ${allowedMarkersOf(order.state).join(', ')}. The key \`none\` is for a comment that starts with no marker word.`,
    '- `bodyFile` is a path relative to the run folder, for example `bodies/settled.md`. The first line of that file is the text that `ai-sdlc/common-knowledge/tracker/markers.md` gives for the key.',
    '- Example of a comment effect: `{"kind":"comment","on":"issue","marker":"settled","bodyFile":"bodies/settled.md"}`. The file `bodies/settled.md` starts with the line `SETTLED by DL-27: answer-plan-findings` and holds the text of the comment below it.',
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

function checkLines(): readonly string[] {
  return [
    'Write no `result.json.tmp` and rename no file: you run no command, and the agent-director reads the result only after your turn ends. Run no command to check the file. The agent-director checks the file at the intake: it prints each schema problem and each effect rule problem back to you in a follow-up.',
  ];
}

function changeLines(order: WorkOrder): readonly string[] {
  const base = order.worktree?.baseSha;
  if (order.workflow === undefined || STAGES[order.state]?.code !== true || base === undefined) {
    return [];
  }
  return [
    '- `change`, only with `needs-input`, no effects and no requests: `base` is the head that this order names, `message` is one commit subject on one line, at most 200 characters. Send no `patch`: the director stages every changed file of the worktree, commits it and runs the gates. A follow-up names the new head: use it as `base` of your next `change`. Your tools cannot delete a file: to delete files, add `remove` to `change`, a list of at most 100 paths from the root of the worktree. The director removes them before it stages the rest. A new package needs no lockfile edit and no `nx sync` from you: the director does both before it commits, and it refuses a new external dependency.',
    `- Example of a change: \`{"outcome":"needs-input","effects":[],"change":{"base":"${base}","message":"Add the parser for the plan file"}}\`. The file has the other fields too.`,
  ];
}

const EVIDENCE_EFFECTS: readonly string[] = Object.freeze([
  'swap-state-label',
  'push',
  'close-issue',
  'queue-pr',
  'enqueue-pr',
]);
const EVIDENCE_OF: Readonly<Record<OrderKind, string>> = Object.freeze({
  read: 'name each input file and each report of the director that you read, and what each showed',
  review:
    'name what you compared with what, each report of the director that you read, and what each showed',
  write:
    'name the commit that the director confirmed, the gates that its follow-up reported, and each report that you read',
});

function verificationLines(order: WorkOrder): readonly string[] {
  if (order.workflow === undefined || !isWorkflow(order.workflow.name)) return [];
  const kinds = EVIDENCE_EFFECTS.filter((kind) =>
    order.allowedEffects.some((allowed) => allowed === kind),
  );
  if (kinds.length === 0) return [];
  const named = kinds.map((kind) => `\`${kind}\``).join(', ');
  const { proof } = WORKFLOWS[order.workflow.name];
  return [
    `- \`verification\`: one text of 1 to 2000 characters at the top level of the file, next to \`summary\`. A result that holds one of these effects needs it: ${named}. The agent-director refuses such a result when \`verification\` is missing or empty, with the words "Describe the evidence in verification". The check accepts any text that is not empty. Write the evidence that you checked: ${EVIDENCE_OF[orderKindOf(order)]}. For the kind of work ${order.workflow.name}: ${proof} Never write that a test passed when no report shows it. A result with none of these effects needs no \`verification\`.`,
  ];
}

function answerLines(order: WorkOrder, brief: Brief | undefined): readonly string[] {
  const lines = [
    '## How you answer',
    '',
    `Write \`${order.resultFile}\` with one write of the whole text, as your last action, then end your turn. The schema is \`${order.resultSchema}\`.`,
    ...checkLines(),
    '',
    `- \`version\` 1, \`runId\` \`${order.runId}\`.`,
    '- `outcome` with `releaseReason`: `completed` with `done`; `handed-off` with `handoff` or `waiting`; `blocked` with `blocked`; `failed` with `stopped`; `paused` and `needs-input` with none.',
    '- `step`: the responsibility file that you worked in last, without `.md`. `summary`: at most 500 characters. `cause`: why, for `blocked`, `paused`, `failed`.',
    ...verificationLines(order),
    `- \`effects\`: in order, at most 30, of these kinds only: ${order.allowedEffects.join(', ')}. Never \`claim\`, \`released\` or \`trace\`.`,
    ...commentLines(order),
    ...swapLines(order),
    ...threadLines(order),
    ...directorLines(order),
    ...bodyLines(),
    ...changeLines(order),
    `- \`requests\`, only with \`needs-input\`, at most 10: \`issue\` or \`pr\` with \`number\`; \`search\` with \`query\` (GitHub search words, for example \`is:pr head:issue-391\`, at most 20 issues or PRs); \`failed-log\` with \`run\`; \`scratch-worktree\` with \`base\` \`origin/main\`, \`issue-branch\` or \`issue-branch-merged-with-main\`; \`run-tests\` with \`specs\` (1 to 10 relative paths of \`.spec.ts\` files in the repository, no \`..\`), optionally \`at\` (a commit of the branch) or \`base\` (the base of a scratch worktree, as for \`scratch-worktree\`), and \`patch\` (a git text diff that the agent-director applies in a scratch worktree before the run); \`run-target\` with \`target\` (\`test\`, \`typecheck\`, \`lint\` or \`build\`) and \`project\` (an Nx project name). The agent-director runs each spec or target and answers with a follow-up that names the report files. At most ${String(order.limits.inputRounds)} rounds in this run.`,
    '- `trace.read`: each process file that you read, in order, as a path relative to the main clone, for example `ai-sdlc/routes/in-red.md`. The agent-director cuts the prefix of the main clone and of your worktree from an absolute path; a path with `..` is refused. `trace.offPath`: each place where a file did not say what to do: `guess`, `search` or `stop`, the file, what was missing.',
  ];
  if (brief !== undefined) {
    lines.push(
      '- A document of the brief counts as read at its own path. List it in `trace.read` by that path, and do not list the brief.',
    );
  }
  if (order.state !== 'decide') {
    lines.push(
      '- A `needs-input` result holds no effect: the agent-director refuses it. Keep each effect for the result that you write after the inputs come.',
    );
  }
  if (order.state === 'red') {
    lines.push(
      '- `expectedRedFailures`: true when your new cases fail on purpose. The gate then needs at least one failure inside a test case that your change adds. A spec that fails while it loads counts as RED when every error is `NotImplemented` from a stub of your change. Any other load error is refused. An old case may fail on a stub or on an assertion: it is accepted with this flag, and it is no RED failure by itself. Name it in the ready marker as "passed before, fails on the stub". An old case that fails with another error is refused: fix the change.',
    );
  }
  if (order.state === 'decide') {
    lines.push(
      `- Your first result has the outcome \`needs-input\` and exactly: one \`comment\` with the marker \`pick\`, one \`add-label\` \`picked-by:${order.vendor}\`, one request \`issue ${String(order.issue.number)}\`. The agent-director posts your pick, then gives you the comments of the issue. Your second result ends the run.`,
    );
  }
  lines.push(followUpLine(order));
  return lines;
}

function entryLines(order: WorkOrder, brief: Brief | undefined): readonly string[] {
  if (brief === undefined) {
    return [`Read \`${order.mainClone}/${order.entry.path}\` and follow it from there.`];
  }
  const more = brief.holds.length - 1;
  return [
    `Read \`${brief.path}\` first and follow it from there. It holds the entry file \`${order.entry.path}\` and ${String(more)} more process documents of this state, each one whole, as the main clone has it at \`${order.mainSha}\`. Do not open a document that the brief holds. Open another process file in the main clone only when a step sends you to it and your case needs it.`,
  ];
}

export function renderOrder(order: WorkOrder, brief?: Brief): string {
  const sections: (readonly string[])[] = [
    [`# Work order ${order.runId}`, ''],
    whoLines(order),
    ['', ...whereLines(order)],
    [
      '',
      '## What you do',
      ...(order.workflow && isWorkflow(order.workflow.name)
        ? [
            `Possible steps in this stage (follow the matching instruction) — ${routeSteps(
              order.state,
            ).join(', ')}`,
            workflowCheck(order.workflow.name, order.state, order.workflow.expedited),
            'For a handoff, push, close or merge include the field `verification` in the result file, a short description of the evidence you checked: "How you answer" says what it must hold. Never invent passing tests.',
            ...(STAGES[order.state]?.code === true
              ? [
                  'For code changes edit the files of the worktree with your file tools. Then return the outcome `needs-input` with effects [] and a `change` object instead of requests. Set `change.base` to the head that this order names and `change.message` to one commit subject. Send no patch. The director stages every changed file of the worktree, commits it and runs the gates. It reports the gates in a follow-up. Only then return the normal push and review effects using the confirmed commit.',
                ]
              : []),
          ]
        : []),
      '',
      ...entryLines(order, brief),
      `The agent-director chose this route line from the data of the tracker: ${oneLine(order.entry.line)}. Start at the entry file.`,
      ...baseLines(order),
      '',
      ...factLines(order),
    ],
    [
      '',
      '## Your inputs',
      '',
      ...(order.inputs.length === 0
        ? [NONE]
        : [...order.inputs.map((input) => `- \`${input.path}\`: ${input.what}`), '', DATA_RULE]),
      ...measureLines(order),
    ],
    ['', '## Rules', '', ...order.rules.map((rule, at) => `${String(at + 1)}. ${rule}`)],
    ['', ...answerLines(order, brief)],
  ];
  return `${sections.flat().join('\n')}\n`;
}
