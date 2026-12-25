import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { replaceText, rotateLog, SETUP_SYSTEM } from '../src/airlocks/setup-system.ts';

const homes: string[] = [];

function home(): string {
  const made = mkdtempSync(path.join(tmpdir(), 'setup-system-spec.'));
  homes.push(made);
  return made;
}

afterEach(() => {
  for (const made of homes.splice(0)) rmSync(made, { recursive: true, force: true });
});

describe('setup system log rotation: unit tests generated from this BDD description: Given the collector.log file of a base folder and a size cap, When rotateLog runs before the collector restarts, Then a file over the cap moves to the .1 file and the old .1 file is replaced (SPR-10), a file at or under the cap and a missing file stay as they are and answer false (SPR-11, SPR-12), and a folder in place of the file is not moved (SPR-13), and the real path of a symlinked file is the file itself, and a missing path gives a failure (SPR-14), and a write keeps the mode of the file it replaces, goes through a link to its target, takes a named mode and fails on a dangling link (SPR-15), and a replace puts a file in place of a link and leaves the target alone (SPR-16)', () => {
  it('[SPR-10] a file over the cap moves to the .1 file and replaces an older .1 file (valid)', () => {
    const file = path.join(home(), 'collector.log');
    writeFileSync(file, 'x'.repeat(20));
    writeFileSync(`${file}.1`, 'old');
    const rotated = rotateLog(file, 10);
    expect(rotated).toStrictEqual({ kind: 'ok', value: true });
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(`${file}.1`, 'utf8')).toBe('x'.repeat(20));
  });

  it('[SPR-11] a file exactly at the cap and a smaller file stay where they are (valid, exceptional)', () => {
    const file = path.join(home(), 'collector.log');
    writeFileSync(file, 'x'.repeat(10));
    expect(rotateLog(file, 10)).toStrictEqual({ kind: 'ok', value: false });
    expect(readFileSync(file, 'utf8')).toBe('x'.repeat(10));
    expect(existsSync(`${file}.1`)).toBe(false);
    expect(rotateLog(file, 11)).toStrictEqual({ kind: 'ok', value: false });
  });

  it('[SPR-12] a missing file answers false and creates nothing (invalid)', () => {
    const file = path.join(home(), 'collector.log');
    expect(rotateLog(file, 0)).toStrictEqual({ kind: 'ok', value: false });
    expect(existsSync(file)).toBe(false);
    expect(existsSync(`${file}.1`)).toBe(false);
  });

  it('[SPR-13] a folder with the name of the file is not moved, and an empty file under a cap of zero is not moved (exceptional)', () => {
    const base = home();
    writeFileSync(path.join(base, 'other.log'), '');
    expect(rotateLog(path.join(base, 'other.log'), 0)).toStrictEqual({ kind: 'ok', value: false });
    expect(rotateLog(base, 0)).toStrictEqual({ kind: 'ok', value: false });
    expect(existsSync(`${base}.1`)).toBe(false);
  });

  it('[SPR-14] a symlink resolves to its file, and a missing path and a dangling link fail (valid, invalid, exceptional)', () => {
    const base = home();
    const file = path.join(base, 'config.toml');
    writeFileSync(file, '');
    symlinkSync(file, path.join(base, 'link.toml'));
    symlinkSync(path.join(base, 'gone'), path.join(base, 'dangling'));
    expect(SETUP_SYSTEM.realPath(path.join(base, 'link.toml'))).toStrictEqual({
      kind: 'ok',
      value: realpathSync(file),
    });
    expect(SETUP_SYSTEM.realPath(path.join(base, 'absent')).kind).toBe('failure');
    expect(SETUP_SYSTEM.realPath(path.join(base, 'dangling')).kind).toBe('failure');
  });

  it('[SPR-15] a write keeps the mode and the link, takes a named mode and fails on a dangling link (valid, invalid, exceptional)', () => {
    const base = home();
    const file = path.join(base, 'config.toml');
    const link = path.join(base, 'link.toml');
    writeFileSync(file, 'old');
    chmodSync(file, 0o600);
    symlinkSync(file, link);
    for (const target of [file, link]) {
      expect(SETUP_SYSTEM.writeText(target, target).kind).toBe('ok');
      expect(readFileSync(file, 'utf8')).toBe(target);
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    SETUP_SYSTEM.writeText(file, 'open', 0o640);
    expect(statSync(file).mode & 0o777).toBe(0o640);
    const dangling = path.join(base, 'dangling');
    symlinkSync(path.join(base, 'gone'), dangling);
    expect(SETUP_SYSTEM.writeText(dangling, 'x').kind).toBe('failure');
    expect(lstatSync(dangling).isSymbolicLink()).toBe(true);
  });

  it('[SPR-16] a replace puts a file in place of a link and leaves the target alone (valid, exceptional)', () => {
    const base = home();
    const file = path.join(base, 'config.toml');
    const link = path.join(base, 'link.toml');
    writeFileSync(file, 'old');
    symlinkSync(file, link);
    expect(replaceText(link, 'new').kind).toBe('ok');
    expect(lstatSync(link).isFile()).toBe(true);
    expect([readFileSync(link, 'utf8'), readFileSync(file, 'utf8')]).toStrictEqual(['new', 'old']);
  });
});
