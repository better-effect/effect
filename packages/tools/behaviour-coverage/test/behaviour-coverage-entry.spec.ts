import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const ENTRY = 'packages/tools/behaviour-coverage/src/main.ts';
const PROCESS_TIMEOUT_MS = 60_000;

describe('behaviour-coverage package', () => {
  it('[BCP-04] [regression] the entry refuses an unknown argument with exit 2', () => {
    const ran = spawnSync(execPath, [ENTRY, '--bogus'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: PROCESS_TIMEOUT_MS,
    });
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain("BehaviourCoverageUsageError: Unknown option '--bogus'");
  });
});
