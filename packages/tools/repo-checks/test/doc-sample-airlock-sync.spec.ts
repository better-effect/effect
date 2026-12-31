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

function linesMatching(text: string, pattern: RegExp): string[] {
  return text.split('\n').filter((line) => pattern.test(line));
}

describe('airlockSync core documentation and runnable sample', () => {
  it('[DAS-1721-1] airlockSync and SyncResult have summaries and matching links to each other and their declarations', () => {
    const airlockSyncPage = readRepoFile(AIRLOCK_SYNC_PAGE);
    const syncResultPage = readRepoFile(SYNC_RESULT_PAGE);
    const airlockPage = readRepoFile(AIRLOCK_PAGE);
    const source = readRepoFile(AIRLOCK_SYNC_SOURCE);

    expect(airlockSyncPage.startsWith('# airlockSync\n\n')).toBe(true);
    expect(syncResultPage.startsWith('# SyncResult\n\n')).toBe(true);
    expect(linesMatching(airlockSyncPage, /^No summary yet\.$/u)).toStrictEqual([]);
    expect(linesMatching(syncResultPage, /^No summary yet\.$/u)).toStrictEqual([]);
    expect(linesMatching(airlockSyncPage, /\]\(\.\/(?:airlock|sync-result)\.md\)/u)).toStrictEqual([
      '[airlock](./airlock.md)',
      '[SyncResult](./sync-result.md)',
    ]);
    expect(linesMatching(syncResultPage, /\]\(\.\/airlock-sync\.md\)/u)).toStrictEqual([
      '[airlockSync](./airlock-sync.md)',
    ]);
    expect(linesMatching(airlockPage, /\]\(\.\/airlock-sync\.md\)/u)).toStrictEqual([
      '[airlockSync](./airlock-sync.md)',
    ]);
    expect(linesMatching(source, /^ \* @see /u)).toStrictEqual([
      ' * @see https://better-effect.dev/api/core/SyncResult',
      ' * @see https://better-effect.dev/api/core/airlockSync',
    ]);
  });

  it('[DAS-1721-2] the airlockSync JSON example is a plain TypeScript module with mapping and all result assertions', () => {
    const page = readRepoFile(AIRLOCK_SYNC_PAGE);
    const examples = examplesOf(AIRLOCK_SYNC_PAGE);
    const sample = plainTsExample(AIRLOCK_SYNC_PAGE);

    expect(
      linesMatching(examples, /^The module lives at `src\/airlocks\/json\.ts`\.$/u),
    ).toStrictEqual(['The module lives at `src/airlocks/json.ts`.']);
    expect(linesMatching(examples, /^No examples yet\.$/u)).toStrictEqual([]);
    const requiredLines = [
      "import { airlockSync, NamedError, panic, type SyncResult } from '@better-effect/core';",
      "import { deepStrictEqual, strictEqual } from 'node:assert';",
      "class InvalidJSON extends NamedError('InvalidJSON') {}",
      'function parseJSON(text: string, reviver?: (key: string, value: unknown) => unknown): SyncResult<unknown, InvalidJSON> {',
      '  const result = airlockSync((): unknown => JSON.parse(text, reviver), (thrown) =>',
      '    thrown instanceof SyntaxError ? new InvalidJSON() : undefined,',
      "const invalid = parseJSON('{');",
      "const valid = parseJSON('{}');",
      "strictEqual(invalid.kind, 'failure');",
      'strictEqual(invalid.error instanceof InvalidJSON, true);',
      "strictEqual(invalid.error.name, 'InvalidJSON');",
      "deepStrictEqual(valid, { kind: 'ok', value: {} });",
      "const bug = new TypeError('unexpected reviver failure');",
      "const defect = parseJSON('{}', () => panic(bug));",
      "strictEqual(defect.kind, 'defect');",
      'strictEqual(defect.defect, bug);',
    ];
    expect(
      linesMatching(
        sample,
        /^(?:import |class InvalidJSON|function parseJSON|  const result = airlockSync|    thrown instanceof SyntaxError|const invalid =|const valid =|strictEqual\(|deepStrictEqual\(|const bug =|const defect =)/u,
      ),
    ).toStrictEqual(requiredLines);
  });
});
