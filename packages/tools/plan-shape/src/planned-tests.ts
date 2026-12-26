import { criteriaOf } from '@better-effect/tools-plan-base-check';
import { fileBlocks, LINE_BREAK, outsideFences } from './parse.ts';
import type { FileBlock, PlanProblem } from './parse.ts';

const TEST_FILE: Readonly<RegExp> = Object.freeze(
  /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:test|tests|__tests__)\//,
);
const TEST_SECTION: Readonly<RegExp> = Object.freeze(/^#{2,6}\s.*\btests?\b/i);
const HEADING: Readonly<RegExp> = Object.freeze(/^#{1,6}\s/);
const NO_TEST: Readonly<RegExp> = Object.freeze(/\bno (?:planned |new )?test\b\W+\p{L}/iu);
const FULL_CHECK: Readonly<RegExp> = Object.freeze(
  /\bfull check\b|\bevery gate passes\b|\bpnpm check\b/i,
);
const LEFT_OUT: Readonly<RegExp> = Object.freeze(
  /^(?:\*\*)?(?:\((?:moved|removed)|moved|removed|~~)/i,
);
const RED_BLOCK: Readonly<RegExp> = Object.freeze(/<!--\s*red-files\b[\s\S]*?-->/);
const NO_RED_FILES: Readonly<RegExp> = Object.freeze(/\bRED files:\s*none\b/i);
const WHOLE_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/);

function numbersIn(list: string): readonly number[] {
  return [...list.matchAll(/(\d+)(?:\s*(?:to|-|–)\s*(\d+))?/g)].flatMap((found) => {
    const first = Number(found[1]);
    const last = found[2] === undefined ? first : Number(found[2]);
    const length = Math.max(0, Math.min(last - first, 200)) + 1;
    return Array.from({ length }, (_item, at) => first + at);
  });
}

function namesIn(text: string): ReadonlySet<string> {
  const lists =
    /\b(?:criteri(?:on|a)|AC)\b[\s:#*-]*(\d+(?:\s*(?:,\s*and|,|and|to|-|–|\+)\s*(?:criteri(?:on|a)\s+)?\d+)*)/gi;
  const numbers = [...text.matchAll(lists)].flatMap((found) => numbersIn(found[1] ?? ''));
  return new Set(numbers.map(String));
}

function isSpec(block: FileBlock): boolean {
  return TEST_FILE.test(block.name.replace(/\s+\([^()]*\)$/, ''));
}

function testLines(text: string): readonly string[] {
  const lines = outsideFences(text);
  const blocks = fileBlocks(lines)
    .filter((block) => isSpec(block))
    .flatMap((block) => block.lines.map((line) => line.text));
  let inside = false;
  const others = lines.filter((line) => {
    if (HEADING.test(line.text)) inside = TEST_SECTION.test(line.text);
    return inside || NO_TEST.test(line.text);
  });
  return [...blocks, ...others.map((line) => line.text)];
}

function problem(message: readonly string[]): PlanProblem {
  return { line: 0, guide: 'plan', message };
}

function criterionProblems(text: string, prefix: string): readonly PlanProblem[] {
  const live = criteriaOf(text).filter((criterion) => !LEFT_OUT.test(criterion.text));
  if (live.length === 0) {
    return [
      problem([
        `${prefix} the plan has no acceptance criterion.`,
        'Fix: write each criterion as a numbered item under the heading "Acceptance criteria".',
      ]),
    ];
  }
  const planned = testLines(text).join('\n');
  const numbers = namesIn(planned);
  return live.flatMap((criterion) => {
    if (!criterion.isNumbered) {
      return [
        problem([
          `${prefix} the criterion ${criterion.name} has no number.`,
          'Fix: number each criterion, a test names it by its number.',
        ]),
      ];
    }
    const { name } = criterion;
    const named = WHOLE_NUMBER.test(name) ? numbers.has(name) : planned.includes(name);
    if (named || FULL_CHECK.test(criterion.text)) return [];
    return [
      problem([
        `${prefix} the criterion ${name} has no planned test.`,
        `Fix: name "criterion ${name}" in the block of the test file that covers it, or write "criterion ${name}: no test, <the reason>".`,
      ]),
    ];
  });
}

function redProblems(text: string, prefix: string): readonly PlanProblem[] {
  const hasSpec = fileBlocks(outsideFences(text)).some((block) => isSpec(block));
  if (!hasSpec || RED_BLOCK.test(text) || NO_RED_FILES.test(text)) return [];
  return [
    problem([
      `${prefix} the plan lists test files and has no RED block and no line "RED files: none".`,
      'Fix: add the lines "<!-- red-files", one path per line, and "-->" for the files that RED commits. When every listed test stands on main and stays green, write "RED files: none".',
    ]),
  ];
}

export function checkFiles(text: string, prefix: string): readonly PlanProblem[] {
  if (fileBlocks(outsideFences(text)).length > 0) return [];
  return [
    problem([
      `${prefix} the plan has no file block.`,
      'Fix: under the heading "How", write one "### <path>" block for each file.',
    ]),
  ];
}

export function checkTests(text: string, prefix: string): readonly PlanProblem[] {
  return [...criterionProblems(text, prefix), ...redProblems(text, prefix)];
}

export function withoutRedBlock(text: string): string {
  const found = RED_BLOCK.exec(text);
  if (found === null) return text;
  const breaks = found[0].split(LINE_BREAK).slice(1);
  return text.replace(found[0], () => breaks.map(() => '\n').join(''));
}
