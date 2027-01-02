import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  runJscpd,
  withTempDirectory,
} from '../../../packages/tools/clean-room/src/airlocks/clean-room-io.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

const ERROR_NAME = 'CleanRoomError';
const TEMP_PREFIX = 'clean-room-door-';
const MISSING_NAME = 'missing';

let root = '';

function nameOf(result: Result<unknown, { readonly name: string }>): string {
  return result.kind === 'failure' ? result.error.name : result.kind;
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'clean-room-airlocks-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('clean-room airlocks', () => {
  it('[CRI-09] withTempDirectory gives a folder that exists inside the callback and is gone after it (valid)', async () => {
    const seen: string[] = [];
    const result = await withTempDirectory(TEMP_PREFIX, async (directory) => {
      seen.push(directory);
      writeFileSync(path.join(directory, 'inside.txt'), 'x');
      const inside = await Promise.resolve(existsSync(directory));
      return inside ? 'inside' : 'missing';
    });
    expect(assertOk(result)).toBe('inside');
    expect(seen).toHaveLength(1);
    expect(path.basename(seen[0] ?? '').startsWith(TEMP_PREFIX)).toBe(true);
    expect(existsSync(seen[0] ?? '')).toBe(false);
  });

  it('[CRI-10] a rejecting callback gives a CleanRoomError and the folder is still gone (exceptional)', async () => {
    const seen: string[] = [];
    const result = await withTempDirectory(TEMP_PREFIX, async (directory) => {
      seen.push(directory);
      return await Promise.reject(new Error('callback broke'));
    });
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toBe('callback broke');
    expect(seen).toHaveLength(1);
    expect(existsSync(seen[0] ?? '')).toBe(false);
  });

  it('[CRI-11] runJscpd of --version is ok with status 0 (valid)', async () => {
    const run = assertOk(await runJscpd(['--version'], root));
    expect(run.status).toBe(0);
    expect(typeof run.stderr).toBe('string');
  });

  it('[CRI-12] runJscpd in a folder that does not exist is a CleanRoomError and never rejects (exceptional)', async () => {
    const result = await runJscpd(['--version'], path.join(root, MISSING_NAME));
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('ENOENT');
  });
});
