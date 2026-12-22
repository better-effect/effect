import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';

export interface ReportFailure {
  readonly path: string;
  readonly timeout: boolean;
}

export interface ReportCounts {
  readonly tests: number;
  readonly failedTests: number;
  readonly testFiles: number;
  readonly failedFiles: number;
}

export interface ReportRead {
  readonly failures: readonly ReportFailure[];
  readonly complete: boolean;
  readonly counts: ReportCounts | undefined;
  readonly passedPaths: readonly string[];
}

interface Entry {
  readonly path: string;
  readonly messages: string[];
}

const REPORT_HEADER = '# Rstest Test Execution Report';
const SPEC_ENTRY = '(\\S[^\\n]{0,500}?\\.spec\\.ts)(?: :: [^\\n]*)?';
const LIST_ENTRY: Readonly<RegExp> = Object.freeze(
  new RegExp(String.raw`^- \[F(\d+)\] ${SPEC_ENTRY}$`, 'u'),
);
const DETAIL_ENTRY: Readonly<RegExp> = Object.freeze(
  new RegExp(String.raw`^### \[F(\d+)\] ${SPEC_ENTRY}$`, 'u'),
);
const PASSED_ENTRY: Readonly<RegExp> = Object.freeze(/^- (\S[^\n]*?) :: /u);
const LIST_MESSAGE: Readonly<RegExp> = Object.freeze(/^ {2}- message: (.*)$/u);
const DETAIL_MESSAGE: Readonly<RegExp> = Object.freeze(
  /^\s*\{?\s*"message":\s*"(.*)"\s*\}?\s*,?$/u,
);
const TRUNCATED: Readonly<RegExp> = Object.freeze(
  /^Truncated failures: showing full details for first \d+ of (\d+) failures\./u,
);
const UNHANDLED: Readonly<RegExp> = Object.freeze(/^#{2,3} Unhandled Errors?\b/u);
const TIMEOUT_START: readonly string[] = Object.freeze([
  'test timed out in',
  'Worker did not start within',
]);
const FENCE = '```';

export function isReportHeader(line: string): boolean {
  return line.trim() === REPORT_HEADER;
}

export function isTimeoutMessage(message: string): boolean {
  const text = message.trim();
  return TIMEOUT_START.some((start) => text.startsWith(start)) || /\bETIMEDOUT$/u.test(text);
}

function countsOf(lines: readonly string[]): ReportCounts | undefined {
  const start = lines.findIndex((line) => line.trim() === '## Summary');
  const open = start < 0 ? -1 : lines.findIndex((line, at) => at > start && line.startsWith(FENCE));
  const close = open < 0 ? -1 : lines.findIndex((line, at) => at > open && line.startsWith(FENCE));
  if (close < 0) return undefined;
  const parsed = settleSync((): unknown => JSON.parse(lines.slice(open + 1, close).join('\n')));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { counts } = parsed.value;
  if (!isRecord(counts)) return undefined;
  const number = (value: unknown): number => (typeof value === 'number' ? value : 0);
  return {
    tests: number(counts['tests']),
    failedTests: number(counts['failedTests']),
    testFiles: number(counts['testFiles']),
    failedFiles: number(counts['failedFiles']),
  };
}

function passedPathsOf(lines: readonly string[]): readonly string[] {
  const start = lines.findIndex((line) => line.trim() === '### Passed');
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('#'));
  const found = (end < 0 ? rest : rest.slice(0, end)).flatMap((line) => {
    const path = PASSED_ENTRY.exec(line)?.[1];
    return path === undefined ? [] : [path];
  });
  return [...new Set(found)];
}

function headOf(line: string): readonly [string, string] | undefined {
  const [, id, path] = LIST_ENTRY.exec(line) ?? DETAIL_ENTRY.exec(line) ?? [];
  return id !== undefined && path !== undefined ? [id, path] : undefined;
}

function messageOf(line: string): string | undefined {
  return (LIST_MESSAGE.exec(line) ?? DETAIL_MESSAGE.exec(line))?.[1];
}

function entriesOf(lines: readonly string[]): ReadonlyMap<string, Entry> {
  const found = new Map<string, Entry>();
  let current: Entry | undefined;
  for (const line of lines) {
    const head = headOf(line);
    if (head !== undefined) {
      current = found.get(head[0]) ?? { path: head[1], messages: [] };
      found.set(head[0], current);
      continue;
    }
    if (line.startsWith('#')) current = undefined;
    const message = messageOf(line);
    if (message !== undefined) current?.messages.push(message);
  }
  return found;
}

function totalOf(lines: readonly string[]): number {
  const found = lines.map((line) => TRUNCATED.exec(line)?.[1]).find((text) => text !== undefined);
  return found === undefined ? 0 : Number(found);
}

export function readReport(lines: readonly string[]): ReportRead {
  const counts = countsOf(lines);
  const entries = entriesOf(lines);
  const failures = [...entries.values()].map((entry): ReportFailure => ({
    path: entry.path,
    timeout: entry.messages.length > 0 && entry.messages.every(isTimeoutMessage),
  }));
  const expected = Math.max(totalOf(lines), counts?.failedTests ?? 0);
  const unhandled = lines.some((line) => UNHANDLED.test(line));
  const noFiles = counts !== undefined && counts.failedFiles > 0 && entries.size === 0;
  return {
    failures,
    complete: counts !== undefined && !unhandled && !noFiles && entries.size >= expected,
    counts,
    passedPaths: passedPathsOf(lines),
  };
}

export type RerunVerdict = 'passed' | 'failed' | 'unread';

export function rerunVerdict(lines: readonly string[], paths: readonly string[]): RerunVerdict {
  const read = readReport(lines);
  const { counts } = read;
  if (counts === undefined) return 'unread';
  if (read.failures.length > 0 || counts.failedTests > 0 || counts.failedFiles > 0) return 'failed';
  const ran = counts.tests > 0 && paths.every((path) => read.passedPaths.includes(path));
  return ran ? 'passed' : 'unread';
}
