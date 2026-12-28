import type { Command, GateExecutorConfig } from '@better-effect/zf-model';
import type { CiJob, CiRun, CiStep, GateAsk } from '@better-effect/zf-ports';

export const GATE_BRANCH_PREFIX = 'zf-gates/';
export const GATE_STEP_PREFIX = 'Runner gate ';
export const GATE_LOG_MARK = 'runner-gate: ';
export const GATE_ROOT_MARK = 'runner-gate-root: ';
const ROOT_FORM: Readonly<RegExp> = Object.freeze(/^\/[^\s/]/u);
const WORKFLOW_PATH: Readonly<RegExp> = Object.freeze(/^"?\.github\//u);
const NX_COMMAND: Readonly<RegExp> = Object.freeze(
  /(?:^|\()pnpm nx (affected|run-many) -t ([\w,:-]+)((?: [^\s()]+)*)\)?$/u,
);

export function gateBranchOf(ask: Pick<GateAsk, 'stage' | 'issue'>): string {
  return `${GATE_BRANCH_PREFIX}${ask.stage}/issue-${String(ask.issue)}`;
}

export function changesWorkflows(files: readonly string[]): boolean {
  return files.some((file) => WORKFLOW_PATH.test(file));
}

export interface RunTrust {
  readonly sha: string;
  readonly branch: string;
  readonly repository: string;
  readonly config: Pick<GateExecutorConfig, 'workflow' | 'reuseWorkflows'>;
}

function ownRun(run: CiRun, trust: RunTrust): boolean {
  return (
    run.headSha === trust.sha && run.headRepository.toLowerCase() === trust.repository.toLowerCase()
  );
}

export function startedRunOf(runs: readonly CiRun[], trust: RunTrust): CiRun | undefined {
  return runs
    .filter(
      (run) =>
        ownRun(run, trust) &&
        run.event === 'push' &&
        run.path === trust.config.workflow &&
        run.headBranch === trust.branch,
    )
    .toSorted((one, two) => two.id - one.id)[0];
}

export function reusedRunOf(runs: readonly CiRun[], trust: RunTrust): CiRun | undefined {
  return runs
    .filter(
      (run) =>
        ownRun(run, trust) &&
        run.event === 'pull_request' &&
        trust.config.reuseWorkflows.includes(run.path),
    )
    .toSorted((one, two) => two.id - one.id)[0];
}

interface NxCall {
  readonly verb: string;
  readonly targets: readonly string[];
  readonly flags: string;
}

function nxCallOf(text: string): NxCall | undefined {
  const found = NX_COMMAND.exec(text);
  if (found === null) return undefined;
  const [, verb = '', targets = '', rest = ''] = found;
  const flags = rest
    .split(' ')
    .filter((flag) => flag !== '' && !flag.startsWith('--output-style='))
    .join(' ');
  return { verb, targets: targets.split(','), flags };
}

export function covers(stepName: string, command: Command): boolean {
  const step = nxCallOf(stepName);
  const wanted = nxCallOf(command.join(' '));
  if (step === undefined || wanted === undefined) return false;
  return (
    step.verb === wanted.verb &&
    step.flags === wanted.flags &&
    wanted.targets.every((target) => step.targets.includes(target))
  );
}

export function onlyOwnStep(command: Command): boolean {
  return nxCallOf(command.join(' ')) === undefined;
}

export function holdsStep(workflow: string, step: string): boolean {
  const name = `- name: ${GATE_STEP_PREFIX}${step}`;
  return workflow.split(/\r?\n/u).some((line) => line.trim() === name);
}

export interface FoundStep {
  readonly job: CiJob;
  readonly step: CiStep;
}

export function stepIn(
  jobs: readonly CiJob[],
  sha: string,
  matches: (name: string) => boolean,
): FoundStep | undefined {
  for (const job of jobs) {
    if (job.headSha !== sha) continue;
    const step = job.steps.find((one) => matches(one.name));
    if (step !== undefined) return { job, step };
  }
  return undefined;
}

function atWorktree(lines: readonly string[], worktree: string): string {
  const [first = '', ...rest] = lines;
  if (!first.startsWith(GATE_ROOT_MARK)) return lines.join('\n');
  const root = first.slice(GATE_ROOT_MARK.length).trim();
  const text = rest.join('\n');
  return ROOT_FORM.test(root) ? text.replaceAll(`${root}/`, () => `${worktree}/`) : text;
}

export function sectionOf(log: string, step: string, worktree: string): string {
  const lines = log.split('\n');
  const at = lines.indexOf(`${GATE_LOG_MARK}${step}`);
  if (at === -1) return '';
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((line) => line.startsWith(GATE_LOG_MARK));
  return atWorktree(end === -1 ? rest : rest.slice(0, end), worktree);
}
