import {
  NETWORK_MARKER,
  NODE_NOISE_PATTERN,
  SETUP_FILE,
  STDERR_LINES,
} from './doc-sample-model.ts';
import type { DocSample, DocSampleReport, SampleProblem, SampleRun } from './doc-sample-model.ts';

const TSC_LINE: Readonly<RegExp> = Object.freeze(
  /^(sample-\d+\.ts)\((\d+),(\d+)\): error (TS\d+): (.*)$/u,
);
const MS_PER_SECOND = 1000;
const INDEX_DIGITS = 4;

export const sampleFileName = (index: number): string =>
  `sample-${String(index).padStart(INDEX_DIGITS, '0')}.ts`;

const setupProblem = (message: string): SampleProblem => ({
  file: SETUP_FILE,
  line: 0,
  kind: 'setup',
  message,
});

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function tscProblem(line: string, samples: readonly DocSample[]): SampleProblem | undefined {
  if (line === '' || /^\s/u.test(line)) return undefined;
  const [, name, row = '', column = '', code, message] = TSC_LINE.exec(line) ?? [];
  const sample = samples.find((_, index) => sampleFileName(index) === name);
  if (sample === undefined) return setupProblem(`tsc: ${line}`);
  return {
    file: sample.page,
    line: sample.line + Number(row),
    column: Number(column),
    kind: 'type',
    message: `${code ?? ''}: ${message ?? ''}`,
  };
}

export function tscProblems(
  output: string,
  samples: readonly DocSample[],
): readonly SampleProblem[] {
  return output.split('\n').flatMap((line) => tscProblem(line, samples) ?? []);
}

function problemAt(
  { page, line }: DocSample,
  kind: SampleProblem['kind'],
  message: string,
): SampleProblem {
  return { file: page, line, kind, message };
}

export function resultProblem(
  sample: DocSample,
  { status, stderr }: SampleRun,
  timeoutMs: number,
): SampleProblem | undefined {
  const lines = stderr.split('\n');
  const refused = lines.find((line) => line.includes(NETWORK_MARKER));
  if (refused !== undefined) {
    return problemAt(
      sample,
      'network',
      `${refused.trim()}; a sample runs with no network, so use a fake or a test airlock`,
    );
  }
  if (status === null) {
    const seconds = String(timeoutMs / MS_PER_SECOND);
    return problemAt(
      sample,
      'timeout',
      `the sample did not end within ${seconds} s; make it end, or use the fake clock`,
    );
  }
  if (status === sample.expectedExit) return undefined;
  const shown = lines.filter((line) => line !== '' && !NODE_NOISE_PATTERN.test(line));
  const head = `expected ${String(sample.expectedExit)}, got ${String(status)}`;
  return problemAt(
    sample,
    'exit',
    [head, ...shown.slice(0, STDERR_LINES).map((line) => `  ${line}`)].join('\n'),
  );
}

const compareNumbers = (left: number, right: number): number => Math.sign(left - right);

function compareProblems(left: SampleProblem, right: SampleProblem): number {
  const order = [
    compareText(left.file, right.file),
    compareNumbers(left.line, right.line),
    compareNumbers(left.column ?? 0, right.column ?? 0),
    compareText(left.kind, right.kind),
  ];
  return order.find((step) => step !== 0) ?? 0;
}

export function sortProblems(problems: readonly SampleProblem[]): readonly SampleProblem[] {
  return problems.toSorted(compareProblems);
}

export function formatProblem({ file, line, column, kind, message }: SampleProblem): string {
  const place = `${file}:${String(line)}`;
  return column === undefined
    ? `${place} ${kind}: ${message}`
    : `${place}:${String(column)} ${kind} ${message}`;
}

export function summaryLine({ problems, samples, pages }: DocSampleReport): string {
  return `doc-samples: ${String(problems.length)} problems in ${String(samples)} samples of ${String(pages)} pages`;
}
