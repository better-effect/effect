import { describe, expect, it } from '@rstest/core';
import { check, itemOf, pullOf } from '@better-effect/zf-process-rules/testkit';
import { inputFilesOf } from '../src/inputs.ts';

describe('pr-checks.json of the inputs', () => {
  it('[ADIN-31] [regression] each check has the id of its CI run, and null when it has no run (valid, invalid)', () => {
    const checks = [check('lint', 'failure', 123), check('review/verdict', 'success')];
    const files = inputFilesOf({
      state: 'merge',
      snapshot: itemOf({ labels: ['stage:merge'], pull: pullOf({ checks }) }),
      queue: undefined,
      markers: [],
      rows: [],
      failedLogs: new Map(),
      diff: undefined,
    });
    const text = files.find((item) => item.name === 'pr-checks.json')?.text ?? '{}';
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toMatchObject({
      checks: [
        { name: 'lint', runId: 123 },
        { name: 'review/verdict', runId: null },
      ],
    });
  });
});
