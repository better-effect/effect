import type { ReportFailure } from '@better-effect/zf-gates';
import type { InputFile } from './inputs.ts';
import { input } from './request-kinds.ts';
import type { ReportNames } from './run-rules.ts';
import type { SpecRun } from './spec-run.ts';

export const TEST_REPORT_FILE = 'test-report.md';
export const TEST_RUNS_FOLDER = 'test-runs';
const FAILURE_LIMIT = 50;
const MESSAGE_LIMIT = 1500;

export const UPFRONT_NAMES: ReportNames = Object.freeze({ report: TEST_REPORT_FILE, prefix: '' });

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function logNameOf(names: ReportNames, index: number, spec: string): string {
  return `${TEST_RUNS_FOLDER}/${names.prefix}${String(index)}-${baseName(spec)}.log`;
}

function cut(text: string): string {
  const one = text.replaceAll(/\s+/gu, ' ').trim();
  return one.length <= MESSAGE_LIMIT ? one : `${one.slice(0, MESSAGE_LIMIT)} [cut]`;
}

function failureLine(failure: ReportFailure): string {
  const name = failure.title ?? failure.path;
  const types = failure.types.length === 0 ? 'none' : failure.types.join(', ');
  const messages = failure.messages.length === 0 ? 'none' : failure.messages.map(cut).join(' | ');
  return `- \`${name}\`: error type: ${types}. Message: ${messages}`;
}

export function countsLine(run: Pick<SpecRun, 'read'>): string {
  const counts = run.read?.counts;
  if (counts === undefined) return 'counts: not read';
  return `counts: ${String(counts.tests)} tests, ${String(counts.failedTests)} failed; ${String(counts.testFiles)} files, ${String(counts.failedFiles)} failed`;
}

export function failuresOf(run: Pick<SpecRun, 'read'>): readonly string[] {
  const failures = run.read?.failures ?? [];
  if (failures.length === 0) return ['- no failed case'];
  const shown = failures.slice(0, FAILURE_LIMIT).map(failureLine);
  const more = failures.length - shown.length;
  return more > 0 ? [...shown, `- and ${String(more)} more: read the log`] : shown;
}

export function sectionOf(names: ReportNames, run: SpecRun, index: number): string {
  const code = run.code === undefined ? 'none' : String(run.code);
  const note = run.note === undefined ? [] : [`- note: ${run.note}`];
  const log = run.output === '' ? 'none' : `\`inputs/${logNameOf(names, index, run.spec)}\``;
  return [
    `## ${String(index)}. \`${run.spec}\``,
    '',
    `- ran on: ${run.where}`,
    `- command: \`${run.line}\``,
    `- cwd: \`${run.cwd}\``,
    `- exit code: ${code}`,
    `- ${countsLine(run)}`,
    ...note,
    `- whole output: ${log}`,
    '',
    '### Failed cases',
    '',
    ...failuresOf(run),
  ].join('\n');
}

export function reportOf(
  names: ReportNames,
  head: readonly string[],
  runs: readonly SpecRun[],
): readonly InputFile[] {
  const body = runs.map((run, at) => sectionOf(names, run, at + 1));
  const text = `${['# Test report of the agent-director', '', ...head, ''].join('\n')}\n${body.join('\n\n')}\n`;
  const logs = runs.flatMap((run, at) =>
    run.output === ''
      ? []
      : [
          input(
            logNameOf(names, at + 1, run.spec),
            `The whole output of the run of \`${run.spec}\`.`,
            run.output,
          ),
        ],
  );
  return [
    input(
      names.report,
      `The agent-director ran ${String(runs.length)} spec ${runs.length === 1 ? 'file' : 'files'} one by one. One section for each: the command, the exit code, the counts, and each failed case with its full name, error type and message.`,
      text,
    ),
    ...logs,
  ];
}
