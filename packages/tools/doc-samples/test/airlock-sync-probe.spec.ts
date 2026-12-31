import { expect, it } from '@rstest/core';
import { runDocSamples } from '../src/doc-sample-run.ts';
import { SETTINGS, WORKSPACE } from './support/doc-sample-fixture.ts';

it('checks and runs the synchronous JSON example', () => {
  const report = runDocSamples({
    pageRoot: WORKSPACE,
    workspace: WORKSPACE,
    settings: { ...SETTINGS.run, pages: ['packages/core/docs/airlock-sync.md'] },
  });
  expect(report.problems).toStrictEqual([]);
  expect(report.pages).toBe(1);
  expect(report.samples).toBe(1);
}, 120_000);
