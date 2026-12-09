import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  pathExists,
  readJsonFile,
  removeFile,
  resolveRealPath,
  runJscpd,
  withTempDirectory,
  writeTextFile,
} from '../../../packages/tools/clean-room/src/airlocks/clean-room-io.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';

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
  it('[CRI-01] readJsonFile gives the parsed value of a JSON file (valid)', async () => {
    const file = path.join(root, 'data.json');
    writeFileSync(file, '{"minTokens":50,"list":[1,2]}');
    expect(valueOf(await readJsonFile(file))).toStrictEqual({ minTokens: 50, list: [1, 2] });
  });

  it('[CRI-02] readJsonFile of a missing file is a CleanRoomError that holds ENOENT (invalid)', async () => {
    const result = await readJsonFile(path.join(root, MISSING_NAME));
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('ENOENT');
  });

  it('[CRI-03] readJsonFile of a half object is a CleanRoomError that names JSON (invalid)', async () => {
    const file = path.join(root, 'half.json');
    writeFileSync(file, '{"a":');
    const result = await readJsonFile(file);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('JSON');
  });

  it('[CRI-04] readJsonFile of a folder is a CleanRoomError that holds EISDIR (exceptional)', async () => {
    const result = await readJsonFile(root);
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('EISDIR');
  });

  it('[CRI-05] pathExists is true for a file and a folder and false for a missing path (valid)', async () => {
    const file = path.join(root, 'a.txt');
    writeFileSync(file, 'x');
    expect(await pathExists(file)).toBe(true);
    expect(await pathExists(root)).toBe(true);
    expect(await pathExists(path.join(root, MISSING_NAME))).toBe(false);
  });

  it('[CRI-06] resolveRealPath follows a symlink and fails for a missing path (valid)', async () => {
    const target = path.join(root, 'target.txt');
    const link = path.join(root, 'link.txt');
    writeFileSync(target, 'x');
    symlinkSync(target, link);
    expect(valueOf(await resolveRealPath(link))).toBe(target);
    const missing = await resolveRealPath(path.join(root, MISSING_NAME));
    expect(nameOf(missing)).toBe(ERROR_NAME);
    expect(messageOf(missing)).toContain('ENOENT');
  });

  it('[CRI-07] writeTextFile writes the text and fails with ENOENT in a missing folder (invalid)', async () => {
    const file = path.join(root, 'out.json');
    valueOf(await writeTextFile(file, '{"x":1}'));
    expect(readFileSync(file, 'utf8')).toBe('{"x":1}');
    const failed = await writeTextFile(path.join(root, MISSING_NAME, 'out.json'), 'x');
    expect(nameOf(failed)).toBe(ERROR_NAME);
    expect(messageOf(failed)).toContain('ENOENT');
  });

  it('[CRI-08] removeFile removes a file and a second call is still ok (exceptional)', async () => {
    const file = path.join(root, 'gone.txt');
    writeFileSync(file, 'x');
    valueOf(await removeFile(file));
    expect(existsSync(file)).toBe(false);
    expect((await removeFile(file)).kind).toBe('ok');
  });

  it('[CRI-09] withTempDirectory gives a folder that exists inside the callback and is gone after it (valid)', async () => {
    const seen: string[] = [];
    const result = await withTempDirectory(TEMP_PREFIX, async (directory) => {
      seen.push(directory);
      writeFileSync(path.join(directory, 'inside.txt'), 'x');
      const inside = await Promise.resolve(existsSync(directory));
      return inside ? 'inside' : 'missing';
    });
    expect(valueOf(result)).toBe('inside');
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
    const run = valueOf(await runJscpd(['--version'], root));
    expect(run.status).toBe(0);
    expect(typeof run.stderr).toBe('string');
  });

  it('[CRI-12] runJscpd in a folder that does not exist is a CleanRoomError and never rejects (exceptional)', async () => {
    const result = await runJscpd(['--version'], path.join(root, MISSING_NAME));
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toContain('ENOENT');
  });
});
