import type { PlanTask, WorkOrder } from '@better-effect/zf-model';
import { PLAN_TASKS } from '@better-effect/zf-model';

export const PLAN_TASK_BODY = 'bodies/plan.md';
export const EMPTY_SECTIONS_TITLE = 'Sections that the file list proves empty';
export const EMPTY_SECTIONS_END = 'This is the end of the lines that the agent-director wrote.';
export const PROOF_HELP = `The gates run on the last patch of this run that applied and ran, so an edit of \`${PLAN_TASK_BODY}\` alone does not clear this. Send a new \`run-tests\` request with the repaired \`patch\`, or a \`run-target\` request when no spec covers it, and leave \`task\` out of that result. Then bring \`${PLAN_TASK_BODY}\` in line with the patch.`;

const TASK_LINES: Readonly<Record<PlanTask, readonly string[]>> = Object.freeze({
  facts: Object.freeze([
    `Read the issue and the code that it touches. Then write \`${PLAN_TASK_BODY}\`: keep the text of the request, and add what you found.`,
    '- Under the heading "Acceptance criteria": each criterion as a numbered item with Given, When and Then.',
    '- The decisions and the rules that apply, each quoted with its source.',
    '- Each measurement, with the command that gave it.',
    'When the issue holds a plan already, start from its body and keep what still holds.',
  ]),
  design: Object.freeze([
    `Add the design to \`${PLAN_TASK_BODY}\`: the backbone, each new public name with its reason, the standards and patterns that apply, the riskiest part, the dependencies.`,
    'Do not list the files yet.',
  ]),
  files: Object.freeze([
    `Add the complete file list to \`${PLAN_TASK_BODY}\`, under a heading with the word "How", test files first.`,
    '- One block for each file: the heading `### <path>`, then the lines Who, What, Where, When, Why and How.',
    '- In the What line, write each exported name that changes in backticks.',
    '- Under the heading `### Readers`: one line for each reader that stays green, with the reason. When a changed name stays compatible, one line that starts with that name in backticks stands for all its importers.',
  ]),
  tests: Object.freeze([
    `Add the tests to \`${PLAN_TASK_BODY}\`.`,
    '- Name in the block of each test file the criteria that it covers, for example "criteria 1 to 3", with the test ids.',
    '- A criterion with no test gets the line "criterion <n>: no test, <reason>".',
    '- When the plan lists a test file: write the RED block, the line `<!-- red-files`, one path per line, then the line `-->`. When RED has no work, write the line `RED files: none`.',
  ]),
  proof: Object.freeze([
    'Prove the plan. Send a `run-tests` request with a `patch` that holds the throwaway spec and the edits that the proof needs. For that result leave `task` out.',
    `Then add the output to \`${PLAN_TASK_BODY}\` and end the task. The agent-director runs the lint, vocabulary, docs and API report gates on the last patch that ran.`,
    'Only a plan whose every file is a `.md`, `.txt` or `.csv` file outside `docs/`, `packages/` and `website/` needs no patch. When no spec covers the change, send the patch with a `run-target` request.',
  ]),
  base: Object.freeze([
    `Hand the plan off, as \`hand-off-a-plan.md\` says: \`edit-issue-body\` with \`${PLAN_TASK_BODY}\`, the \`plan-ready\` comment, then the swap with the row \`plan-handoff\`. Leave \`task\` out.`,
    'When the RED block names a path outside the default RED scope, repeat the block in the `plan-ready` comment.',
    'Do not write or change the `Base:` line: the agent-director writes it after your result.',
  ]),
});

const TABLES: readonly string[] = Object.freeze([
  'Hostile input',
  'Input forms',
  'Near misses',
  'Interruptions',
  'Unconverted files',
]);

function endLine(task: PlanTask): string {
  return task === 'base'
    ? 'This is the last micro task: its result ends the run.'
    : `To end this task, write the result with \`"outcome":"needs-input"\`, \`"task":"${task}"\`, \`"effects":[]\` and no \`requests\`.`;
}

export interface TaskAsk {
  readonly task: PlanTask;
  readonly written: readonly string[];
}

function tableLines({ task, written }: TaskAsk): readonly string[] {
  if (task !== 'tests') return [];
  const left = TABLES.filter((name) => !written.includes(name));
  return [
    ...(left.length === 0
      ? []
      : [
          `- Write these tables, each with one row for each case or the word "none" with the reason: ${left.join(', ')}.`,
        ]),
    ...(written.length === 0
      ? []
      : [
          `The agent-director wrote these from the file list, under the heading "${EMPTY_SECTIONS_TITLE}": ${written.join(', ')}. Do not write them, and leave those lines as they are. Write your own text above that heading or after its last line.`,
        ]),
  ];
}

function numberOf(task: PlanTask): string {
  return `micro task ${String(PLAN_TASKS.indexOf(task) + 1)} of ${String(PLAN_TASKS.length)}`;
}

export function planTaskLines(ask: TaskAsk): readonly string[] {
  return [
    `Do the ${numberOf(ask.task)} now: \`${ask.task}\`.`,
    ...TASK_LINES[ask.task],
    ...tableLines(ask),
    endLine(ask.task),
  ];
}

export function planRepairLines(
  ask: TaskAsk,
  failed: {
    readonly check: string;
    readonly findings: readonly string[];
    readonly repair: number;
    readonly limit: number;
    readonly help?: string | undefined;
  },
): readonly string[] {
  return [
    `The micro task \`${ask.task}\` is not done: its check \`${failed.check}\` failed. This is repair ${String(failed.repair)} of ${String(failed.limit)}.`,
    ...failed.findings.map((finding) => `- ${finding}`),
    `${failed.help ?? `Repair \`${PLAN_TASK_BODY}\`.`} Then write the result of the same task again.`,
    endLine(ask.task),
  ];
}

export function planTasksPart(order: Pick<WorkOrder, 'planTasks'>): readonly string[] {
  if (order.planTasks === undefined) return [];
  return [
    '',
    '## The micro tasks of this run',
    '',
    `You write this plan in ${String(PLAN_TASKS.length)} micro tasks, in this order: ${PLAN_TASKS.join(', ')}. The agent-director sends one task at a time in this session, runs the checks of the task after it, and sends the output of a failed check back, at most ${String(order.planTasks.repairs)} times for one task. Where this section and the steps above differ, this section wins.`,
    '',
    `- The plan is one file, \`${PLAN_TASK_BODY}\` in the run folder. Each task adds to it. Do only the open task.`,
    '- A result that asks for inputs has `requests` and no `task`. The open task stays open.',
    '- When the issue needs no plan, or you cannot go on, write the final result at once in any task: the conclusion `Not needed`, a verification without a change, a split, or `blocked`.',
    '',
    ...planTaskLines({ task: 'facts', written: [] }),
  ];
}
