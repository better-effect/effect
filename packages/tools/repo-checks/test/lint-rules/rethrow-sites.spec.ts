import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const UNREACHABLE_ON_KIND = /unreachable\(\s*\w+\.kind\s*\)/u;
const CAUSE_CALL = /\bcauseOf\(/u;
const RETHROWING_SOURCES: readonly string[] = [
  'tools/scripts/api-report.ts',
  'tools/scripts/export-drift-report.ts',
  'packages/tools/lint-rules/src/module-state-report.ts',
  'packages/tools/new-package/src/new-package.ts',
  'tools/scripts/pack-offline.ts',
  'packages/tools/queue-verdict/src/queue-verdict.ts',
  'tools/scripts/render-export-migration.ts',
  'tools/scripts/render-migration-guide.ts',
  'tools/scripts/size-check.ts',
  'packages/tools/hooks/src/staged-checks.ts',
  'packages/tools/behaviour-coverage/src/behaviour-coverage.ts',
];
const DEAD_BRANCH_SOURCES: readonly string[] = [
  'tools/scripts/api-changeset.ts',
  'packages/tools/check-boundaries/src/check-boundaries.ts',
  'packages/tools/global-changes/src/check-built-globals.ts',
  'tools/scripts/check-test-ids.ts',
  'tools/scripts/llms.ts',
];
const LOCAL_COPIES: readonly (readonly [string, RegExp])[] = [
  ['tools/scripts/api-parameter-names.ts', /function describe\(/u],
  ['tools/scripts/export-drift-report.ts', /function causeOf\(/u],
  ['packages/tools/hooks/src/staged-checks.ts', /function reasonOf\(/u],
  ['packages/tools/release-version/src/errors.ts', /function thrownOf\(/u],
];

function sourceOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

describe('[rethrow-sites] a defect or an abort is rethrown with its own value', () => {
  it('[ACL-37] [regression] no source rethrows a non-failure result with unreachable of its kind', () => {
    const offenders = RETHROWING_SOURCES.filter((file) => UNREACHABLE_ON_KIND.test(sourceOf(file)));
    expect(offenders).toEqual([]);
  });

  it('[ACL-41] every one of those sources gives the value behind a defect or an abort with causeOf', () => {
    const missing = RETHROWING_SOURCES.filter((file) => !CAUSE_CALL.test(sourceOf(file)));
    expect(missing).toEqual([]);
  });

  it('[ACL-39] [regression] no source reads a settleSync result through a dead defect branch', () => {
    const offenders = DEAD_BRANCH_SOURCES.filter((file) =>
      sourceOf(file).includes("kind === 'defect' ?"),
    );
    expect(offenders).toEqual([]);
  });

  it('[ACL-40] [regression] the private describe, cause and thrown copies are gone', () => {
    const left = LOCAL_COPIES.filter(([file, copy]) => copy.test(sourceOf(file))).map(
      ([file]) => file,
    );
    expect(left).toEqual([]);
  });
});
