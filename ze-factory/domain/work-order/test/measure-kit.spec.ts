import { describe, expect, it } from '@rstest/core';
import {
  baseCheckArgs,
  baseCheckLine,
  notRunText,
  planFilesOf,
  reportText,
} from '../src/measure-kit.ts';

const FILE = '/main/.git/run/inputs/issue.md';

function plan(how: readonly string[], other: readonly string[] = []): string {
  return [
    'Base: abc1234',
    '## What',
    '### packages/other/src/what.ts',
    '## 🛠️ How (one PR closes this issue)',
    ...how,
    '## Caveats',
    ...other,
  ].join('\n');
}

describe('measure-kit: unit tests generated from this BDD description: Given the text of a plan and a path of the saved issue body, When the command lines and the plan files are made, Then the base check names the saved file and never the issue, the plan files are the existing lintable paths under the How heading that are not new, with any other note, a number or a line in the heading (ADMK-68), an unsafe or foreign path is dropped, and a report starts with its command line and exit code', () => {
  it('[ADMK-01] the base check takes the saved file in the build tool form, and never --issue', () => {
    expect(baseCheckArgs(FILE)).toStrictEqual([
      'nx',
      'run',
      'tools-plan-base-check:run',
      '--output-style=static',
      `--args=--file ${FILE}`,
    ]);
    expect(baseCheckLine(FILE)).toBe(
      `NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file ${FILE}"`,
    );
    expect([baseCheckLine(FILE), ...baseCheckArgs(FILE)].join(' ')).not.toContain('--issue');
  });

  it('[ADMK-02] only the file headings under How count, in order, once each', () => {
    const text = plan(
      [
        '### packages/a/src/x.ts',
        '### `packages/a/test/x.spec.ts`',
        '### packages/a/src/x.ts',
        '### tools/scripts/y.mts',
      ],
      ['### packages/c/src/after.ts'],
    );
    expect(planFilesOf(text)).toStrictEqual([
      'packages/a/src/x.ts',
      'packages/a/test/x.spec.ts',
      'tools/scripts/y.mts',
    ]);
  });

  it('[ADMK-03] a new file, a file that the lint does not read, and a heading with other words are skipped', () => {
    const text = plan([
      '### packages/a/src/new.ts (new)',
      '### docs/readme.md',
      '### package.json',
      '### packages/a/src/moved.ts (moved)',
      '### packages/a/src/kept.tsx',
    ]);
    expect(planFilesOf(text)).toStrictEqual(['packages/a/src/kept.tsx']);
  });

  it('[ADMK-68] a heading with a note, a number or a line names its file, and a deleted or a new file does not (valid, invalid)', () => {
    const text = plan([
      '### packages/a/src/a.ts (edit)',
      '### 2. `packages/a/src/b.ts`',
      '### packages/a/src/c.ts:12-20',
      '### packages/a/src/d.ts (new exports)',
      '### packages/a/src/e.ts (deleted)',
      '### packages/a/src/f.ts (new, generated)',
      '### Order of the work',
    ]);
    expect(planFilesOf(text)).toStrictEqual([
      'packages/a/src/a.ts',
      'packages/a/src/b.ts',
      'packages/a/src/c.ts',
      'packages/a/src/d.ts',
    ]);
  });

  it('[ADMK-04] a path that climbs out of the tree, an absolute path and a path with a space or a shell character is dropped', () => {
    const text = plan([
      '### ../outside/x.ts',
      '### packages/../../x.ts',
      '### /etc/x.ts',
      '### packages/a/./x.ts',
      '### packages/a/$(x).ts',
      '### packages/a/ok.ts',
    ]);
    expect(planFilesOf(text)).toStrictEqual(['packages/a/ok.ts']);
  });

  it('[ADMK-05] no How heading, an empty text and a plan with sixty one files give none, none and sixty', () => {
    expect(planFilesOf('## Plan\n### packages/a/src/x.ts')).toStrictEqual([]);
    expect(planFilesOf('')).toStrictEqual([]);
    const many = Array.from({ length: 61 }, (_, at) => `### packages/a/src/f${String(at)}.ts`);
    expect(planFilesOf(plan(many))).toHaveLength(60);
  });

  it('[ADMK-06] a report starts with the command line, the folder and the exit code, then the optional note and the output', () => {
    expect(reportText({ line: 'cmd a', cwd: '/w', code: 1, note: 'a note', output: 'out' })).toBe(
      '$ cmd a\ncwd: /w\nexit code: 1\na note\n\nout\n',
    );
    expect(
      reportText({
        line: 'cmd b',
        cwd: '/w',
        code: undefined,
        note: undefined,
        output: 'not run: x',
      }),
    ).toBe('$ cmd b\ncwd: /w\nexit code: none\n\nnot run: x\n');
  });

  it('[ADMK-07] a measurement that did not run says why under its command line', () => {
    expect(notRunText('cmd c', 'no scratch worktree')).toBe(
      '$ cmd c\nexit code: none\nnot run: no scratch worktree\n',
    );
  });
});
