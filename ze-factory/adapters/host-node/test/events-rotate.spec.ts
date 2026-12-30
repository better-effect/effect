import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { directorFiles } from '../src/director-files.ts';
import { eventsFileOf } from '../src/home-tidy.ts';

const MB = 1_048_576;
const DAYS = 90;
const RUNS_PER_DAY = 30;
const RUN_LINES = 100;
const GH_LINES_PER_DAY = 576;
const PROOF_MS = 600_000;

let folder = '';
let home = '';

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'ader-'));
  home = path.join(folder, 'home');
});
afterEach(() => {
  chmodSync(folder, 0o700);
  rmSync(folder, { recursive: true, force: true });
});

function filesOf(rotateBytes: number, keep?: number): ReturnType<typeof directorFiles> {
  return directorFiles({
    home,
    commonDir: path.join(folder, 'common'),
    scratchFolder: 'scratch',
    pid: 1,
    isAlive: () => true,
    rotateBytes,
    ...(keep === undefined ? {} : { keep }),
  });
}

function eventFiles(): readonly string[] {
  return readdirSync(home)
    .filter((name) => /^events(?:\.\d+)?\.jsonl$/u.test(name))
    .toSorted();
}

async function append(files: ReturnType<typeof directorFiles>, line: string): Promise<void> {
  await run(files.appendEvent(line));
}

describe('event log rotation while running: unit tests generated from this BDD description: Given a runner that appends event lines to events.jsonl in its home, When the file would pass the rotate size, Then the file moves to events.1.jsonl and the older files move one step up, the chain keeps the given number of files and drops the oldest (ADER-01, ADER-02), a file under the size is not rotated (ADER-03), a rename that fails does not stop the append (ADER-04), and 90 days of runs never leave more than keep plus one files and no file over the size by more than one line (ADER-05)', () => {
  it('[ADER-01] a line that would pass the size rotates the file first and starts a new one (valid)', async () => {
    const files = filesOf(30);
    await append(files, 'a'.repeat(19));
    await append(files, 'b'.repeat(9));
    await append(files, 'c'.repeat(9));
    expect(readFileSync(path.join(home, 'events.1.jsonl'), 'utf8')).toBe(
      `${'a'.repeat(19)}\n${'b'.repeat(9)}\n`,
    );
    expect(readFileSync(path.join(home, 'events.jsonl'), 'utf8')).toBe(`${'c'.repeat(9)}\n`);
  });

  it('[ADER-02] the chain keeps the given number of rotated files and drops the oldest (valid)', async () => {
    const files = filesOf(10, 3);
    for (const mark of ['1', '2', '3', '4', '5', '6']) await append(files, mark.repeat(9));
    expect(eventFiles()).toStrictEqual([
      'events.1.jsonl',
      'events.2.jsonl',
      'events.3.jsonl',
      'events.jsonl',
    ]);
    expect(readFileSync(path.join(home, 'events.3.jsonl'), 'utf8')).toBe(`${'3'.repeat(9)}\n`);
    expect(readFileSync(path.join(home, 'events.1.jsonl'), 'utf8')).toBe(`${'5'.repeat(9)}\n`);
    expect(readFileSync(path.join(home, 'events.jsonl'), 'utf8')).toBe(`${'6'.repeat(9)}\n`);
  });

  it('[ADER-03] a file under the size is not rotated, and an existing file counts from its real size (invalid)', async () => {
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, 'events.jsonl'), 'x'.repeat(95));
    const files = filesOf(100);
    await append(files, 'y'.repeat(3));
    expect(eventFiles()).toStrictEqual(['events.jsonl']);
    await append(files, 'z'.repeat(5));
    expect(eventFiles()).toStrictEqual(['events.1.jsonl', 'events.jsonl']);
    expect(statSync(path.join(home, 'events.1.jsonl')).size).toBe(99);
  });

  it('[ADER-04] a rename that fails does not stop the append (exceptional)', async () => {
    const files = filesOf(10);
    await append(files, 'a'.repeat(9));
    chmodSync(home, 0o500);
    await append(files, 'b'.repeat(9));
    chmodSync(home, 0o700);
    expect(eventFiles()).toStrictEqual(['events.jsonl']);
    expect(readFileSync(path.join(home, 'events.jsonl'), 'utf8')).toBe(
      `${'a'.repeat(9)}\n${'b'.repeat(9)}\n`,
    );
  });

  it(
    '[ADER-05] 90 days of runs and gh-calls lines leave at most keep plus one files and no file over the size by more than one line (valid)',
    async () => {
      const keep = 5;
      const rotateBytes = 5 * MB;
      const lineMax = 300;
      const files = filesOf(rotateBytes, keep);
      const runLine = 'r'.repeat(lineMax - 1);
      const ghLine = 'g'.repeat(119);
      let most = 0;
      let biggest = 0;
      for (let day = 0; day < DAYS; day += 1) {
        for (let line = 0; line < RUNS_PER_DAY * RUN_LINES; line += 1) await append(files, runLine);
        for (let line = 0; line < GH_LINES_PER_DAY; line += 1) await append(files, ghLine);
        const names = eventFiles();
        most = Math.max(most, names.length);
        for (const name of names) biggest = Math.max(biggest, statSync(path.join(home, name)).size);
      }
      expect(most).toBeLessThanOrEqual(keep + 1);
      expect(biggest).toBeLessThanOrEqual(rotateBytes + lineMax);
      expect(eventsFileOf(0)).toBe('events.jsonl');
      expect(eventsFileOf(2)).toBe('events.2.jsonl');
    },
    PROOF_MS,
  );
});
