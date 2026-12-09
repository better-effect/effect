import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { messageOf, valueOf } from './support/api-map-results.ts';
import type { PackageCheckFailure } from './support/package-check-module.ts';

const DOOR_PATH = path.resolve(import.meta.dirname, '../airlocks/package-check-io.ts');
const LOCKED_MODE = 0o000;
const OPEN_MODE = 0o700;
const ROOT_USER_ID = 0;

interface PackageCheckDoor {
  readonly listDirectory: (
    folder: string,
  ) => Promise<Result<readonly string[], PackageCheckFailure>>;
  readonly hasDirectoryEntry: (file: string) => Promise<Result<boolean, PackageCheckFailure>>;
  readonly readJson: (file: string) => Promise<Result<unknown, PackageCheckFailure>>;
}

function isPackageCheckDoor(value: unknown): value is PackageCheckDoor {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'listDirectory') === 'function' &&
    typeof Reflect.get(value, 'hasDirectoryEntry') === 'function' &&
    typeof Reflect.get(value, 'readJson') === 'function'
  );
}

async function loadDoor(): Promise<PackageCheckDoor> {
  const loaded: unknown = await import(pathToFileURL(DOOR_PATH).href);
  return isPackageCheckDoor(loaded)
    ? loaded
    : unreachable(`${DOOR_PATH} does not export listDirectory, hasDirectoryEntry and readJson`);
}

function failureOf<A>(result: Result<A, PackageCheckFailure>): PackageCheckFailure {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

async function expectFailureCode(
  listing: ReturnType<PackageCheckDoor['listDirectory']>,
  code: string,
): Promise<void> {
  expect(failureOf(await listing).code).toBe(code);
}

const tempRoots: string[] = [];

const tempRoot = (): string => tempRoots.at(-1) ?? unreachable('there is no temp root');

function fileIn(root: string, name: string, text: string): string {
  const file = path.join(root, name);
  writeFileSync(file, text);
  return file;
}

function selfLink(root: string): string {
  const link = path.join(root, 'loop');
  symlinkSync(link, link);
  return link;
}

beforeEach(() => {
  tempRoots.push(mkdtempSync(path.join(tmpdir(), 'package-check-io-')));
});

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('the package-check door', () => {
  it('[PIO-03] a file and a dangling link are directory entries (valid)', async () => {
    const { hasDirectoryEntry } = await loadDoor();
    const file = fileIn(tempRoot(), 'file', '');
    const dangling = path.join(tempRoot(), 'dangling');
    symlinkSync(path.join(tempRoot(), 'nowhere'), dangling);
    expect(valueOf(await hasDirectoryEntry(file))).toBe(true);
    expect(valueOf(await hasDirectoryEntry(dangling))).toBe(true);
  });

  it('[PIO-04] a missing path and a path below a file are not directory entries (invalid)', async () => {
    const { hasDirectoryEntry } = await loadDoor();
    const file = fileIn(tempRoot(), 'file', '');
    expect(valueOf(await hasDirectoryEntry(path.join(tempRoot(), 'nowhere')))).toBe(false);
    expect(valueOf(await hasDirectoryEntry(path.join(file, 'package.json')))).toBe(false);
  });

  it('[PIO-05] a look through a link loop is a failure (exceptional)', async () => {
    const { hasDirectoryEntry } = await loadDoor();
    const looped = path.join(selfLink(tempRoot()), 'package.json');
    expect(messageOf(await hasDirectoryEntry(looped))).toContain('ELOOP');
  });

  it('[PIO-06] a JSON file is read and parsed (valid)', async () => {
    const { readJson } = await loadDoor();
    const file = fileIn(tempRoot(), 'package.json', '{ "name": "demo", "private": true }');
    expect(valueOf(await readJson(file))).toStrictEqual({ name: 'demo', private: true });
  });

  it('[PIO-07] broken JSON and a folder are failures (exceptional)', async () => {
    const { readJson } = await loadDoor();
    const half = fileIn(tempRoot(), 'package.json', '{ "name": ');
    expect(messageOf(await readJson(half))).toContain('JSON');
    expect(messageOf(await readJson(tempRoot()))).toContain('EISDIR');
  });

  it('[PIO-08] a folder gives its names and an absent folder gives none (valid)', async () => {
    const { listDirectory } = await loadDoor();
    const file = fileIn(tempRoot(), 'b', '');
    mkdirSync(path.join(tempRoot(), 'a'));
    expect(valueOf(await listDirectory(tempRoot())).toSorted()).toStrictEqual(['a', 'b']);
    expect(valueOf(await listDirectory(path.join(tempRoot(), 'nowhere')))).toStrictEqual([]);
    expect(valueOf(await listDirectory(path.join(file, 'under')))).toStrictEqual([]);
  });

  it('[PIO-09] listing a file is a named failure with its error code (exceptional)', async () => {
    const { listDirectory } = await loadDoor();
    const failure = failureOf(await listDirectory(fileIn(tempRoot(), 'file', '')));
    expect([failure.name, failure.code]).toStrictEqual(['PackageCheckError', 'ENOTDIR']);
  });

  it('[PIO-10] listing a link loop is a failure with its error code (exceptional)', async () => {
    const { listDirectory } = await loadDoor();
    expect(failureOf(await listDirectory(selfLink(tempRoot()))).code).toBe('ELOOP');
  });

  it.skipIf(process.getuid?.() === ROOT_USER_ID)(
    '[PIO-11] listing below a folder without search permission is a failure (exceptional)',
    async () => {
      const { listDirectory } = await loadDoor();
      const locked = path.join(tempRoot(), 'locked');
      mkdirSync(path.join(locked, 'packages'), { recursive: true });
      chmodSync(locked, LOCKED_MODE);
      try {
        await expectFailureCode(listDirectory(path.join(locked, 'packages')), 'EACCES');
      } finally {
        chmodSync(locked, OPEN_MODE);
      }
    },
  );
});
