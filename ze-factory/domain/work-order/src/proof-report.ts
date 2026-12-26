import { readReport } from '@better-effect/zf-gates';
import { plainText } from '@better-effect/zf-model';
import { countsLine, failuresOf } from './test-report.ts';

const LINE_LIMIT = 600;
const LINES_LIMIT = 200;
const SECTION: Readonly<RegExp> = Object.freeze(/^#{1,3} /u);
const FACT: Readonly<RegExp> = Object.freeze(
  /^(?:- )?(?:ran on|command|exit code|counts|note|not run): |^\$ |^You asked for: /u,
);
const CASE: Readonly<RegExp> = Object.freeze(
  /^- (?:`.+`: error type: |no failed case$|and \d+ more: )/u,
);
const FAULT: Readonly<RegExp> = Object.freeze(
  /\berror TS\d+: |^\s*(?:[✖✗×] |FAIL\b)|^\s*(?:Assertion|Type|Reference|Syntax|Range)?Error: |^changed-lint: \d|^\s*Found \d+ (?:warnings?|errors?)\b|^\s*NX\s+(?:Successfully ran|Ran|Running) target /u,
);
const ASSIGNMENT: Readonly<RegExp> = Object.freeze(
  /^\s*(?:export |declare -x |set )?[A-Za-z_][A-Za-z0-9_]*=/u,
);
const TARGET_HEAD = '$ ';

function cut(line: string): string {
  return line.length <= LINE_LIMIT ? line : `${line.slice(0, LINE_LIMIT)} [cut]`;
}

function kept(lines: readonly string[], wanted: readonly Readonly<RegExp>[]): readonly string[] {
  return lines
    .filter((line) => !ASSIGNMENT.test(line) && wanted.some((pattern) => pattern.test(line)))
    .map(cut);
}

function targetLines(lines: readonly string[]): readonly string[] {
  const end = lines.indexOf('');
  const head = end === -1 ? lines : lines.slice(0, end);
  const output = end === -1 ? [] : lines.slice(end);
  const read = readReport(output);
  const report = read.counts === undefined ? [] : [countsLine({ read }), ...failuresOf({ read })];
  return [...kept(head, [FACT]), '', ...report.map(cut), ...kept(output, [FAULT])];
}

export function proofReportOf(report: string): string {
  const lines = plainText(report).split(/\r?\n/u);
  const all = report.startsWith(TARGET_HEAD)
    ? targetLines(lines)
    : kept(lines, [SECTION, FACT, CASE]);
  const more = all.length - LINES_LIMIT;
  const shown = more > 0 ? [...all.slice(0, LINES_LIMIT), `(${String(more)} more lines)`] : all;
  return `${shown.join('\n')}\n`;
}
