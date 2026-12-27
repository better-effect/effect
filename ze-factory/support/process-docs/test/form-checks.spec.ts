import { describe, expect, it } from '@rstest/core';
import {
  emptyDoProblems,
  flowTagProblems,
  nameProblems,
  pathProblems,
  routeTitleProblems,
  stepNumberProblems,
  tableProblems,
  titleProblems,
} from '../src/form-checks.ts';

const FILE = 'handbook/tasks/run.md';
const FOLDER = Object.freeze({
  folder: 'handbook',
  files: Object.freeze([FILE, 'handbook/routes/in-plan.md', 'handbook/LICENSE']),
});

const pathsOf = (text: string): readonly string[] => pathProblems(FILE, text, FOLDER);
const steps = (numbers: readonly number[]): string =>
  `# Task: x\n\n<steps>\n\n${numbers.map((number) => `${String(number)}. \`a.md\``).join('\n')}\n\n</steps>\n`;
const doOf = (body: string): string => `# W\n\n<do>\n\n${body}\n\n</do>\n`;

describe('the form checks of the process files', () => {
  it('[PFC-01] a path with no ending or another ending that names nothing is reported with its line, and a Markdown path is left to the link check (invalid)', () => {
    expect(
      pathsOf(
        '# T\n\n- See `handbook/gone` and `handbook/tasks/gone.ts`.\n- `handbook/tasks/gone.md`\n- `handbook/old/`\n',
      ),
    ).toStrictEqual([
      `${FILE}:3 names handbook/gone`,
      `${FILE}:3 names handbook/tasks/gone.ts`,
      `${FILE}:5 names handbook/old/`,
    ]);
    expect(
      pathsOf(
        '- `handbook/gone.ts:12`\n- `handbook/tasks/gone.md:12`\n- `handbook/tasks/gone.md#part`\n',
      ),
    ).toStrictEqual([
      `${FILE}:1 names handbook/gone.ts`,
      `${FILE}:2 names handbook/tasks/gone.md`,
      `${FILE}:3 names handbook/tasks/gone.md`,
    ]);
  });

  it('[PFC-02] a folder, a file, a placeholder and a text that is no path of the folder pass, and a near miss does not (valid, invalid)', () => {
    for (const named of [
      'handbook/tasks',
      'handbook/tasks/',
      'handbook/LICENSE',
      'handbook/...',
      'handbook/…',
      'handbook/<state>/x',
      'handbook/*',
      'handbook/{a,b}',
      'handbook/$x',
      'handbook/tasks/run.md:12',
      'handbook/tasks/run.md#part',
      'handbooks/gone',
      'handbook/a b',
    ]) {
      expect(pathsOf(`- See \`${named}\`.\n`)).toStrictEqual([]);
    }
    expect(pathsOf('- See handbook/gone.\n')).toStrictEqual([]);
    expect(pathsOf('')).toStrictEqual([]);
    expect(pathsOf('- `handbook/task`\n')).toStrictEqual([`${FILE}:1 names handbook/task`]);
  });

  it('[PFC-03] a file has one title, on its first line, and a code block holds no title (valid, invalid)', () => {
    expect(titleProblems(FILE, '# A\n\n## Part\n\n```sh\n# install\n```\n')).toStrictEqual([]);
    expect(titleProblems(FILE, '# A\n\n~~~sh\n# install\n~~~\n')).toStrictEqual([]);
    expect(titleProblems(FILE, '# A\r\n\r\n```\r\n# x\r\n```\r\n')).toStrictEqual([]);
    for (const text of ['', 'A\n', '\n# A\n']) {
      expect(titleProblems(FILE, text)).toStrictEqual([`${FILE}:1 is no title line`]);
    }
    expect(titleProblems(FILE, '# A\n\n# B\n')).toStrictEqual([`${FILE}:3 is a second title`]);
    expect(titleProblems(FILE, '# A\r\n\r\n# B\r\n')).toStrictEqual([
      `${FILE}:3 is a second title`,
    ]);
  });

  it('[PFC-04] the title of a route starts with "Route:" (valid, invalid)', () => {
    expect(routeTitleProblems(FILE, '# Route: in plan\n')).toStrictEqual([]);
    expect(routeTitleProblems(FILE, '# Route: in plan\r\n')).toStrictEqual([]);
    for (const text of ['# Routes: x\n', '# In plan\n', '# A route: x\n']) {
      expect(routeTitleProblems(FILE, text)).toStrictEqual([
        `${FILE}:1 does not start with "Route:"`,
      ]);
    }
  });

  it('[PFC-05] the first row of a table is reported, and one bar or a code block is no table (valid, invalid)', () => {
    expect(tableProblems(FILE, '# A\n\nA | B\n')).toStrictEqual([]);
    expect(tableProblems(FILE, '# A\n\n```\n| a | b |\n```\n')).toStrictEqual([]);
    expect(tableProblems(FILE, '# A\n\n~~~\n| a | b |\n~~~\n')).toStrictEqual([]);
    expect(
      tableProblems(FILE, '# A\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n| c | d |\n'),
    ).toStrictEqual([`${FILE}:3 is a table row`]);
  });

  it('[PFC-06] each part of a file name is in lower case with hyphens, and a README is allowed (valid, invalid)', () => {
    for (const file of [FILE, 'handbook/tasks/step-2.md', 'handbook/tasks/README.md']) {
      expect(nameProblems(file)).toStrictEqual([]);
    }
    for (const file of [
      'handbook/tasks/a--b.md',
      'handbook/tasks/a.b.md',
      'handbook/tasks/Run.md',
      'handbook/tasks/run_a.md',
      'handbook/Tasks/run.md',
    ]) {
      expect(nameProblems(file)).toStrictEqual([`${file} is not in lower case with hyphens`]);
    }
  });

  it('[PFC-07] the steps count from 1, and the first wrong place is reported (valid, invalid)', () => {
    expect(stepNumberProblems(FILE, steps([1, 2, 3]))).toStrictEqual([]);
    expect(stepNumberProblems(FILE, steps([1, 1]))).toStrictEqual([
      `${FILE}: step 2 has the number 1`,
    ]);
    expect(stepNumberProblems(FILE, steps([0, 1]))).toStrictEqual([
      `${FILE}: step 1 has the number 0`,
    ]);
    expect(stepNumberProblems(FILE, steps([1, 2, 4, 6]))).toStrictEqual([
      `${FILE}: step 3 has the number 4`,
    ]);
  });

  it('[PFC-08] a do section holds a list with a dash or a number (valid, invalid)', () => {
    expect(emptyDoProblems(FILE, doOf('- Work.'))).toStrictEqual([]);
    expect(emptyDoProblems(FILE, doOf('1. Work.'))).toStrictEqual([]);
    for (const body of ['', 'Work.']) {
      expect(emptyDoProblems(FILE, doOf(body))).toStrictEqual([
        `${FILE}: the do section has no step`,
      ]);
    }
  });

  it('[PFC-09] a knowledge file has no when, do or then tags, and a sentence may name one (valid, invalid)', () => {
    expect(
      flowTagProblems(FILE, '# K\n\nThe `<when>` section says when.\n\n<setup>\n\n</setup>\n'),
    ).toStrictEqual([]);
    expect(flowTagProblems(FILE, '# K\n\n<do>\n\n- x\n\n</do>\n')).toStrictEqual([
      `${FILE}: a knowledge file has do tags`,
    ]);
    expect(
      flowTagProblems(FILE, '# K\n\n<when>\n\n</when>\n\n<do>\n\n</do>\n\n<then>\n\n</then>\n'),
    ).toStrictEqual([
      `${FILE}: a knowledge file has when tags`,
      `${FILE}: a knowledge file has do tags`,
      `${FILE}: a knowledge file has then tags`,
    ]);
  });
});
