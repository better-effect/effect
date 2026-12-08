import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const LISTED_FILE = path.join(ROOT, 'tools/scripts/changed-lint-listed.json');
const BASELINE: readonly string[] = Object.freeze([
  'packages/cache/src/index.ts',
  'packages/cache/src/memo.ts',
  'packages/cli/src/bench-command.ts',
  'packages/cli/src/bench/bundle.ts',
  'packages/cli/src/bench/driver.ts',
  'packages/cli/src/bench/entry.ts',
  'packages/cli/src/bench/fakes-http.ts',
  'packages/cli/src/bench/runtime.ts',
  'packages/cli/src/bench/stats.ts',
  'packages/cli/src/bench/tests-assertions.ts',
  'packages/cli/src/bench/tests-read.ts',
  'packages/cli/src/bench/tests.ts',
  'packages/cli/src/bench/typecheck.ts',
  'packages/cli/src/bench/types.ts',
  'packages/cli/src/check.ts',
  'packages/cli/src/check/airlocks.ts',
  'packages/cli/src/check/configs.ts',
  'packages/cli/src/check/dep-names.ts',
  'packages/cli/src/check/fix-messages.ts',
  'packages/cli/src/check/fix.ts',
  'packages/cli/src/check/jscpd.ts',
  'packages/cli/src/check/lint.ts',
  'packages/cli/src/check/lockfile.ts',
  'packages/cli/src/check/package-json.ts',
  'packages/cli/src/dist-scan.ts',
  'packages/core/src/all.ts',
  'packages/core/src/idempotent.ts',
  'packages/core/src/provide.ts',
  'packages/core/src/race-any.ts',
  'packages/core/src/recover.ts',
  'packages/core/src/resource.ts',
  'packages/core/src/shield.ts',
  'packages/core/src/timeout.ts',
  'packages/core/src/transform.ts',
  'packages/schedule/src/index.ts',
  'packages/schedule/src/retry.ts',
  'packages/schema/src/decode.ts',
  'packages/schema/src/encode.ts',
  'packages/schema/src/index.ts',
  'packages/schema/src/internal.ts',
  'packages/schema/src/types.ts',
  'packages/test/src/airlocks/expect.ts',
  'packages/test/src/expect.ts',
  'packages/wire/src/index.ts',
  'packages/wire/src/wire.ts',
]);
const BASELINE_SIZE = 45;

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function listedPaths(): readonly string[] {
  const parsed: unknown = JSON.parse(readFileSync(LISTED_FILE, 'utf8'));
  expect(isStringList(parsed), 'the list is a JSON array of strings').toBe(true);
  return isStringList(parsed) ? parsed : [];
}

describe('[changed-lint-listed] the list of files the gate always lints', () => {
  it('[DFL-01] [regression] the baseline constant holds 45 unique sorted repository paths', () => {
    expect(BASELINE).toHaveLength(BASELINE_SIZE);
    expect(new Set(BASELINE).size).toBe(BASELINE_SIZE);
    expect(BASELINE).toStrictEqual(BASELINE.toSorted());
    expect(BASELINE.filter((file) => !existsSync(path.join(ROOT, file)))).toStrictEqual([]);
  });

  it('[DFL-01] the list file is a JSON array of strings', () => {
    expect(listedPaths().length).toBeGreaterThan(0);
  });

  it('[DFL-01] the list is sorted and holds no path twice', () => {
    const listed = listedPaths();

    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toStrictEqual(listed.toSorted());
  });

  it('[DFL-01] every path is relative to the repository root', () => {
    const outside = listedPaths().filter(
      (file) => path.isAbsolute(file) || file.startsWith('.') || file.includes('\\'),
    );

    expect(outside).toStrictEqual([]);
  });

  it('[DFL-01] the list keeps every baseline path', () => {
    const listed = new Set(listedPaths());

    expect(BASELINE.filter((file) => !listed.has(file))).toStrictEqual([]);
  });

  it('[DFL-01] every listed path exists in the repository', () => {
    expect(listedPaths().filter((file) => !existsSync(path.join(ROOT, file)))).toStrictEqual([]);
  });
});
