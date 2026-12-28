import { describe, expect, it } from '@rstest/core';
import { runIDOfLink, sectionsOf } from '../src/red-check-log.ts';
import { redChecksBody, rerunBody, rerunPhrase } from '../src/red-check-text.ts';

const AT = '2026-12-26T10:00:00.1234567Z';
const raw = (job: string, step: string, text: string): string => `${job}\t${step}\t${AT} ${text}`;
const HEAD = 'c'.repeat(40);
const GROUPED = [
  'failed tasks of Affected: kernel:test',
  'failed tasks of Verdict: x',
  '== Affected ==',
  '-- failed task kernel:test --',
  'FAIL test/scope.spec.ts > closes',
  'AssertionError: expected 1 to be 2',
  '== Verdict ==',
  'no approval',
].join('\n');

describe('the log of a red check: unit tests generated from this BDD description: Given the log file of a failed CI run, When the runner reads it, Then each job but Verdict and CI is one section with its failed step or task and the specs that it names (RCKL-01, RCKL-02), only a fault of the machine or the network with no failed test, type or lint error counts as outside the PR (RCKL-03), an empty log gives no section and a link with no run gives no id (RCKL-04), the text holds the names, the head, the step and a bounded tail that cannot close its fence (RCKL-05), and an unread log and a rerun are named (RCKL-06)', () => {
  it('[RCKL-01] a grouped log gives its job with the task and the spec, and no section of the review job (valid)', () => {
    expect(sectionsOf(GROUPED)).toStrictEqual([
      {
        job: 'Affected',
        steps: ['kernel:test'],
        specs: ['test/scope.spec.ts'],
        lines: GROUPED.split('\n').slice(3, 6),
        outside: false,
      },
    ]);
  });

  it('[RCKL-02] a raw log gives the step of each job without the time (valid)', () => {
    const log = [
      raw('Gates', 'Clean room', 'shared lines: 3'),
      raw('Lint', 'UNKNOWN STEP', 'oops'),
      raw('CI', 'Sum', 'a job failed'),
    ].join('\n');
    expect(sectionsOf(log).map((each) => [each.job, each.steps, each.lines])).toStrictEqual([
      ['Gates', ['Clean room'], ['shared lines: 3']],
      ['Lint', [], ['oops']],
    ]);
  });

  it('[RCKL-03] a lost machine or network is outside the PR, and not when a test, type or lint error stands beside it (valid, invalid)', () => {
    const outside = (...texts: readonly string[]): readonly boolean[] =>
      sectionsOf(texts.map((text) => raw('Job', 'Run', text)).join('\n')).map(
        (each) => each.outside,
      );
    expect(outside('The runner has received a shutdown signal.')).toStrictEqual([true]);
    expect(outside('ENOSPC: no space left on device, write')).toStrictEqual([true]);
    expect(outside('Error: The operation was canceled.')).toStrictEqual([false]);
    expect(outside('ENOSPC', 'a.ts(1,2): error TS2322: no')).toStrictEqual([false]);
    expect(outside('ENOSPC', 'changed-lint: 3 files, 2 findings')).toStrictEqual([false]);
    expect(outside('ENOSPC', 'changed-lint: 3 files, 0 findings')).toStrictEqual([true]);
  });

  it('[RCKL-04] an empty log gives no section, and a link with no run gives no id (exceptional)', () => {
    expect(sectionsOf('\n \n')).toStrictEqual([]);
    expect(runIDOfLink('https://ci.test/other/7')).toBeUndefined();
    expect(runIDOfLink('https://github.com/o/r/actions/runs/55/job/9')).toBe(55);
  });

  it('[RCKL-05] the text names the checks, the head, the step and the spec, and keeps a bounded tail in one fence (valid)', () => {
    const sections = [
      {
        job: 'Tests',
        steps: ['kernel:test'],
        specs: ['/home/runner/work/e/e/packages/kernel/test/a.spec.ts', 'test/other.spec.ts'],
        lines: [...Array.from({ length: 90 }, (_, at) => `line ${String(at)}`), '~~~~ end'],
        outside: false,
      },
    ];
    const text = redChecksBody({
      head: HEAD,
      checks: [{ name: 'Tests', state: 'failure', link: 'https://x.test/runs/5' }],
      logs: [{ run: 5, sections }],
      changed: ['packages/kernel/test/a.spec.ts'],
      rerun: undefined,
    });
    expect(text.split('\n')[0]).toBe('CI RED Tests');
    expect(text).toContain(`- Head: ${HEAD}`);
    expect(text).toContain('- `Tests`: https://x.test/runs/5');
    expect(text).toContain('- Failed step: `kernel:test`');
    expect(text).toContain('- Named spec: `packages/kernel/test/a.spec.ts`\n');
    expect(text).toContain('- Named spec: `test/other.spec.ts`, not in the PR');
    expect(text).toContain('the last 60 lines');
    expect(text).not.toContain('line 30\n');
    expect(text.match(/~~~~/gu)).toHaveLength(2);
  });

  it('[RCKL-06] an unread log and an earlier rerun are named in the text (exceptional)', () => {
    const text = redChecksBody({
      head: HEAD,
      checks: [{ name: 'Tests', state: 'failure', link: '' }],
      logs: [{ run: 5, sections: undefined }],
      changed: [],
      rerun: 5,
    });
    expect(text).toContain('The log of run 5 could not be read.');
    expect(text).toContain('started run 5 again once');
    expect(rerunBody(5, HEAD).startsWith(`${rerunPhrase(5)}:`)).toBe(true);
  });
});
