import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { noIoOutsideOpRule } from '../../../../lint/src/rules/no-io-outside-op.ts';
import { lintSources } from '../../../../lint/test/support/programs.ts';

const REPOSITORY = resolve(import.meta.dirname, '../../../../..');
const LISTED_FILE = 'tools/scripts/changed-lint-listed.json';

const FILES: readonly string[] = [
  'packages/cli/src/atomic-write.ts',
  'packages/cli/src/bench/bundle.ts',
  'packages/cli/src/bench/runtime.ts',
  'packages/cli/src/bench/tests-read.ts',
  'packages/cli/src/bench/tests.ts',
  'packages/cli/src/check.ts',
  'packages/cli/src/check/airlocks.ts',
  'packages/cli/src/check/fix-agent-loop.ts',
  'packages/cli/src/check/fix-agent-scope.ts',
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/check/jscpd.ts',
  'packages/cli/src/check/output.ts',
  'packages/cli/src/codemod-rules.ts',
  'packages/cli/src/codemod.ts',
  'packages/cli/src/dist-scan.ts',
  'packages/cli/src/harness.ts',
  'packages/cli/src/main.ts',
  'packages/cli/src/mapping-table.ts',
  'packages/cli/src/polish.ts',
  'packages/cli/src/polish/launchers.ts',
  'packages/cli/src/preflight.ts',
  'packages/cli/src/project.ts',
  'packages/cli/src/tidy.ts',
  'packages/cli/src/upgrade.ts',
  'packages/cli/src/upgrade/files.ts',
  'packages/cli/src/upgrade/pipeline.ts',
  'packages/cli/src/upgrade/portable.ts',
  'packages/cli/src/upgrade/report-stage.ts',
  'packages/cli/src/worktree.ts',
  'packages/tools/check-boundaries/src/check-boundaries.ts',
  'packages/tools/clean-room/src/clean-room.ts',
  'packages/tools/global-changes/src/check-built-globals.ts',
  'packages/tools/global-changes/src/global-changes.ts',
  'packages/tools/lint-parity/src/hosts.ts',
  'packages/tools/lint-parity/src/lint-parity.ts',
];

function listedPaths(): readonly string[] {
  const parsed: unknown = JSON.parse(readFileSync(join(REPOSITORY, LISTED_FILE), 'utf8'));
  return Array.isArray(parsed)
    ? parsed.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

describe('no-io-outside-op on the changed-lint listed files', () => {
  it('[IOO-08][regression] the 35 files exist and the changed-lint list holds each of them', () => {
    const listed = new Set(listedPaths());
    expect(FILES).toHaveLength(35);
    expect(new Set(FILES).size).toBe(FILES.length);
    for (const file of FILES) {
      expect(existsSync(join(REPOSITORY, file)), `${file} exists`).toBe(true);
      expect(listed.has(file), `${file} is in ${LISTED_FILE}`).toBe(true);
    }
  });

  for (const file of FILES) {
    it(`[IOO-08] the rule reports nothing in ${file}`, () => {
      const code = readFileSync(join(REPOSITORY, file), 'utf8');
      const [messages] = lintSources(
        noIoOutsideOpRule,
        REPOSITORY,
        [{ file, code }],
        [],
        () => undefined,
      );
      expect(
        messages?.map((message) => `${String(message.line)}: ${message.message}`),
      ).toStrictEqual([]);
    });
  }
});
