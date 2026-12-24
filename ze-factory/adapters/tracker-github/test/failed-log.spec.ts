import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { FAILED_LOG_FLOOR, failedLogOf } from '../src/failed-log.ts';
import { FAILED_LOG_LINES, githubPullRequests } from '../src/github-pull-requests.ts';
import type { GhRun } from '../src/index.ts';

const rowsOf = (job: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => `${job}\tRun step\tline ${String(index)}`);

describe('failed log of a run: unit tests generated from this BDD description: Given the log of the failed jobs of one CI run, When the log is cut to the line limit, Then a log of one job keeps its last lines, a log of several jobs keeps the last lines of each job under a header with the job name, and no job is cut away', () => {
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
});
