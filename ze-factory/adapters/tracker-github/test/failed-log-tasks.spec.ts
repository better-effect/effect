import { describe, expect, it } from '@rstest/core';
import { END_LINES, failedLogOf } from '../src/failed-log.ts';

const LIMIT = 400;

function row(text: string, job = 'Gates'): string {
  return `${job}\tRun step\t2026-12-24T03:26:46.4088584Z ${text}`;
}

function task(mark: '❌' | '✅', name: string, body: readonly string[]): readonly string[] {
  return [`##[group]${mark} > nx run ${name}`, ...body, '##[endgroup]'];
}

function noise(count: number, name = 'noise'): readonly string[] {
  return Array.from({ length: count }, (_, at) => `${name} ${String(at)}`);
}

function logOf(texts: readonly string[], job?: string): string {
  return texts.map((text) => row(text, job)).join('\n');
}

const END = '-- the last lines of the job --';
const shownTask = (name: string): string => `-- failed task ${name} --`;

const FORMAT = task('❌', 'tools:format-check', [
  '> oxfmt --check .',
  'src/pages/changed-lint-pages.ts (0ms)',
  'Format issues found in above 1 files. Run without `--check` to fix.',
]);

describe('failed tasks of a CI log: unit tests generated from this BDD description: Given a long log of one job where Nx prints a group for each task, When the log is cut, Then the output of a failed task that stands before the last lines is kept in front of them, under the name of the task (FLT-01), a failed task in the last lines is not written twice (FLT-02), a long output keeps its first and last lines (FLT-03), each of several failed tasks and each of several jobs keeps its own (FLT-04, FLT-05), a group inside a failed group does not end it (FLT-06), a group with no end or a passed task changes nothing else (FLT-07), and no failed task is lost between the two parts (FLT-08)', () => {
  it('[FLT-01] the output of a failed task far before the end is kept in front of the last lines, within the limit (valid)', () => {
    const cut = failedLogOf(logOf([...noise(600), ...FORMAT, ...noise(450, 'later')]), LIMIT);
    const lines = cut.split('\n');
    expect(lines.slice(0, 7)).toStrictEqual([
      'failed tasks of Gates: tools:format-check',
      '== Gates ==',
      shownTask('tools:format-check'),
      ...FORMAT.slice(1, -1),
      END,
    ]);
    expect(lines.at(-1)).toBe('later 449');
    expect(lines.length).toBeLessThanOrEqual(LIMIT);
  });

  it('[FLT-02] [regression] a failed task inside the last lines is there one time, and the last lines are the other lines of the job (valid)', () => {
    const texts = [...noise(600), ...FORMAT, ...noise(5, 'later')];
    const cut = failedLogOf(logOf(texts), LIMIT).split('\n');
    const finding = 'src/pages/changed-lint-pages.ts (0ms)';
    expect(cut.filter((line) => line === finding)).toHaveLength(1);
    expect(cut.slice(cut.indexOf(END) + 1)).toStrictEqual([
      ...noise(600).slice(5 - END_LINES),
      ...noise(5, 'later'),
    ]);
  });

  it('[FLT-03] a long output of a failed task keeps its first lines, its last lines and the count between them (exceptional)', () => {
    const long = task('❌', 'lint:test', noise(1000, 'case'));
    const cut = failedLogOf(logOf([...long, ...noise(500, 'later')]), LIMIT).split('\n');
    expect(cut[2]).toBe(shownTask('lint:test'));
    expect(cut).toContain('case 0');
    expect(cut).toContain('case 999');
    expect(cut).not.toContain('case 500');
    expect(cut.filter((line) => /^\[cut: \d+ lines\]$/u.test(line))).toHaveLength(1);
    expect(cut.length).toBeLessThanOrEqual(LIMIT);
  });

  it('[FLT-04] each of many failed tasks keeps at least its first lines and its end (exceptional)', () => {
    const names = Array.from({ length: 15 }, (_, at) => `p${String(at)}:lint`);
    const all = names.flatMap((name) => task('❌', name, noise(100, name)));
    const cut = failedLogOf(logOf([...all, ...noise(500, 'later')]), LIMIT).split('\n');
    for (const name of names) {
      expect(cut).toContain(shownTask(name));
      expect(cut).toContain(`${name} 99`);
    }
    expect(cut.at(-1)).toBe('later 499');
    expect(cut.length).toBeLessThanOrEqual(LIMIT);
  });

  it('[FLT-05] two failed jobs each keep the output of their own failed task under their header (valid)', () => {
    const lint = task('❌', 'lint:lint', ['a.ts:1:1 error']);
    const log = [
      logOf([...FORMAT, ...noise(500)], 'Gates'),
      logOf([...lint, ...noise(500)], 'Static checks'),
    ].join('\n');
    const cut = failedLogOf(log, LIMIT);
    const [gates = '', checks = ''] = cut
      .slice(cut.indexOf('== Gates =='))
      .split('== Static checks ==');
    expect(gates).toContain('changed-lint-pages.ts');
    expect(checks).toContain('a.ts:1:1 error');
  });

  it('[FLT-06] a group inside the group of a failed task does not end it (exceptional)', () => {
    const inner = task('✅', 'tools-check:run', ['inner line']);
    const outer = task('❌', 'tools:check', [...inner, 'the finding after the inner group']);
    const cut = failedLogOf(logOf([...outer, ...noise(500)]), LIMIT);
    expect(cut).toContain('the finding after the inner group');
  });

  it('[FLT-08] a failed task between the last lines of the plain cut and the shorter tail is kept too (exceptional)', () => {
    const long = task('❌', 'a:test', noise(300, 'case'));
    const short = task('❌', 'b:lint', ['b.ts:1:1 the finding']);
    const texts = [...noise(300), ...long, ...noise(200, 'mid'), ...short, ...noise(300, 'later')];
    const cut = failedLogOf(logOf(texts), LIMIT).split('\n');
    expect(cut).toContain(shownTask('a:test'));
    expect(cut.filter((line) => line === 'b.ts:1:1 the finding')).toHaveLength(1);
    expect(cut.at(-1)).toBe('later 299');
    expect(cut.length).toBeLessThanOrEqual(LIMIT);
  });

  it('[FLT-07] a passed task is not kept, and a failed group with no end is kept to the end of the log (invalid, exceptional)', () => {
    const passed = task('✅', 'kit:build', ['built']);
    const plain = failedLogOf(logOf([...passed, ...noise(500)]), LIMIT).split('\n');
    expect(plain).toStrictEqual(
      noise(LIMIT + 100)
        .slice(-LIMIT)
        .map((text) => row(text)),
    );
    const open = failedLogOf(logOf(['##[group]❌ > nx run a:b', ...noise(500)]), LIMIT).split('\n');
    expect(open[2]).toBe(shownTask('a:b'));
    expect(open.at(-1)).toBe('noise 499');
    expect(open.length).toBeLessThanOrEqual(LIMIT);
  });
});
