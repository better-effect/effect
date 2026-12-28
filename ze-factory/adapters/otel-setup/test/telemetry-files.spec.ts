import {
  existsSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import { SetupError } from '@better-effect/zf-harness-contract/otel';
import { afterEach, describe, expect, it } from '@rstest/core';
import { FOLDER_SYSTEM, rotatedAt, telemetryFilesOf } from '../src/telemetry-files.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
const folders: string[] = [];

function nameAt(kind: string, days: number, reason = 'size'): string {
  const stamp = new Date(NOW - days * DAY).toISOString().replaceAll(':', '-').replace('Z', '');
  return `${kind}-${stamp}-${reason}.jsonl`;
}

function folderOf(files: Readonly<Record<string, number>>): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'telemetry-files-spec.'));
  folders.push(folder);
  for (const [name, days] of Object.entries(files)) {
    const file = path.join(folder, name);
    writeFileSync(file, 'x'.repeat(10));
    const at = new Date(NOW - days * DAY);
    utimesSync(file, at, at);
  }
  return folder;
}

const look = (folder: string, removeAfterDays = 0, system = FOLDER_SYSTEM) =>
  telemetryFilesOf({ folder, now: NOW, removeAfterDays }, system);

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('old telemetry files: unit tests generated from this BDD description: Given the telemetry folder of a machine, When the daily check looks at it, Then rotated files older than seven days are counted and named, and one is removed only when the config gives a limit and the file is older than it', () => {
  it('[OTF-01] the old rotated files are counted and named, oldest first, and with the limit 0 none is removed (valid)', () => {
    const old = [nameAt('traces', 13), nameAt('logs', 8, 'time')];
    const young = [nameAt('metrics', 6), nameAt('director-traces', 1)];
    const folder = folderOf({
      [old[1] ?? '']: 8,
      [old[0] ?? '']: 13,
      [young[0] ?? '']: 6,
      [young[1] ?? '']: 1,
    });
    expect(look(folder)).toStrictEqual({
      folder,
      files: 2,
      bytes: 20,
      oldest: '2026-12-14',
      names: old,
      removed: 0,
      unremoved: 0,
      unread: 0,
    });
    expect([...old, ...young].every((name) => existsSync(path.join(folder, name)))).toBe(true);
    const days = Array.from({ length: 11 }, (_, index) => 30 - index);
    const many = days.map((each) => nameAt('traces', each));
    const full = folderOf(Object.fromEntries(days.map((each) => [nameAt('traces', each), each])));
    expect(look(full)).toMatchObject({ files: 11, bytes: 110, names: many.slice(0, 10) });
  });

  it('[OTF-02] with a limit only the files older than it go, at the limit a file stays, and a limit under seven days removes none (valid, invalid)', () => {
    const [far, at, near] = [nameAt('traces', 11), nameAt('traces', 10), nameAt('traces', 8)];
    const folder = folderOf({ [far]: 11, [at]: 10, [near]: 8 });
    expect(look(folder, 6)).toMatchObject({ files: 3, removed: 0 });
    expect(look(folder, 10)).toMatchObject({ files: 3, removed: 1, unremoved: 0 });
    expect([far, at, near].map((name) => existsSync(path.join(folder, name)))).toStrictEqual([
      false,
      true,
      true,
    ]);
  });

  it('[OTF-03] a live file, another name, a link and a folder are never counted and never removed (near miss)', () => {
    const names = [
      'traces.jsonl',
      'collector.log',
      'config.yaml',
      'prior.json',
      'traces-2026-12-01.jsonl',
      `x${nameAt('traces', 20)}`,
      `${nameAt('traces', 20)}.bak`,
      nameAt('other', 20),
    ];
    const folder = folderOf(Object.fromEntries(names.map((name) => [name, 20])));
    const link = path.join(folder, nameAt('logs', 21));
    const inner = path.join(folder, nameAt('metrics', 22));
    const before = new Date(NOW - 23 * DAY);
    symlinkSync(path.join(folder, 'config.yaml'), link);
    lutimesSync(link, before, before);
    mkdirSync(inner);
    utimesSync(inner, before, before);
    expect(look(folder, 7)).toBeUndefined();
    expect(names.every((name) => existsSync(path.join(folder, name)))).toBe(true);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(existsSync(inner)).toBe(true);
    expect(rotatedAt('traces-2026-13-40T99-00-00.000-size.jsonl')).toBeUndefined();
  });

  it('[OTF-04] an old name with a new change time, and an old change time with a new name, are not old (near miss)', () => {
    const folder = folderOf({ [nameAt('traces', 20)]: 1, [nameAt('logs', 1)]: 20 });
    expect(look(folder, 7)).toBeUndefined();
  });

  it('[OTF-05] no folder, a relative folder and a link in its place give nothing, and a folder that cannot be read gives the problem (invalid, exceptional)', () => {
    const old = nameAt('traces', 20);
    const folder = folderOf({ [old]: 20 });
    const link = path.join(folderOf({}), 'otel');
    symlinkSync(folder, link);
    expect(look(path.join(folder, 'gone'), 7)).toBeUndefined();
    expect(look(path.relative(process.cwd(), folder), 7)).toBeUndefined();
    expect(look(link, 7)).toBeUndefined();
    const long = path.join(folder, 'a'.repeat(300));
    const tooLong = look(long, 7);
    expect(tooLong).toHaveProperty('folder', long);
    expect(tooLong).toHaveProperty('problem', expect.stringContaining('ENAMETOOLONG'));
    expect(existsSync(path.join(folder, old))).toBe(true);
    const refused = {
      ...FOLDER_SYSTEM,
      names: () => err(new SetupError({ message: 'no', code: 1 })),
    };
    expect(look(folder, 7, refused)).toStrictEqual({ folder, problem: 'no' });
    const blind = { ...FOLDER_SYSTEM, look: () => err(new SetupError({ message: 'no', code: 1 })) };
    expect(look(folder, 7, blind)).toStrictEqual({
      folder,
      problem: '1 telemetry files could not be read',
    });
  });

  it('[OTF-06] a file that changes before its removal stays, and a remove that fails is counted and stops nothing (exceptional)', () => {
    const [first, second] = [nameAt('traces', 21), nameAt('traces', 20)];
    const folder = folderOf({ [first]: 21, [second]: 20 });
    let looks = 0;
    const changing = {
      ...FOLDER_SYSTEM,
      look: (at: string, name: string) => {
        looks += 1;
        const found = FOLDER_SYSTEM.look(at, name);
        return looks > 2 && name === first && found.kind === 'ok' && found.value !== undefined
          ? ok({ ...found.value, changedAt: NOW })
          : found;
      },
    };
    expect(look(folder, 7, changing)).toMatchObject({ files: 2, removed: 1, unremoved: 0 });
    expect(existsSync(path.join(folder, first))).toBe(true);
    const half = {
      ...FOLDER_SYSTEM,
      look: (at: string, name: string) =>
        name === first
          ? err(new SetupError({ message: 'no', code: 1 }))
          : FOLDER_SYSTEM.look(at, name),
    };
    const third = folderOf({ [first]: 21, [second]: 20 });
    expect(look(third, 7, half)).toMatchObject({ files: 1, removed: 1, unread: 1 });
    expect(existsSync(path.join(third, first))).toBe(true);
    const failing = {
      ...FOLDER_SYSTEM,
      remove: () => err(new SetupError({ message: 'no', code: 1 })),
    };
    expect(look(folder, 7, failing)).toMatchObject({ files: 1, removed: 0, unremoved: 1 });
    const pair = folderOf({ [first]: 21, [second]: 20 });
    const picky = {
      ...FOLDER_SYSTEM,
      remove: (at: string, name: string) =>
        name === first
          ? err(new SetupError({ message: 'no', code: 1 }))
          : FOLDER_SYSTEM.remove(at, name),
    };
    expect(look(pair, 7, picky)).toMatchObject({ files: 2, removed: 1, unremoved: 1 });
    expect([first, second].map((name) => existsSync(path.join(pair, name)))).toStrictEqual([
      true,
      false,
    ]);
    const lone = folderOf({ [first]: 21 });
    let seen = 0;
    const lost = {
      ...FOLDER_SYSTEM,
      look: (at: string, name: string) => {
        seen += 1;
        return seen > 1
          ? err(new SetupError({ message: 'no', code: 1 }))
          : FOLDER_SYSTEM.look(at, name);
      },
    };
    expect(look(lone, 7, lost)).toMatchObject({ files: 1, removed: 0 });
    expect(existsSync(path.join(lone, first))).toBe(true);
  });
});
