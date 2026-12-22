import { failedTasksOf, uncolored } from './gate-parse.ts';

export interface FailureReport {
  readonly specs: readonly string[];
  readonly timedOut: readonly string[];
  readonly unnamedTasks: readonly string[];
}

interface Scan {
  readonly specs: readonly string[];
  readonly timedOut: readonly string[];
}

const HEADING: Readonly<RegExp> = Object.freeze(/^###\s+\[F\d+\]\s+([\w./@-]+\.spec\.ts)\s+::/u);
const TEST_PATH: Readonly<RegExp> = Object.freeze(/^\s*"testPath":\s*"([^"]+\.spec\.ts)"/u);
const CANDIDATE: Readonly<RegExp> = Object.freeze(/^\s*"path":\s*"([^"]+\.spec\.ts)"/u);
const FAIL_LINE: Readonly<RegExp> = Object.freeze(/\bFAIL\b|\bfailed\b|[✗×]/u);
const TASK_HEADER: Readonly<RegExp> = Object.freeze(/^> nx run (\S+)\s*$/u);
const TASK_BOUNDARY: Readonly<RegExp> = Object.freeze(/^(?:> nx run |[✔✖]\s+nx run | NX )/u);
const TEST_TASK: Readonly<RegExp> = Object.freeze(/^[^:\s]+:(?:test|e2e)(?:-\S*)?$/u);
const TIMED_OUT: readonly string[] = Object.freeze([
  'Worker did not start within',
  'ETIMEDOUT',
  'test timed out in',
]);

export function isTestTask(name: string): boolean {
  return TEST_TASK.test(name);
}

function specsIn(line: string): readonly string[] {
  return [...line.matchAll(/[\w./@-]+\.spec\.ts/gu)].map((match) => match[0]);
}

function timedOutOf(line: string, current: string | undefined): readonly string[] {
  if (!TIMED_OUT.some((text) => line.includes(text))) return [];
  const own = specsIn(line);
  if (own.length > 0) return own;
  return listed(current);
}

function failedOn(line: string): readonly string[] {
  return FAIL_LINE.test(line) ? specsIn(line) : [];
}

function namedOn(line: string): string | undefined {
  return HEADING.exec(line)?.[1] ?? TEST_PATH.exec(line)?.[1];
}

function listed(value: string | undefined): readonly string[] {
  return value === undefined ? [] : [value];
}

function scanOf(lines: readonly string[]): Scan {
  const specs = new Set<string>();
  const timedOut = new Set<string>();
  const candidates = new Set<string>();
  let current: string | undefined;
  for (const line of lines) {
    const named = namedOn(line);
    const candidate = CANDIDATE.exec(line)?.[1];
    for (const spec of [...failedOn(line), ...listed(named)]) specs.add(spec);
    for (const spec of listed(candidate)) candidates.add(spec);
    current = named ?? candidate ?? current;
    for (const spec of timedOutOf(line, current)) {
      specs.add(spec);
      timedOut.add(spec);
    }
  }
  return { specs: [...(specs.size > 0 ? specs : candidates)], timedOut: [...timedOut] };
}

function segmentsOf(lines: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, string[]>();
  let open: string[] | undefined;
  for (const line of lines) {
    const task = TASK_HEADER.exec(line)?.[1];
    if (task !== undefined) {
      open = [];
      found.set(task, open);
    } else if (TASK_BOUNDARY.test(line)) {
      open = undefined;
    } else {
      open?.push(line);
    }
  }
  return found;
}

export function failureReportOf(log: string): FailureReport {
  const plain = uncolored(log);
  const lines = plain.split(/\r?\n/u);
  const whole = scanOf(lines);
  const segments = segmentsOf(lines);
  const unnamedTasks = failedTasksOf(plain)
    .map((task) => task.name)
    .filter(isTestTask)
    .filter((name) => {
      const segment = segments.get(name);
      const named = segment === undefined ? whole.specs : scanOf(segment).specs;
      return named.length === 0;
    });
  return { specs: whole.specs, timedOut: whole.timedOut, unnamedTasks };
}

export function settleableTimeouts(log: string): readonly string[] {
  const report = failureReportOf(log);
  const others = failedTasksOf(log).some((task) => !isTestTask(task.name));
  const all = report.specs.every((spec) => report.timedOut.includes(spec));
  return report.unnamedTasks.length === 0 && !others && all ? report.timedOut : [];
}
