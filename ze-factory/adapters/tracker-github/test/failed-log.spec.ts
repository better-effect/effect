import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { END_LINES, FAILED_LOG_FLOOR, NO_OUTPUT_NOTE, failedLogOf } from '../src/failed-log.ts';
import { FAILED_LOG_LINES, githubPullRequests } from '../src/github-pull-requests.ts';
import type { GhRun } from '../src/index.ts';

const rowsOf = (job: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => `${job}\tRun step\tline ${String(index)}`);

const STAMP = '2026-12-24T04:10:54.7305140Z ';
const ciRow = (job: string, text: string): string => `${job}\tRepository gates\t${STAMP}${text}`;
const failedTask = (job: string, task: string, output: readonly string[]): string[] =>
  [`##[group]\u001B[31m❌\u001B[39m > nx run ${task}`, ...output, '##[endgroup]'].map((text) =>
    ciRow(job, text),
  );
const noiseOf = (job: string, count: number): string[] =>
  rowsOf(job, count).map((row) => ciRow(job, row.split('\t')[2] ?? ''));

describe('failed log of a run: unit tests generated from this BDD description: Given the log of the failed jobs of one CI run, When the log is cut to the line limit, Then a log of one job keeps its last lines, a log of several jobs keeps the last lines of each job under a header with the job name, no job is cut away, and a job with failed Nx tasks shows the output of each failed task in place of its last lines, the names of all failed tasks stand first, and a task whose output has no room is marked as cut', () => {
  it('[ADTG-85] a log of one job keeps only the last lines up to the limit, with no header (valid)', () => {
    const log = rowsOf('test', 600).join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut).toHaveLength(400);
    expect(cut.at(-1)).toBe('test\tRun step\tline 599');
    expect(cut[0]).toBe('test\tRun step\tline 200');
  });

  it('[ADTG-86] a log of two failed jobs keeps the lint job whole and the tail of the long test job, each under its header (valid)', () => {
    const log = [...rowsOf('lint', 30), ...rowsOf('test', 600)].join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut[0]).toBe('== lint ==');
    expect(cut.slice(1, 31)).toStrictEqual(rowsOf('lint', 30));
    expect(cut[31]).toBe('== test ==');
    expect(cut.slice(32)).toHaveLength(200);
    expect(cut.at(-1)).toBe('test\tRun step\tline 599');
  });

  it('[ADTG-87] many failed jobs each keep at least the floor of lines, even when the limit shared by the jobs is smaller (valid)', () => {
    const jobs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const log = jobs.flatMap((job) => rowsOf(job, 100)).join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut).toHaveLength(jobs.length * (FAILED_LOG_FLOOR + 1));
    expect(cut.filter((line) => line.startsWith('== '))).toHaveLength(jobs.length);
  });

  it('[ADTG-88] a line with no tab belongs to the job before it, and blank lines before the first job make no job (invalid)', () => {
    const log = ['', 'a\tstep\tone', 'continued without a tab', 'b\tstep\ttwo'].join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut).toStrictEqual([
      '== a ==',
      'a\tstep\tone',
      'continued without a tab',
      '== b ==',
      'b\tstep\ttwo',
    ]);
  });

  it('[ADTG-89] an empty log gives an empty text, and a log with no tab at all is cut like one job (exceptional)', () => {
    expect(failedLogOf('', 400)).toBe('');
    const plain = Array.from({ length: 500 }, (_, index) => `plain ${String(index)}`).join('\n');
    const cut = failedLogOf(plain, 400).split('\n');
    expect(cut).toHaveLength(400);
    expect(cut.at(-1)).toBe('plain 499');
  });

  it('[ADTG-90] the failedLog of the port runs gh run view --log-failed once and cuts its answer per job (valid)', async () => {
    const seen: (readonly string[])[] = [];
    const log = [...rowsOf('lint', 5), ...rowsOf('test', 500)].join('\n');
    const run: GhRun = (args) => {
      seen.push(args);
      return async () => Promise.resolve(ok(log));
    };
    const port = githubPullRequests({
      run,
      repository: 'octo/repo',
      trust: NO_TRUSTED_LOGINS,
    });
    const result = await port.failedLog(77)({});
    expect(seen).toStrictEqual([['run', 'view', '77', '-R', 'octo/repo', '--log-failed']]);
    expect(result.kind).toBe('ok');
    const text = result.kind === 'ok' ? result.value : '';
    expect(text.startsWith('== lint ==')).toBe(true);
    expect(text).toContain('== test ==');
    expect(text.split('\n').length).toBeLessThanOrEqual(FAILED_LOG_LINES + 2);
  });

  it('[ADTG-100] a failed Nx task far above the end of its job is shown with its file, without colours, times and warning lines (valid)', () => {
    const log = [
      ...failedTask('Gates', 'tools:format-check', [
        '',
        'warning: an old export has no doc block',
        'packages/kernel/src/internal/abandon.ts (0ms)',
      ]),
      ...noiseOf('Gates', 600),
    ].join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut.slice(0, 5)).toStrictEqual([
      'failed tasks of Gates: tools:format-check',
      '== Gates ==',
      '-- failed task tools:format-check --',
      'packages/kernel/src/internal/abandon.ts (0ms)',
      '-- the last lines of the job --',
    ]);
    expect(cut).toHaveLength(5 + END_LINES);
    expect(cut.at(-1)).toBe('line 599');
  });

  it('[ADTG-101] each failed task of two jobs is shown, and a job with no failed task keeps its last lines (valid)', () => {
    const log = [
      ...failedTask('Static checks', 'kernel:api-report', ['scope.ts has no doc block']),
      ...failedTask('Static checks', 'core:api-report', ['timeout.ts has no doc block']),
      ...noiseOf('CI', 80),
    ].join('\n');
    const cut = failedLogOf(log, 400).split('\n');
    expect(cut).toContain('scope.ts has no doc block');
    expect(cut).toContain('timeout.ts has no doc block');
    expect(cut.slice(cut.indexOf('== CI ==') + 1)).toHaveLength(FAILED_LOG_FLOOR);
  });

  it('[ADTG-102] one long output fills the whole limit and says how many lines are cut, and a short output leaves its room to the long one (valid)', () => {
    const output = Array.from({ length: 500 }, (_, index) => `out ${String(index)}`);
    const one = failedLogOf(failedTask('Unit', 'cli:test', output).join('\n'), 400).split('\n');
    expect(one).toContain('out 0');
    expect(one).toContain('out 499');
    expect(one).toHaveLength(400);
    const kept = one.slice(3, one.indexOf('-- the last lines of the job --'));
    expect(kept).toContain(`[cut: ${String(500 - (kept.length - 1))} lines]`);
    const two = failedLogOf(
      [
        ...failedTask('Unit', 'core:test', ['short']),
        ...failedTask('Unit', 'cli:test', output),
      ].join('\n'),
      400,
    ).split('\n');
    expect(two).toContain('short');
    expect(two.filter((line) => line.startsWith('out ')).length).toBeGreaterThan(350);
    expect(two.length).toBeLessThanOrEqual(400);
  });

  it('[ADTG-104] with 40 failed tasks the log starts with the name of each task, stays inside the limit, shows the tasks that fit and marks the others as cut (invalid)', () => {
    const output = Array.from({ length: 50 }, (_, index) => `out ${String(index)}`);
    const tasks = Array.from({ length: 40 }, (_, index) => `p${String(index)}:lint`);
    const cut = failedLogOf(
      tasks.flatMap((task) => failedTask('Static', task, output)).join('\n'),
      400,
    ).split('\n');
    expect(cut.length).toBeLessThanOrEqual(400);
    const list = cut.slice(0, cut.indexOf('== Static =='));
    const names = list.flatMap((line) => line.replace('failed tasks of Static: ', '').split(', '));
    expect(names.map((name) => name.replace(` ${NO_OUTPUT_NOTE}`, ''))).toStrictEqual(tasks);
    const marked = names.filter((name) => name.endsWith(NO_OUTPUT_NOTE)).length;
    const shown = cut.filter((line) => line.startsWith('-- failed task ')).length;
    expect(shown).toBeGreaterThan(20);
    expect(marked + shown).toBe(tasks.length);
  });

  it('[ADTG-105] failed tasks in so many jobs that the headers alone pass the limit still give the names first and a line that says what is cut (exceptional)', () => {
    const jobs = Array.from({ length: 200 }, (_, index) => `job${String(index)}`);
    const cut = failedLogOf(
      jobs.flatMap((job) => failedTask(job, 'a:lint', ['x'])).join('\n'),
      400,
    );
    const lines = cut.split('\n');
    expect(lines).toHaveLength(400);
    expect(lines[199]).toBe(`failed tasks of job199: a:lint ${NO_OUTPUT_NOTE}`);
    expect(lines.at(-1)).toContain('[cut: ');
  });

  it('[ADTG-103] a failed task whose group never ends, because the job was cancelled, is shown to the last line (exceptional)', () => {
    const log = failedTask('Unit', 'cli:test', ['started']).slice(0, -1).join('\n');
    expect(failedLogOf(log, 400).split('\n').slice(0, 4)).toStrictEqual([
      'failed tasks of Unit: cli:test',
      '== Unit ==',
      '-- failed task cli:test --',
      'started',
    ]);
  });
});
