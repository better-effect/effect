import { describe, expect, it } from '@rstest/core';
import { stoppedEarly } from '../src/gate-affected.ts';
import { failureReportOf } from '../src/gate-spec-parse.ts';

const PLACE = { root: '/tree', projectRoots: new Map<string, string>(), fullLogs: new Map() };
const BAILED = [
  '> nx run kernel:api-report',
  '',
  'error: the API report differs',
  '',
  ' NX   Running targets lint, test for 3 projects failed',
  '',
  'Tasks not run because their dependencies failed, --nx-bail=true, or their batch ended before reaching them:',
  '',
  '- cli:test',
  '- core:test',
  '- cli:lint',
  '',
  'Failed tasks:',
  '',
  '- kernel:api-report',
  '',
].join('\n');
const ONLY_SKIPPED = BAILED.replace('- kernel:api-report\n', '');

describe('tasks that a stopped run skipped: unit tests generated from this BDD description: Given the log of the group affected that stopped at its first failed task and lists the test tasks it did not run, When the gate reads the report, Then with a named failed task the skipped test tasks are no fault of the tool and the model gets the named failure, with no named failure the skipped test tasks stay a fault of the tool, a RED run that expects failures keeps them as a fault because a skipped test can hide a case, and a task whose log could not be read stays a fault beside any named failure (GSE-01)', () => {
  it('[GSE-01] a failed task that is no test, with test tasks skipped after it, leaves nothing unread and keeps the failed task (valid)', () => {
    const report = failureReportOf(BAILED, PLACE);
    expect(report.unread).toStrictEqual(['cli:test (not run)', 'core:test (not run)']);
    const judged = stoppedEarly(report, false);
    expect(judged.unread).toStrictEqual([]);
    expect(judged.otherTasks).toStrictEqual(['kernel:api-report']);
  });

  it('[GSE-02] skipped test tasks with no named failed task stay unread (invalid)', () => {
    const report = failureReportOf(ONLY_SKIPPED, PLACE);
    expect(stoppedEarly(report, false).unread).toStrictEqual(report.unread);
    expect(report.unread.length).toBeGreaterThan(0);
  });

  it('[GSE-03] a RED run that expects failures keeps the skipped test tasks unread (invalid)', () => {
    const report = failureReportOf(BAILED, PLACE);
    expect(stoppedEarly(report, true).unread).toStrictEqual(report.unread);
  });

  it('[GSE-04] a task whose log could not be read stays unread beside the skipped ones (exceptional)', () => {
    const report = failureReportOf(BAILED, PLACE);
    const mixed = { ...report, unread: [...report.unread, 'wire:test'] };
    expect(stoppedEarly(mixed, false).unread).toStrictEqual(mixed.unread);
  });
});
