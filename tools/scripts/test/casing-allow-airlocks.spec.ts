import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { CASING_ALLOW_FILE } from '../lint-api-casing-allow.ts';
import type { CasingException } from '../lint-api-casing-allow.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';

const READER_PATH = path.resolve(import.meta.dirname, '../lint-api-casing-allow.ts');
const DOOR_PATH = path.resolve(import.meta.dirname, '../airlocks/casing-allow-io.ts');
const TODAY_PATH = path.resolve(import.meta.dirname, '../airlocks/today-utc.ts');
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

interface DoorModule {
  readonly readJsonFile: (file: string) => Result<unknown, FailureView>;
}

interface FileCheckModule {
  readonly hasFile: (file: string) => boolean;
}

interface TodayModule {
  readonly todayUtc: () => string;
}

const VALID_DAYS: readonly string[] = [
  '2028-02-29',
  '2000-02-29',
  '0000-02-29',
  '2030-02-28',
  '2030-12-31',
  '0000-01-01',
];

const INVALID_DAYS: readonly string[] = [
  '2030-02-29',
  '2100-02-29',
  '2030-04-31',
  '2030-00-10',
  '2030-13-01',
  '2030-01-32',
  '31/12/2026',
  '2030-2-5',
  '2030-12-31 ',
];

function hasFunction(value: unknown, name: string): boolean {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, name) === 'function'
  );
}

function isReaderModule(value: unknown): value is ReaderModule {
  return hasFunction(value, 'readExceptions');
}

function isDoorModule(value: unknown): value is DoorModule {
  return hasFunction(value, 'readJsonFile');
}

function isFileCheckModule(value: unknown): value is FileCheckModule {
  return hasFunction(value, 'hasFile');
}

function isTodayModule(value: unknown): value is TodayModule {
  return hasFunction(value, 'todayUtc');
}

async function loadReader(): Promise<ReaderModule> {
  const loaded: unknown = await import(pathToFileURL(READER_PATH).href);
  return isReaderModule(loaded)
    ? loaded
    : unreachable(`${READER_PATH} does not export readExceptions`);
}

async function loadDoor(): Promise<DoorModule> {
  const loaded: unknown = await import(pathToFileURL(DOOR_PATH).href);
  return isDoorModule(loaded) ? loaded : unreachable(`${DOOR_PATH} does not export readJsonFile`);
}

async function loadFileCheck(): Promise<FileCheckModule> {
  const loaded: unknown = await import(pathToFileURL(DOOR_PATH).href);
  return isFileCheckModule(loaded) ? loaded : unreachable(`${DOOR_PATH} does not export hasFile`);
}

async function loadToday(): Promise<TodayModule> {
  const loaded: unknown = await import(pathToFileURL(TODAY_PATH).href);
  return isTodayModule(loaded) ? loaded : unreachable(`${TODAY_PATH} does not export todayUtc`);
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
    rs.useRealTimers();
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

  it('[CAI-05] readJsonFile returns the parsed value of a valid file (valid)', async () => {
    const { readJsonFile } = await loadDoor();
    const file = path.join(freshRoot(), 'list.json');
    writeFileSync(file, '[{"file":"a"}]');
    expect(valueOf(readJsonFile(file))).toEqual([{ file: 'a' }]);
  });

  it('[CAI-06] readJsonFile fails for a half object and for a folder (exceptional)', async () => {
    const { readJsonFile } = await loadDoor();
    const root = freshRoot();
    const broken = path.join(root, 'broken.json');
    writeFileSync(broken, '{"file":');
    for (const target of [broken, root]) {
      const result = readJsonFile(target);
      expect(result.kind).toBe('failure');
      expect(nameOf(result)).toBe(ERROR_NAME);
      expect(messageOf(result)).toContain(UNREADABLE_TEXT);
    }
  });

  it('[CAI-07] [regression] calendar days are read without a Date round trip (valid, invalid, exceptional)', async () => {
    const { readExceptions } = await loadReader();
    for (const expires of VALID_DAYS) {
      const listed = [{ ...entry('packages/demo/src/index.ts', 'AiFailure'), expires }];
      const result = readExceptions(rootWithList(JSON.stringify(listed)));
      expect([expires, result.kind]).toStrictEqual([expires, 'ok']);
      expect(valueOf(result)).toEqual(listed);
    }
    for (const expires of INVALID_DAYS) {
      const listed = [{ ...entry('packages/demo/src/index.ts', 'AiFailure'), expires }];
      const result = readExceptions(rootWithList(JSON.stringify(listed)));
      expect([expires, result.kind]).toStrictEqual([expires, 'failure']);
      expect(nameOf(result)).toBe(ERROR_NAME);
      expect(messageOf(result)).toBe(
        `${CASING_ALLOW_FILE}: entry 0 has expires "${expires}", which is no calendar day as YYYY-MM-DD`,
      );
    }
  });

  it('[CAI-08] todayUtc returns the current UTC day (valid, exceptional)', async () => {
    const { todayUtc } = await loadToday();
    rs.useFakeTimers();
    rs.setSystemTime(new Date('2030-05-05T12:00:00Z'));
    expect(todayUtc()).toBe('2030-05-05');
    rs.setSystemTime(new Date('2030-05-05T23:59:59Z'));
    expect(todayUtc()).toBe('2030-05-05');
  });

  it('[CAI-09] hasFile is true for a file and false for a missing path (valid, exceptional)', async () => {
    const { hasFile } = await loadFileCheck();
    const root = freshRoot();
    const file = path.join(root, 'list.json');
    writeFileSync(file, '[]');
    expect(hasFile(file)).toBe(true);
    expect(hasFile(path.join(root, 'absent.json'))).toBe(false);
  });
});
