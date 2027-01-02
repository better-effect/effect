import { describe, expect, it } from '@rstest/core';
import { readRepoFile } from './support/ci-workflow-test-support.ts';

const AIRLOCK_SYNC_PAGE = 'packages/core/docs/airlock-sync.md';
const SYNC_RESULT_PAGE = 'packages/core/docs/sync-result.md';
const AIRLOCK_PAGE = 'packages/core/docs/airlock.md';
const AIRLOCK_SYNC_SOURCE = 'packages/kernel/src/airlock-sync.ts';
const EXAMPLES_HEADING = '\n## Examples\n';
const PLAIN_TS_FENCE = /^```ts\n([\s\S]*?)^```$/mu;

function examplesOf(page: string): string {
  return readRepoFile(page).split(EXAMPLES_HEADING)[1] ?? '';
}

function plainTsExample(page: string): string {
  const examples = examplesOf(page);
  const match = PLAIN_TS_FENCE.exec(examples);
  expect(match, page).not.toBeNull();
  return match?.[1] ?? '';
}

describe('airlockSync core documentation and runnable sample', () => {
  it('[DAS-1721-1] airlockSync and SyncResult have summaries and matching links to each other and their declarations', () => {
    const airlockSyncPage = readRepoFile(AIRLOCK_SYNC_PAGE);
    const syncResultPage = readRepoFile(SYNC_RESULT_PAGE);
    const airlockPage = readRepoFile(AIRLOCK_PAGE);
    const source = readRepoFile(AIRLOCK_SYNC_SOURCE);

    expect(airlockSyncPage.startsWith('# airlockSync\n\n')).toBe(true);
    expect(syncResultPage.startsWith('# SyncResult\n\n')).toBe(true);
    expect(airlockSyncPage).not.toContain('No summary yet.');
    expect(syncResultPage).not.toContain('No summary yet.');
    expect(syncResultPage).not.toContain('No examples yet.');
    expect(airlockSyncPage).toContain('](./airlock.md)');
    expect(airlockSyncPage).toContain('](./sync-result.md)');
    expect(syncResultPage).toContain('](./airlock-sync.md)');
    expect(airlockPage).toContain('](./airlock-sync.md)');
    expect(source).toContain('https://better-effect.dev/api/core/SyncResult');
    expect(source).toContain('https://better-effect.dev/api/core/airlockSync');
  });

  it('[DAS-1721-2] the airlockSync JSON example is a plain TypeScript module with mapping and all result assertions', () => {
    const examples = examplesOf(AIRLOCK_SYNC_PAGE);
    const sample = plainTsExample(AIRLOCK_SYNC_PAGE);

    expect(examples).toContain('src/airlocks/json.ts');
    expect(examples).not.toContain('No examples yet.');
    const requiredContents = [
      "from '@better-effect/core'",
      "from 'node:assert'",
      "class InvalidJSON extends NamedError('InvalidJSON')",
      'function parseJSON(',
      'airlockSync(',
      'JSON.parse(',
      'instanceof SyntaxError',
      "parseJSON('{')",
      "parseJSON('{}')",
      'instanceof InvalidJSON',
      "'failure'",
      "'ok'",
      "'defect'",
      'new TypeError(',
      'panic(bug)',
    ];
    for (const content of requiredContents) {
      expect(sample).toContain(content);
    }
  });
});
