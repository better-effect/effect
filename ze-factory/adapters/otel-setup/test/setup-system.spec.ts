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
import { SetupError } from '@better-effect/zf-harness-contract/otel';
import type { SyncResult } from '@better-effect/kernel';
import { FOLDER_SYSTEM } from '../src/airlocks/telemetry-files.ts';
import {
  folderState,
  linkLook,
  makePrivateFolder,
  pointLink,
} from '../src/airlocks/profile-folder.ts';
import {
  copyFile,
  effectiveUser,
  executableState,
  fileState,
  makeFolder,
  readTail,
  replaceText,
  rotateLog,
  sha256Of,
  spawnCommand,
  tempFolder,
  SETUP_SYSTEM,
} from '../src/airlocks/setup-system.ts';
import { ranOf } from '../src/setup-probes.ts';
import type { LoginLink } from '../src/login-link.ts';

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

function checkSetupFailure(answer: SyncResult<unknown, SetupError>, reason: string): void {
  expect(answer.kind).toBe('failure');
  if (answer.kind !== 'failure') return;
  expect(answer.error).toBeInstanceOf(SetupError);
  expect(answer.error.code).toBe(1);
  expect(answer.error.message).toBe(reason);
}

function noEntry(operation: string, file: string): string {
  return `ENOENT: no such file or directory, ${operation} '${file}'`;
}

function invalidPath(pathname: string, name = 'path'): string {
  return `The argument '${name}' must be a string, Uint8Array, or URL without null bytes. Received '${pathname.replace('\0', '\\x00')}'`;
}

describe('setup system failures', () => {
  it('[OSF-01] the system border does not export a generic attempt function', async () => {
    const system = await import('../src/airlocks/setup-system.ts');
    expect(Object.hasOwn(system, 'attempt')).toBe(false);
  });

  it('[OSF-02] [regression] missing probes stay empty while reads, hashes, resolves and copies report their exact failure', () => {
    const base = home();
    const missing = path.join(base, 'missing.txt');
    const canonicalMissing = path.join(realpathSync(base), 'missing.txt');
    expect(fileState(missing)).toStrictEqual({ kind: 'ok', value: 'missing' });
    checkSetupFailure(executableState(missing), noEntry('access', missing));
    checkSetupFailure(SETUP_SYSTEM.readText(missing), noEntry('open', missing));
    checkSetupFailure(SETUP_SYSTEM.realPath(missing), noEntry('lstat', canonicalMissing));
    checkSetupFailure(sha256Of(missing), noEntry('open', missing));
    expect(readTail(missing, 11)).toStrictEqual({ kind: 'ok', value: undefined });
    expect(SETUP_SYSTEM.removePath(missing)).toStrictEqual({ kind: 'ok', value: undefined });
    const copied = path.join(base, 'nested', 'copy.txt');
    checkSetupFailure(
      copyFile(missing, copied),
      `ENOENT: no such file or directory, copyfile '${missing}' -> '${copied}'`,
    );
    expect(existsSync(path.dirname(copied))).toBe(true);
    expect(existsSync(copied)).toBe(false);
  });

  it('[OSF-03] [regression] invalid path probes and mutations return failures with the same stat diagnostic', () => {
    const invalid = `${home()}\0bad`;
    const stat = fileState(invalid);
    expect(stat.kind).toBe('failure');
    if (stat.kind !== 'failure') return;
    checkSetupFailure(stat, invalidPath(invalid));
    const tail = readTail(invalid, 11);
    checkSetupFailure(tail, stat.error.message);
    checkSetupFailure(rotateLog(invalid, 0), invalidPath(invalid));
    checkSetupFailure(SETUP_SYSTEM.removePath(invalid), invalidPath(invalid));
    const temp = tempFolder('\0bad');
    checkSetupFailure(temp, invalidPath(path.join(tmpdir(), '\0bad'), 'prefix'));
    checkSetupFailure(SETUP_SYSTEM.writeText(invalid, 'x'), invalidPath(invalid));
  });

  it('[OSF-04] [regression] replacing a path that is a nonempty directory fails and leaves its contents intact', () => {
    const base = home();
    const folder = path.join(base, 'target');
    expect(makeFolder(folder)).toStrictEqual({ kind: 'ok', value: undefined });
    const kept = path.join(folder, 'kept.txt');
    writeFileSync(kept, 'keep this');
    const conflictingFile = path.join(base, 'existing-file');
    writeFileSync(conflictingFile, 'keep this too');
    checkSetupFailure(
      makeFolder(conflictingFile),
      `EEXIST: file already exists, mkdir '${conflictingFile}'`,
    );
    const answer = replaceText(folder, 'replacement');
    const temporary = `${folder}.tmp-otel`;
    const reason = `EISDIR: illegal operation on a directory, rename '${temporary}' -> '${folder}'`;
    checkSetupFailure(answer, reason);
    expect(readFileSync(kept, 'utf8')).toBe('keep this');
  });

  it('[OSF-05] [regression] invalid spawn arguments fail while a missing executable returns an ok spawn result', () => {
    const invalid = spawnCommand('node', ['\0bad']);
    checkSetupFailure(
      invalid,
      "The argument 'args[0]' must be a string without null bytes. Received '\\x00bad'",
    );
    const missing = spawnCommand(path.join(home(), 'no-command'), []);
    expect(missing.kind).toBe('ok');
    if (missing.kind === 'ok') {
      expect(missing.value.status).toBeNull();
      expect(missing.value.error).toBeInstanceOf(Error);
      expect(missing.value.error).toMatchObject({ code: 'ENOENT' });
    }
  });

  it('[OSF-06] [regression] thrown and returned process errors both map to status 127 with distinct stderr', () => {
    const thrown = spawnCommand('node', ['\0bad']);
    const missing = spawnCommand(path.join(home(), 'no-command'), []);
    expect(thrown.kind).toBe('failure');
    expect(missing.kind).toBe('ok');
    if (thrown.kind === 'failure' && missing.kind === 'ok') {
      expect(ranOf(thrown)).toStrictEqual({
        status: 127,
        stdout: '',
        stderr: thrown.error.message,
      });
      expect(ranOf(missing)).toStrictEqual({ status: 127, stdout: '', stderr: '' });
    }
  });

  it('[OSF-07] [regression] a failing UID probe is called once and its failure is retained', () => {
    const original = process.getuid;
    const missing = path.join(home(), 'uid-missing');
    let calls = 0;
    try {
      process.getuid = () => {
        calls += 1;
        statSync(missing);
        return 42;
      };
      const answer = effectiveUser();
      checkSetupFailure(answer, noEntry('stat', missing));
      expect(calls).toBe(1);
    } finally {
      if (original === undefined) Reflect.deleteProperty(process, 'getuid');
      else process.getuid = original;
    }
  });

  it('[OSF-08] [regression] profile probes distinguish missing folders, invalid folders, failed creation and dangling login links', () => {
    const base = home();
    const missing = path.join(base, 'missing');
    expect(folderState(missing)).toStrictEqual({ kind: 'ok', value: 'missing' });
    const file = path.join(base, 'file');
    writeFileSync(file, 'x');
    expect(folderState(file)).toStrictEqual({ kind: 'ok', value: 'no-folder' });
    checkSetupFailure(makePrivateFolder(file), `EEXIST: file already exists, mkdir '${file}'`);
    const invalid = path.join(base, '\0bad');
    checkSetupFailure(folderState(invalid), invalidPath(invalid));
    checkSetupFailure(makePrivateFolder(invalid), invalidPath(invalid));
    const login: LoginLink = {
      link: path.join(base, 'link'),
      goal: path.join(base, 'login'),
      record: path.join(base, '.agent-director', 'login-link'),
    };
    symlinkSync(path.join(base, 'absent'), login.link);
    expect(linkLook(login)).toStrictEqual({ kind: 'ok', value: 'foreign' });
    checkSetupFailure(linkLook({ ...login, link: invalid }), invalidPath(invalid));
  });

  it('[OSF-09] [regression] failed record removal preserves the login and leaves the link absent', () => {
    const base = home();
    const login = path.join(base, 'login.json');
    const link = path.join(base, 'auth.json');
    const record = path.join(base, 'records', '\0record');
    writeFileSync(login, 'person');
    const answer = pointLink({ link, goal: login, record });
    checkSetupFailure(answer, invalidPath(record));
    expect(existsSync(path.dirname(record))).toBe(false);
    expect(readFileSync(login, 'utf8')).toBe('person');
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();

    const staleLink = path.join(base, 'stale-auth.json');
    const staleRecord = path.join(base, 'stale-record');
    const invalidRecord = path.join(base, '\0stale-record');
    const oldTarget = path.join(base, 'old-login.json');
    writeFileSync(oldTarget, 'old');
    writeFileSync(login, 'person');
    writeFileSync(staleRecord, oldTarget);
    symlinkSync(oldTarget, staleLink);
    let recordReads = 0;
    const stale = pointLink({
      link: staleLink,
      goal: login,
      get record() {
        recordReads += 1;
        return recordReads === 1 ? staleRecord : invalidRecord;
      },
    });
    checkSetupFailure(stale, invalidPath(invalidRecord));
    expect(lstatSync(staleLink, { throwIfNoEntry: false })).toBeUndefined();
    expect(readFileSync(login, 'utf8')).toBe('person');
  });

  it('[OSF-10] [regression] telemetry entries can be absent, while invalid names and failed removals keep exact failures', () => {
    const base = home();
    expect(FOLDER_SYSTEM.names(path.join(base, 'missing'))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const invalidFolder = path.join(base, '\0bad');
    checkSetupFailure(FOLDER_SYSTEM.names(invalidFolder), invalidPath(invalidFolder));
    expect(FOLDER_SYSTEM.look(base, 'missing.jsonl')).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const invalid = path.join(base, '\0bad');
    checkSetupFailure(FOLDER_SYSTEM.look(base, '\0bad'), invalidPath(invalid));
    const file = path.join(base, 'entry.jsonl');
    writeFileSync(file, 'keep');
    const remove = FOLDER_SYSTEM.remove(base, 'entry.jsonl');
    expect(remove).toStrictEqual({ kind: 'ok', value: undefined });
    expect(existsSync(file)).toBe(false);
    const absent = path.join(base, 'absent.jsonl');
    checkSetupFailure(FOLDER_SYSTEM.remove(base, 'absent.jsonl'), noEntry('unlink', absent));
  });
});
