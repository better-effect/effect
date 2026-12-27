import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import {
  attemptLedger,
  directorFiles,
  appendTextFile,
  createWithText,
  listFolder,
  modifiedAtOf,
  newestChangeOf,
  readTextFile,
  renamePath,
  writeAtomicFile,
  LEDGER_FOLDER_MODE,
} from '@better-effect/zf-host-node';
import { StateError } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';

const PID = 4242;
const RUN_ID = 'octo/mbp/mbp-worker-1@20261218T100000Z';
const OLD_SECONDS = 1_000_000;
const NEW_SECONDS = 2_000_000;
const MS = 1000;

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

describe('run files, attempt ledger and files-io: unit tests generated from this BDD description: Given a scratch folder, When a run folder is used through the RunFiles view, the attempt ledger counts and the file airlocks read, append, rename, list and measure, Then each answer is exact, a missing file or folder is an empty answer, and a failure is a StateError that names the file', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-run-files-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const filesOf = () =>
    directorFiles({
      home: path.join(folder, 'home'),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid: PID,
      isAlive: () => true,
    });

  const ledgerOf = () => attemptLedger({ folder: path.join(folder, 'attempts'), pid: PID });

  it('[ADRF2-01] RunFiles writes, reads, appends, checks and removes a file by its full path', async () => {
    const files = runFilesOf(filesOf().runs);
    const dir = valueOf(await runOp(filesOf().runs.make(RUN_ID)));
    const file = path.join(dir, 'notes', 'a.md');
    valueOf(await runOp(files.writeText(file, 'one\n')));
    valueOf(await runOp(files.appendText(file, 'two\n')));
    expect(valueOf(await runOp(files.readText(file)))).toBe('one\ntwo\n');
    expect(valueOf(await runOp(files.exists(file)))).toBe(true);
    valueOf(await runOp(files.remove(file)));
    expect(valueOf(await runOp(files.exists(file)))).toBe(false);
    expect(valueOf(await runOp(files.readText(file)))).toBeUndefined();
  });

  it('[ADRF2-02] RunFiles renames inside one folder and lists the names', async () => {
    const files = runFilesOf(filesOf().runs);
    const dir = valueOf(await runOp(filesOf().runs.make(RUN_ID)));
    valueOf(await runOp(files.writeText(path.join(dir, 'a.md'), 'x')));
    valueOf(await runOp(files.rename(path.join(dir, 'a.md'), path.join(dir, 'b.md'))));
    expect(valueOf(await runOp(files.list(dir)))).toEqual(['b.md']);
    expect(existsSync(path.join(dir, 'a.md'))).toBe(false);
  });

  it('[ADRF2-03] RunFiles lists a missing folder as empty and reads a missing file as undefined', async () => {
    const files = runFilesOf(filesOf().runs);
    const missing = path.join(folder, 'nowhere');
    expect(valueOf(await runOp(files.list(missing)))).toEqual([]);
    expect(valueOf(await runOp(files.readText(path.join(missing, 'x.md'))))).toBeUndefined();
    expect(valueOf(await runOp(files.newestChange(missing)))).toBeUndefined();
  });

  it('[ADRF2-04] RunFiles renaming a missing file is a StateError that names the file', async () => {
    const files = runFilesOf(filesOf().runs);
    const failure = errorOf(
      await runOp(files.rename(path.join(folder, 'no.md'), path.join(folder, 'yes.md'))),
    );
    expect(failure).toBeInstanceOf(StateError);
    expect(failure.file).toBe(path.join(folder, 'no.md'));
  });

  it('[ADRF2-05] RunFiles removing a missing path is not a failure', async () => {
    const files = runFilesOf(filesOf().runs);
    expect((await runOp(files.remove(path.join(folder, 'gone')))).kind).toBe('ok');
  });

  it('[ADRF2-06] the first count is 1, each next count adds one and read gives the same number', async () => {
    const ledger = ledgerOf();
    expect(valueOf(await runOp(ledger.read(7, 'rerun')))).toBe(0);
    expect(valueOf(await runOp(ledger.count(7, 'rerun')))).toBe(1);
    expect(valueOf(await runOp(ledger.count(7, 'rerun')))).toBe(2);
    expect(valueOf(await runOp(ledger.read(7, 'rerun')))).toBe(2);
    expect(valueOf(await runOp(ledger.count(7, 'verdict')))).toBe(1);
    expect(valueOf(await runOp(ledger.count(8, 'rerun')))).toBe(1);
  });

  it('[ADRF2-07] the ledger folder is private and no temp file stays', async () => {
    const ledger = ledgerOf();
    valueOf(await runOp(ledger.count(7, 'rerun')));
    const attempts = path.join(folder, 'attempts');
    expect(statSync(attempts).mode % 0o1000).toBe(LEDGER_FOLDER_MODE);
    expect(valueOf(await runOp(listFolder(attempts)))).toEqual(['7.rerun']);
    expect(statSync(path.join(attempts, '7.rerun')).mode % 0o1000).toBe(0o600);
  });

  it('[ADRF2-08] clear resets one action and keeps the other actions of the item', async () => {
    const ledger = ledgerOf();
    valueOf(await runOp(ledger.count(7, 'rerun')));
    valueOf(await runOp(ledger.count(7, 'verdict')));
    valueOf(await runOp(ledger.clear(7, 'rerun')));
    expect(valueOf(await runOp(ledger.read(7, 'rerun')))).toBe(0);
    expect(valueOf(await runOp(ledger.read(7, 'verdict')))).toBe(1);
    valueOf(await runOp(ledger.clear(7, 'never-counted')));
  });

  it('[ADRF2-09] clearItem removes every action of one item and nothing of another whose number starts the same', async () => {
    const ledger = ledgerOf();
    valueOf(await runOp(ledger.count(7, 'rerun')));
    valueOf(await runOp(ledger.count(7, 'verdict')));
    valueOf(await runOp(ledger.count(70, 'rerun')));
    valueOf(await runOp(ledger.clearItem(7)));
    expect(valueOf(await runOp(ledger.read(7, 'rerun')))).toBe(0);
    expect(valueOf(await runOp(ledger.read(7, 'verdict')))).toBe(0);
    expect(valueOf(await runOp(ledger.read(70, 'rerun')))).toBe(1);
  });

  it('[ADRF2-10] clearItem with no ledger folder is not a failure', async () => {
    expect((await runOp(ledgerOf().clearItem(7))).kind).toBe('ok');
  });

  it.each([
    ['zero', '0\n'],
    ['negative', '-3\n'],
    ['text', 'many\n'],
    ['empty', ''],
  ])(
    '[ADRF2-11] a ledger file with %s content counts as 0 and the next count is 1',
    async (_name, text) => {
      const attempts = path.join(folder, 'attempts');
      mkdirSync(attempts, { recursive: true });
      writeFileSync(path.join(attempts, '7.rerun'), text);
      const ledger = ledgerOf();
      expect(valueOf(await runOp(ledger.read(7, 'rerun')))).toBe(0);
      expect(valueOf(await runOp(ledger.count(7, 'rerun')))).toBe(1);
    },
  );

  it('[ADRF2-12] a ledger whose folder is a file is a StateError', async () => {
    writeFileSync(path.join(folder, 'attempts'), 'not a folder');
    const failure = errorOf(await runOp(ledgerOf().count(7, 'rerun')));
    expect(failure).toBeInstanceOf(StateError);
  });

  it('[ADRF2-13] readTextFile reads a file, gives undefined for a missing file and fails on a folder', async () => {
    const file = path.join(folder, 'a.txt');
    writeFileSync(file, 'hello');
    expect(valueOf(await runOp(readTextFile(file)))).toBe('hello');
    expect(valueOf(await runOp(readTextFile(path.join(folder, 'b.txt'))))).toBeUndefined();
    const failure = errorOf(await runOp(readTextFile(folder)));
    expect(failure.file).toBe(folder);
  });

  it('[ADRF2-14] appendTextFile appends and fails when the folder is missing', async () => {
    const file = path.join(folder, 'log');
    valueOf(await runOp(appendTextFile(file, 'a')));
    valueOf(await runOp(appendTextFile(file, 'b')));
    expect(readFileSync(file, 'utf8')).toBe('ab');
    const failure = errorOf(await runOp(appendTextFile(path.join(folder, 'no', 'log'), 'x')));
    expect(failure).toBeInstanceOf(StateError);
  });

  it('[ADRF2-15] createWithText creates once, leaves the first text and no temp file', async () => {
    const file = path.join(folder, 'lock');
    expect(valueOf(await runOp(createWithText(file, 'first', PID)))).toBe(true);
    expect(valueOf(await runOp(createWithText(file, 'second', PID)))).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('first');
    expect(valueOf(await runOp(listFolder(folder)))).toEqual(['lock']);
    expect(statSync(file).mode % 0o1000).toBe(0o600);
  });

  it('[ADRF2-16] createWithText in a missing folder is a StateError', async () => {
    const failure = errorOf(await runOp(createWithText(path.join(folder, 'no', 'lock'), 'x', PID)));
    expect(failure).toBeInstanceOf(StateError);
  });

  it('[ADRF2-17] renamePath moves a file and fails on a missing source naming the source', async () => {
    const from = path.join(folder, 'a');
    writeFileSync(from, 'x');
    valueOf(await runOp(renamePath(from, path.join(folder, 'b'))));
    expect(existsSync(path.join(folder, 'b'))).toBe(true);
    const failure = errorOf(await runOp(renamePath(from, path.join(folder, 'c'))));
    expect(failure.file).toBe(from);
  });

  it('[ADRF2-18] listFolder lists names, gives [] for a missing folder and fails on a file', async () => {
    writeFileSync(path.join(folder, 'a'), '');
    expect(valueOf(await runOp(listFolder(folder)))).toEqual(['a']);
    expect(valueOf(await runOp(listFolder(path.join(folder, 'none'))))).toEqual([]);
    const failure = errorOf(await runOp(listFolder(path.join(folder, 'a'))));
    expect(failure).toBeInstanceOf(StateError);
  });

  it('[ADRF2-19] newestChangeOf gives the newest modification time of the files in nested folders', async () => {
    const inner = path.join(folder, 'a', 'b');
    mkdirSync(inner, { recursive: true });
    const old = path.join(folder, 'old.txt');
    const fresh = path.join(inner, 'fresh.txt');
    writeFileSync(old, '');
    writeFileSync(fresh, '');
    utimesSync(old, OLD_SECONDS, OLD_SECONDS);
    utimesSync(fresh, NEW_SECONDS, NEW_SECONDS);
    utimesSync(inner, OLD_SECONDS, OLD_SECONDS);
    utimesSync(path.join(folder, 'a'), OLD_SECONDS, OLD_SECONDS);
    expect(valueOf(await runOp(newestChangeOf(folder)))).toBe(NEW_SECONDS * MS);
  });

  it('[ADRF2-20] newestChangeOf of an empty folder is undefined and of a missing folder is undefined', async () => {
    const empty = path.join(folder, 'empty');
    mkdirSync(empty);
    expect(valueOf(await runOp(newestChangeOf(empty)))).toBeUndefined();
    expect(valueOf(await runOp(newestChangeOf(path.join(folder, 'none'))))).toBeUndefined();
  });

  it('[ADRF2-21] the run folder port appends lines in a folder it makes and renames inside it', async () => {
    const runs = filesOf().runs;
    const dir = valueOf(await runOp(runs.make(RUN_ID)));
    valueOf(await runOp(runs.append(dir, 'deep/log.md', 'a\n')));
    valueOf(await runOp(runs.append(dir, 'deep/log.md', 'b\n')));
    valueOf(await runOp(runs.rename(dir, 'deep/log.md', 'deep/old.md')));
    expect(readFileSync(path.join(dir, 'deep', 'old.md'), 'utf8')).toBe('a\nb\n');
    expect(valueOf(await runOp(runs.list(path.join(dir, 'deep'))))).toEqual(['old.md']);
    expect(valueOf(await runOp(runs.newestChange(dir)))).toBeGreaterThan(0);
  });
  it('[ADRF2-22] modifiedAtOf gives the modification time of a file, undefined for a missing file and a failure for a path under a file (valid, invalid, exceptional)', async () => {
    const file = path.join(folder, 'a.txt');
    writeFileSync(file, '');
    utimesSync(file, NEW_SECONDS, NEW_SECONDS);
    expect(valueOf(await runOp(modifiedAtOf(file)))).toBe(NEW_SECONDS * MS);
    expect(valueOf(await runOp(modifiedAtOf(path.join(folder, 'none.txt'))))).toBeUndefined();
    const failure = errorOf(await runOp(modifiedAtOf(path.join(file, 'under'))));
    expect(failure).toBeInstanceOf(StateError);
  });

  it('[ADRF2-23] the run folder port and the run files give the modification time of a file by folder and name or by path (valid)', async () => {
    const runs = filesOf().runs;
    const dir = valueOf(await runOp(runs.make(RUN_ID)));
    valueOf(await runOp(runs.write(dir, 'result-accepted.json', '{}')));
    const stamp = valueOf(await runOp(runs.modifiedAt(dir, 'result-accepted.json')));
    expect(stamp).toBeGreaterThan(0);
    expect(
      valueOf(await runOp(runFilesOf(runs).modifiedAt(path.join(dir, 'result-accepted.json')))),
    ).toBe(stamp);
    expect(valueOf(await runOp(runs.modifiedAt(dir, 'none.json')))).toBeUndefined();
  });

  it('[ADRF2-24] newestChangeOf leaves out the top-level names of the ignore list and still counts the same name in a nested folder (valid, invalid, exceptional)', async () => {
    mkdirSync(path.join(folder, 'inputs'));
    const own = path.join(folder, 'transcript.txt');
    const other = path.join(folder, 'result.json');
    const nested = path.join(folder, 'inputs', 'transcript.txt');
    for (const file of [own, other, nested]) writeFileSync(file, 'x');
    utimesSync(own, NEW_SECONDS, NEW_SECONDS);
    utimesSync(other, OLD_SECONDS, OLD_SECONDS);
    utimesSync(nested, OLD_SECONDS + 1, OLD_SECONDS + 1);
    utimesSync(path.join(folder, 'inputs'), OLD_SECONDS + 1, OLD_SECONDS + 1);
    expect(valueOf(await runOp(newestChangeOf(folder, ['transcript.txt'])))).toBe(
      (OLD_SECONDS + 1) * MS,
    );
    expect(valueOf(await runOp(newestChangeOf(folder, [])))).toBe(NEW_SECONDS * MS);
    expect(
      valueOf(await runOp(newestChangeOf(folder, ['transcript.txt', 'result.json', 'inputs']))),
    ).toBeUndefined();
    const runs = filesOf().runs;
    expect(valueOf(await runOp(runs.newestChange(folder, ['transcript.txt'])))).toBe(
      (OLD_SECONDS + 1) * MS,
    );
  });

  it('[ADRF2-25] writeAtomicFile does not follow a symlink that is planted at the old predictable temp name, writes the file with mode 0600 and leaves no temp file (valid, invalid)', async () => {
    const victim = path.join(folder, 'victim.txt');
    writeFileSync(victim, 'keep');
    const target = path.join(folder, 'env.sh');
    symlinkSync(victim, `${target}.tmp-${String(PID)}`);
    valueOf(await runOp(writeAtomicFile(target, 'new text', PID)));
    expect(readFileSync(target, 'utf8')).toBe('new text');
    expect(readFileSync(victim, 'utf8')).toBe('keep');
    expect(statSync(target).mode % 0o1000).toBe(0o600);
    expect(readdirSync(folder).filter((name) => name.includes('.tmp-'))).toStrictEqual([
      `env.sh.tmp-${String(PID)}`,
    ]);
  });

  it('[ADRF2-26] writeAtomicFile that meets a planted temp name takes the next name and leaves the planted file as it is (valid)', async () => {
    const victim = path.join(folder, 'victim.txt');
    writeFileSync(victim, 'keep');
    const target = path.join(folder, 'env.sh');
    symlinkSync(victim, `${target}.tmp-${String(PID)}-aa`);
    writeFileSync(`${target}.tmp-${String(PID)}-bb`, 'planted');
    const names = ['aa', 'bb', 'cc'];
    valueOf(await runOp(writeAtomicFile(target, 'fresh', PID, () => names.shift() ?? 'zz')));
    expect(readFileSync(target, 'utf8')).toBe('fresh');
    expect(readFileSync(victim, 'utf8')).toBe('keep');
    expect(readFileSync(`${target}.tmp-${String(PID)}-bb`, 'utf8')).toBe('planted');
  });

  it('[ADRF2-27] writeAtomicFile and createWithText with a temp name that is always taken fail with a StateError that names the file and write nothing (invalid, exceptional)', async () => {
    const victim = path.join(folder, 'victim.txt');
    writeFileSync(victim, 'keep');
    const target = path.join(folder, 'env.sh');
    symlinkSync(victim, `${target}.tmp-${String(PID)}-aa`);
    const failure = errorOf(await runOp(writeAtomicFile(target, 'x', PID, () => 'aa')));
    expect(failure).toBeInstanceOf(StateError);
    expect(failure.file).toBe(target);
    const lock = path.join(folder, 'lock');
    symlinkSync(victim, `${lock}.tmp-${String(PID)}-aa`);
    const refused = errorOf(await runOp(createWithText(lock, 'x', PID, () => 'aa')));
    expect(refused.file).toBe(lock);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(lock)).toBe(false);
    expect(readFileSync(victim, 'utf8')).toBe('keep');
  });

  it('[ADRF2-28] a pipe at the old predictable temp name does not block the write (exceptional)', async () => {
    const target = path.join(folder, 'env.sh');
    const made = spawnSync('mkfifo', [`${target}.tmp-${String(PID)}`]);
    expect(made.status).toBe(0);
    valueOf(await runOp(writeAtomicFile(target, 'through', PID)));
    expect(readFileSync(target, 'utf8')).toBe('through');
  });

  it('[ADRF2-29] the run folder port writes a file in a folder under the home that it makes with mode 0700 and the file with mode 0600 (valid)', async () => {
    const files = filesOf();
    const dir = path.join(folder, 'home', 'session-env');
    valueOf(await runOp(files.runs.write(dir, 'mbp-worker-1.sh', 'export A=1\n')));
    expect(statSync(dir).mode % 0o1000).toBe(0o700);
    expect(statSync(path.join(dir, 'mbp-worker-1.sh')).mode % 0o1000).toBe(0o600);
    valueOf(await runOp(files.runs.write(dir, 'mbp-worker-1.sh', 'export A=2\n')));
    expect(readFileSync(path.join(dir, 'mbp-worker-1.sh'), 'utf8')).toBe('export A=2\n');
  });

  it('[ADRF2-30] appendTextFile creates a file with mode 0600 and leaves the mode of a file that is already there (valid, exceptional)', async () => {
    const fresh = path.join(folder, 'transcript.txt');
    valueOf(await runOp(appendTextFile(fresh, 'a\n')));
    valueOf(await runOp(appendTextFile(fresh, 'b\n')));
    expect(readFileSync(fresh, 'utf8')).toBe('a\nb\n');
    expect(statSync(fresh).mode % 0o1000).toBe(0o600);
    const old = path.join(folder, 'old.txt');
    writeFileSync(old, 'x', { mode: 0o644 });
    chmodSync(old, 0o644);
    valueOf(await runOp(appendTextFile(old, 'y')));
    expect(statSync(old).mode % 0o1000).toBe(0o644);
  });
});
