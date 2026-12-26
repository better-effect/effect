import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { isMissing } from '../src/airlocks/app-key.ts';
import { keyOfFile, keyOfText, keyPathOf } from '../src/app-key.ts';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { KeyObject } from 'node:crypto';
import type { TrackerError } from '@better-effect/zf-model';
import { pairOf } from './app-rig.ts';

const PAIR = pairOf();
const lab = { home: '', repository: '' };

beforeEach(() => {
  lab.home = mkdtempSync(path.join(tmpdir(), 'ad-app-key-'));
  lab.repository = path.join(lab.home, 'work');
  mkdirSync(lab.repository);
});

afterEach(() => {
  rmSync(lab.home, { recursive: true, force: true });
});

function written(name: string, mode: number, text = PAIR.pem): string {
  const file = path.join(lab.home, name);
  writeFileSync(file, text);
  chmodSync(file, mode);
  return file;
}

async function read(file: string): Promise<string> {
  return whyOf(keyOfFile({ file, home: lab.home, repositories: [lab.repository] }));
}

async function whyOf(work: Op<KeyObject, TrackerError>): Promise<string> {
  const found = await run(work);
  if (found.kind === 'ok') return 'key';
  return found.kind === 'failure' ? found.error.message : found.kind;
}

describe('the private key of the App: unit tests generated from this BDD description: Given a key file or a key text, When the runner reads it, Then only an RSA key is taken, and a file that others can read, that is inside the repository, also through a link, or that is missing is refused with a text that holds no path and no key, a path from the home folder also gives a path of Windows, and only a file that is not there counts as missing', () => {
  it('[GHAK-01] a private file outside the repository is read, by its full path and from the home folder (valid)', async () => {
    expect(await read(written('key.pem', 0o600))).toBe('key');
    expect(await read('~/key.pem')).toBe('key');
    expect(await read(written('locked.pem', 0o400))).toBe('key');
  });

  it('[GHAK-02] a file that the group or others can open is refused with the fix (invalid)', async () => {
    for (const mode of [0o640, 0o604, 0o644, 0o620]) {
      const why = await read(written('key.pem', mode));
      expect(why).toContain('chmod 600');
      expect(why).not.toContain(lab.home);
    }
  });

  it('[GHAK-03] a file inside the repository is refused, also when a link points in or out (invalid)', async () => {
    written('work/key.pem', 0o600);
    expect(await read('~/work/key.pem')).toContain('inside the repository');
    symlinkSync(path.join(lab.repository, 'key.pem'), path.join(lab.home, 'link.pem'));
    expect(await read('~/link.pem')).toContain('inside the repository');
    symlinkSync(written('out.pem', 0o600), path.join(lab.repository, 'out.pem'));
    expect(await read('~/work/out.pem')).toContain('inside the repository');
  });

  it('[GHAK-04] a missing file, a folder, a text that is no key and a key of another kind are refused (exceptional)', async () => {
    expect(await read('~/none.pem')).toContain('does not exist');
    const folder = path.join(lab.home, 'folder');
    mkdirSync(folder, { mode: 0o700 });
    expect(await read(folder)).toContain('no file');
    expect(await read(written('bad.pem', 0o600, 'not a key'))).toContain('no PEM key');
    const { privateKey } = generateKeyPairSync('ed25519');
    const text = String(privateKey.export({ type: 'pkcs8', format: 'pem' }));
    expect(await whyOf(keyOfText(text))).toContain('no RSA key');
  });

  it('[GHAK-05] a key text of one line with written line ends is read (valid)', async () => {
    expect(await whyOf(keyOfText(PAIR.pem.replaceAll('\n', String.raw`\n`)))).toBe('key');
  });

  it('[GHAK-06] a path from the home folder resolves on Windows and on other systems, and a full path stays (valid)', () => {
    const file = '~/.config/runner/app.pem';
    const windows = { file, home: String.raw`C:\Users\octo` };
    expect(keyPathOf(windows, path.win32)).toBe(String.raw`C:\Users\octo\.config\runner\app.pem`);
    expect(keyPathOf({ file, home: '/home/octo' }, path.posix)).toBe(
      '/home/octo/.config/runner/app.pem',
    );
    expect(keyPathOf({ file: '/keys/app.pem', home: '/home/octo' }, path.posix)).toBe(
      '/keys/app.pem',
    );
  });

  it('[GHAK-07] a file or a folder that is not there is missing, and a closed file, a folder, a broken link and a path that cannot be read are not (valid, invalid, exceptional)', () => {
    expect(isMissing(path.join(lab.home, 'none.pem'))).toStrictEqual(ok(true));
    expect(isMissing(path.join(lab.home, 'none', 'app.pem'))).toStrictEqual(ok(true));
    expect(isMissing(written('closed.pem', 0o000))).toStrictEqual(ok(false));
    expect(isMissing(lab.repository)).toStrictEqual(ok(false));
    symlinkSync(path.join(lab.home, 'gone.pem'), path.join(lab.home, 'broken.pem'));
    expect(isMissing(path.join(lab.home, 'broken.pem'))).toStrictEqual(ok(false));
    expect(isMissing(`${lab.home}/\0`).kind).toBe('failure');
  });
});
