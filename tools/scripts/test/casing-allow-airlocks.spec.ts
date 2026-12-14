import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { CASING_ALLOW_FILE } from '@better-effect/tools-lint-api';
import type { CasingException } from '@better-effect/tools-lint-api';
import { messageOf, valueOf } from './support/api-map-results.ts';

const READER_PATH = path.resolve(
  import.meta.dirname,
  '../../../packages/tools/lint-api/src/lint-api-casing-allow.ts',
);
const ERROR_NAME = 'CasingAllowError';
const UNREADABLE_TEXT = 'cannot be read as JSON';
const NO_FAILURE_NAME = 'no failure';

interface FailureView {
  readonly name: string;
  readonly message: string;
}

interface ReaderModule {
  readonly readExceptions: (root: string) => Result<readonly CasingException[], FailureView>;
}

function hasFunction(value: unknown, name: string): boolean {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, name) === 'function'
  );
}

function isReaderModule(value: unknown): value is ReaderModule {
  return hasFunction(value, 'readExceptions');
}

async function loadReader(): Promise<ReaderModule> {
  const loaded: unknown = await import(pathToFileURL(READER_PATH).href);
  return isReaderModule(loaded)
    ? loaded
    : unreachable(`${READER_PATH} does not export readExceptions`);
}

function nameOf<A>(result: Result<A, FailureView>): string {
  return result.kind === 'failure' ? result.error.name : NO_FAILURE_NAME;
}

const roots: string[] = [];

function freshRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'casing-allow-'));
  roots.push(root);
  return root;
}

function rootWithList(text: string): string {
  const root = freshRoot();
  const file = path.join(root, CASING_ALLOW_FILE);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return root;
}

const entry = (file: string, name: string): CasingException => ({
  file,
  name,
  reason: 'fixture reason',
  expires: '9999-12-31',
});

describe('casing allow list airlocks', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('[CAI-01] a root with a valid list returns ok with the entries (valid)', async () => {
    const { readExceptions } = await loadReader();
    const entries = [
      entry('packages/demo/src/index.ts', 'AiFailure'),
      entry('packages/demo/src/a.ts', 'Other'),
    ];
    const result = readExceptions(rootWithList(JSON.stringify(entries)));
    expect(result.kind).toBe('ok');
    expect(valueOf(result)).toEqual(entries);
  });

  it('[CAI-02] a root with no list file returns ok with no entries (valid)', async () => {
    const { readExceptions } = await loadReader();
    const result = readExceptions(freshRoot());
    expect(result.kind).toBe('ok');
    expect(valueOf(result)).toEqual([]);
  });

  it('[CAI-03] a list that is not an array returns a failure with the same message (invalid)', async () => {
    const { readExceptions } = await loadReader();
    const result = readExceptions(rootWithList('{"file":"a"}'));
    expect(result.kind).toBe('failure');
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toBe(`${CASING_ALLOW_FILE} holds no array`);
  });

  it('[CAI-04] a list with a repeated file and name pair returns a failure naming the entry (invalid)', async () => {
    const { readExceptions } = await loadReader();
    const repeated = entry('packages/demo/src/index.ts', 'AiFailure');
    const result = readExceptions(rootWithList(JSON.stringify([repeated, repeated])));
    expect(result.kind).toBe('failure');
    expect(nameOf(result)).toBe(ERROR_NAME);
    expect(messageOf(result)).toBe(
      `${CASING_ALLOW_FILE}: entry 1 repeats AiFailure of packages/demo/src/index.ts`,
    );
  });

  it('[CAI-05] a list that is valid JSON of one entry is read through the script io door (valid)', async () => {
    const { readExceptions } = await loadReader();
    const entries = [entry('packages/demo/src/a.ts', 'Other')];
    expect(valueOf(readExceptions(rootWithList(JSON.stringify(entries))))).toEqual(entries);
  });

  it('[CAI-06] a list that is a half object or a folder fails with the unreadable message (exceptional)', async () => {
    const { readExceptions } = await loadReader();
    const folderRoot = freshRoot();
    mkdirSync(path.join(folderRoot, CASING_ALLOW_FILE), { recursive: true });
    for (const root of [rootWithList('{"file":'), folderRoot]) {
      const result = readExceptions(root);
      expect(result.kind).toBe('failure');
      expect(nameOf(result)).toBe(ERROR_NAME);
      expect(messageOf(result)).toBe(`${CASING_ALLOW_FILE} ${UNREADABLE_TEXT}`);
    }
  });
});
