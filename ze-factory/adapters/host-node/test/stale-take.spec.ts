import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { takeStale } from '../src/stale-take.ts';

const PID = 4242;

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('stale take: unit tests generated from this BDD description: Given a file that a taker judged stale, When the taker moves it aside by one rename, Then a file that still holds the stale text is removed and given to the taker, a live file that was moved aside goes back by a hard link with the same inode, and a file that a third taker made in the meantime stays untouched', () => {
  let folder = '';
  let file = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-stale-'));
    file = path.join(folder, 'lock');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[ADF-16] a file that holds the text that was judged stale is removed, and the taker is free to claim, with no aside file left (valid)', async () => {
    writeFileSync(file, '999999');
    expect(valueOf(await runOp(takeStale(file, '999999', PID)))).toBe('free');
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it('[ADF-17] a live file that another runner made after the stale read goes back by a hard link with the same inode, and the taker holds it (exceptional)', async () => {
    writeFileSync(file, '1234');
    const before = statSync(file).ino;
    expect(valueOf(await runOp(takeStale(file, '999999', PID)))).toBe('held');
    expect(readFileSync(file, 'utf8')).toBe('1234');
    expect(statSync(file).ino).toBe(before);
    expect(readdirSync(folder)).toStrictEqual(['lock']);
  });

  it('[HLN-14] a file that is gone before the move gives held and creates nothing (invalid)', async () => {
    expect(valueOf(await runOp(takeStale(file, '999999', PID)))).toBe('held');
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it('[HLN-15] a third taker that made the file between the move and the put-back keeps its file, and the live text that was moved aside is dropped with no aside file left (exceptional)', async () => {
    writeFileSync(file, '1234');
    const result = await runOp(
      takeStale(file, '999999', PID, {
        afterMove: () => {
          writeFileSync(file, 'third');
        },
      }),
    );
    expect(valueOf(result)).toBe('held');
    expect(readFileSync(file, 'utf8')).toBe('third');
    expect(readdirSync(folder)).toStrictEqual(['lock']);
    expect(existsSync(file)).toBe(true);
  });
});
