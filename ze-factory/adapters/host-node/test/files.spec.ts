import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { directorFiles } from '../src/director-files.ts';
import { EVENTS_ROTATED_FILE } from '../src/home-tidy.ts';
import { StateError, HOME_FILES } from '@better-effect/zf-model';
import { sampleAnswer, sampleSlot, sampleState } from '@better-effect/zf-testkit';

const OWN_PID = 4242;
const OTHER_PID = 4343;
const DEAD_PID = 999_999;
const RUN_ID = 'octo/mbp/mbp-worker-1@20261218T100000Z';

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

describe('files: unit tests generated from this BDD description: Given a home folder, When the state, the answer, the lock, the stop file and a run folder are written and read, Then each write is atomic and each rule of §A8 holds', () => {
  let folder = '';
  let home = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-files-'));
    home = path.join(folder, 'home');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const filesOf = (
    pid = OWN_PID,
    alive: readonly number[] = [OWN_PID, OTHER_PID],
    rotateBytes?: number,
  ) =>
    directorFiles({
      home,
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid,
      isAlive: (candidate) => alive.includes(candidate),
      ...(rotateBytes === undefined ? {} : { rotateBytes }),
    });

  it('[ADF-01] a state written is read back equal and no temp file stays', async () => {
    const files = filesOf();
    const state = sampleState();
    expect(valueOf(await runOp(files.state.read()))).toBeUndefined();
    valueOf(await runOp(files.state.write(state)));
    expect(valueOf(await runOp(files.state.read()))).toStrictEqual(state);
    expect(existsSync(path.join(home, `${HOME_FILES.state}.tmp-${String(OWN_PID)}`))).toBe(false);
  });

  it('[ADF-02] the answer is read as raw text and is missing before the first write', async () => {
    const files = filesOf();
    expect(valueOf(await runOp(files.answers.read()))).toBeUndefined();
    const answer = sampleAnswer();
    valueOf(await runOp(files.answers.write(answer)));
    const text = valueOf(await runOp(files.answers.read()));
    expect(JSON.parse(text ?? 'null')).toStrictEqual(answer);
  });

  it('[ADF-03] an invalid state is a StateError that names the field', async () => {
    const files = filesOf();
    const bad = { ...sampleState(), slots: [{ ...sampleSlot(), slot: 'Bad' }] };
    valueOf(await runOp(files.state.write(sampleState())));
    writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify(bad));
    const failure = errorOf(await runOp(files.state.read()));
    expect(failure).toBeInstanceOf(StateError);
    expect(failure.problems.join(' ')).toContain('slot');
    writeFileSync(path.join(home, HOME_FILES.state), 'not json');
    const stateFile = path.join(home, HOME_FILES.state);
    expect(errorOf(await runOp(files.state.read())).problems).toStrictEqual([
      'not JSON',
      `remove ${stateFile} once no runner runs`,
    ]);
  });

  it('[ADF-18] a state file that is empty or has an unknown field names its fix as the last problem, and the message holds the file (invalid)', async () => {
    const files = filesOf();
    mkdirSync(home, { recursive: true });
    const stateFile = path.join(home, HOME_FILES.state);
    const fix = `remove ${stateFile} once no runner runs`;
    writeFileSync(stateFile, '');
    expect(errorOf(await runOp(files.state.read())).problems.at(-1)).toBe(fix);
    writeFileSync(stateFile, JSON.stringify({ ...sampleState(), extra: true }));
    const failure = errorOf(await runOp(files.state.read()));
    expect(failure.problems.at(-1)).toBe(fix);
    expect(failure.problems.length).toBeGreaterThan(1);
    expect(failure.message).toContain(fix);
  });

  it('[AD-HRC-90] a state of version 4 reads back with the terminal and the core id, and a state of version 1 is refused with a message that names the older runner (valid, invalid)', async () => {
    const files = filesOf();
    const state = sampleState();
    expect(state.version).toBe(4);
    valueOf(await runOp(files.state.write(state)));
    const read = valueOf(await runOp(files.state.read()));
    expect(read?.coreId).toBe('server-1');
    expect(read?.slots[0]?.terminal).toStrictEqual({ name: 'mbp-worker-1', address: 't1' });
    for (const older of [1, 0]) {
      writeFileSync(
        path.join(home, HOME_FILES.state),
        JSON.stringify({ ...state, version: older }),
      );
      const failure = errorOf(await runOp(files.state.read()));
      expect(failure).toBeInstanceOf(StateError);
      expect(failure.problems).toStrictEqual([
        `this state was written by an older runner (state version ${String(older)}); remove the file once no runner runs`,
      ]);
      expect(failure.message).toContain(HOME_FILES.state);
    }
  });

  it('[ADF-03B] a state of version 2 or 3 is read as version 4 and the next write stores version 4 (valid)', async () => {
    const files = filesOf();
    mkdirSync(home, { recursive: true });
    const state = sampleState();
    for (const version of [2, 3]) {
      writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify({ ...state, version }));
      const read = valueOf(await runOp(files.state.read()));
      expect(read).toStrictEqual(state);
      valueOf(await runOp(files.state.write(read ?? state)));
      const stored: unknown = JSON.parse(readFileSync(path.join(home, HOME_FILES.state), 'utf8'));
      expect(stored).toMatchObject({ version: 4 });
    }
  });

  it('[ADF-03C] a state of version 2 that the version 4 schema refuses is refused with the message of the schema (invalid)', async () => {
    const files = filesOf();
    mkdirSync(home, { recursive: true });
    const bad = { ...sampleState(), version: 2, slots: [{ ...sampleSlot(), slot: 'Bad' }] };
    writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify(bad));
    const failure = errorOf(await runOp(files.state.read()));
    expect(failure).toBeInstanceOf(StateError);
    expect(failure.problems.join(' ')).toContain('slot');
    expect(failure.problems.join(' ')).not.toContain('older runner');
  });

  it('[ADF-03D] a state of a version above 4 is refused with a message that names the newer runner (invalid)', async () => {
    const files = filesOf();
    mkdirSync(home, { recursive: true });
    writeFileSync(
      path.join(home, HOME_FILES.state),
      JSON.stringify({ ...sampleState(), version: 5 }),
    );
    const failure = errorOf(await runOp(files.state.read()));
    expect(failure.problems).toStrictEqual([
      'this state was written by a newer runner (state version 5); start that runner, or remove the file once no runner runs',
    ]);
  });

  it('[ADF-03E] a state file that cannot be read, or has no version, is a StateError and no crash (exceptional)', async () => {
    const files = filesOf();
    mkdirSync(home, { recursive: true });
    mkdirSync(path.join(home, HOME_FILES.state));
    expect(errorOf(await runOp(files.state.read()))).toBeInstanceOf(StateError);
    rmSync(path.join(home, HOME_FILES.state), { recursive: true });
    writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify({ slots: [] }));
    const failure = errorOf(await runOp(files.state.read()));
    expect(failure).toBeInstanceOf(StateError);
    expect(failure.problems.join(' ')).toContain('version');
  });

  it('[ADF-04] the first lock is taken and a second one sees the pid of a live holder', async () => {
    const files = filesOf();
    expect(valueOf(await runOp(files.state.lock()))).toBe('locked');
    const other = filesOf(OTHER_PID);
    expect(valueOf(await runOp(other.state.lock()))).toStrictEqual({ pid: OWN_PID });
  });

  it('[ADF-19] the lock removes the temp files of dead pids and keeps the temp files of live pids and other files (exceptional)', async () => {
    mkdirSync(home, { recursive: true });
    const dead = [
      `${HOME_FILES.state}.tmp-${String(DEAD_PID)}-ab12cd`,
      `${HOME_FILES.answer}.tmp-${String(DEAD_PID)}-ab12cd`,
      `${HOME_FILES.stop}.tmp-${String(DEAD_PID)}-ab12cd`,
    ];
    const kept = [
      `${HOME_FILES.state}.tmp-${String(OTHER_PID)}-ab12cd`,
      `${HOME_FILES.state}.tmp-notapid-ab12cd`,
      'notes.txt',
    ];
    for (const name of [...dead, ...kept]) writeFileSync(path.join(home, name), 'x');
    expect(valueOf(await runOp(filesOf().state.lock()))).toBe('locked');
    for (const name of dead) expect(existsSync(path.join(home, name))).toBe(false);
    for (const name of kept) expect(existsSync(path.join(home, name))).toBe(true);
  });

  it('[ADF-20] the lock moves an event log over the limit up the chain events.1.jsonl, events.2.jsonl and so on, and a small log stays (valid)', async () => {
    mkdirSync(home, { recursive: true });
    const events = path.join(home, HOME_FILES.events);
    const rotated = path.join(home, EVENTS_ROTATED_FILE);
    const second = path.join(home, 'events.2.jsonl');
    writeFileSync(events, 'x'.repeat(100));
    writeFileSync(rotated, 'old');
    const files = filesOf(OWN_PID, [OWN_PID], 1000);
    expect(valueOf(await runOp(files.state.lock()))).toBe('locked');
    expect(readFileSync(events, 'utf8')).toBe('x'.repeat(100));
    expect(readFileSync(rotated, 'utf8')).toBe('old');
    valueOf(await runOp(files.state.unlock()));
    expect(valueOf(await runOp(filesOf(OWN_PID, [OWN_PID], 50).state.lock()))).toBe('locked');
    expect(existsSync(events)).toBe(false);
    expect(readFileSync(rotated, 'utf8')).toBe('x'.repeat(100));
    expect(readFileSync(second, 'utf8')).toBe('old');
  });

  it('[ADF-05] a lock of a dead pid is taken over', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(sampleState())));
    writeFileSync(path.join(home, HOME_FILES.lock), String(DEAD_PID));
    expect(valueOf(await runOp(files.state.lock()))).toBe('locked');
    expect(readFileSync(path.join(home, HOME_FILES.lock), 'utf8')).toBe(String(OWN_PID));
  });

  it('[ADF-06] two parallel locks give one locked and one holder', async () => {
    const first = filesOf(OWN_PID);
    const second = filesOf(OTHER_PID);
    const [one, two] = await Promise.all([runOp(first.state.lock()), runOp(second.state.lock())]);
    const answers = [valueOf(one), valueOf(two)];
    expect(answers.filter((answer) => answer === 'locked')).toHaveLength(1);
    expect(answers.filter((answer) => typeof answer === 'object')).toHaveLength(1);
  });

  it('[ADF-07] the holder is the pid of a live lock and none for a dead lock', async () => {
    const files = filesOf();
    expect(valueOf(await runOp(files.state.holder()))).toBeUndefined();
    valueOf(await runOp(files.state.lock()));
    expect(valueOf(await runOp(files.state.holder()))).toBe(OWN_PID);
    const deadHolder = filesOf(OWN_PID, []);
    expect(valueOf(await runOp(deadHolder.state.holder()))).toBeUndefined();
  });

  it('[ADF-08] an unlock keeps the lock of another pid and removes its own', async () => {
    const files = filesOf(OWN_PID);
    valueOf(await runOp(files.state.lock()));
    valueOf(await runOp(filesOf(OTHER_PID).state.unlock()));
    expect(existsSync(path.join(home, HOME_FILES.lock))).toBe(true);
    valueOf(await runOp(files.state.unlock()));
    expect(existsSync(path.join(home, HOME_FILES.lock))).toBe(false);
  });

  it('[ADF-09] the stop file is written, read and removed', async () => {
    const files = filesOf();
    expect(valueOf(await runOp(files.stop.read()))).toBeUndefined();
    valueOf(await runOp(files.stop.write('drain flag')));
    expect(valueOf(await runOp(files.stop.read()))).toBe('drain flag');
    valueOf(await runOp(files.stop.remove()));
    expect(valueOf(await runOp(files.stop.read()))).toBeUndefined();
  });

  it('[ADF-10] a run folder is made, written, read, checked and removed', async () => {
    const files = filesOf();
    const dir = valueOf(await runOp(files.runs.make(RUN_ID)));
    expect(dir).toBe(path.join(folder, 'common', 'scratch', ...RUN_ID.split('/')));
    valueOf(await runOp(files.runs.write(dir, 'inputs/a.md', 'text')));
    expect(valueOf(await runOp(files.runs.exists(dir, 'inputs/a.md')))).toBe(true);
    expect(valueOf(await runOp(files.runs.exists(dir, 'missing.md')))).toBe(false);
    expect(valueOf(await runOp(files.runs.read(dir, 'inputs/a.md')))).toBe('text');
    valueOf(await runOp(files.runs.remove(dir)));
    expect(valueOf(await runOp(files.exists(dir)))).toBe(false);
  });

  it('[ADF-11] the home folder is private and events are appended as lines', async () => {
    const files = filesOf();
    valueOf(await runOp(files.appendEvent('{"event":"one"}')));
    valueOf(await runOp(files.appendEvent('{"event":"two"}')));
    expect(statSync(home).mode % 0o1000).toBe(0o700);
    expect(readFileSync(path.join(home, HOME_FILES.events), 'utf8')).toBe(
      '{"event":"one"}\n{"event":"two"}\n',
    );
  });

  it('[ADF-12] a stray file is copied byte for byte into a private folder, and is moved only when its copy is the same (valid)', async () => {
    const files = filesOf();
    const from = path.join(folder, 'clone', 'u v.bin');
    const copy = path.join(folder, 'strays', 'untracked', 'dir', 'u v.bin');
    mkdirSync(path.dirname(from), { recursive: true });
    const bytes = Buffer.from([0, 255, 1, 2, 128]);
    writeFileSync(from, bytes);
    valueOf(await runOp(files.strays.copy(from, copy)));
    expect(readFileSync(copy).equals(bytes)).toBe(true);
    expect(statSync(path.dirname(copy)).mode % 0o1000).toBe(0o700);
    expect(existsSync(from)).toBe(true);
    valueOf(await runOp(files.strays.moveCopied(from, copy)));
    expect(existsSync(from)).toBe(false);
    expect(readFileSync(copy).equals(bytes)).toBe(true);
  });

  it('[ADF-15] a stray file keeps its exec bit in the copy and a plain file stays plain, both private to the owner (valid)', async () => {
    const files = filesOf();
    const run = path.join(folder, 'clone', 'run.sh');
    const plain = path.join(folder, 'clone', 'note.txt');
    mkdirSync(path.dirname(run), { recursive: true });
    writeFileSync(run, '#!/bin/sh\n');
    chmodSync(run, 0o755);
    writeFileSync(plain, 'note\n');
    chmodSync(plain, 0o644);
    const runCopy = path.join(folder, 'strays', 'run.sh');
    const plainCopy = path.join(folder, 'strays', 'note.txt');
    valueOf(await runOp(files.strays.copy(run, runCopy)));
    valueOf(await runOp(files.strays.copy(plain, plainCopy)));
    expect(statSync(runCopy).mode % 0o1000).toBe(0o700);
    expect(statSync(plainCopy).mode % 0o1000).toBe(0o600);
  });

  it('[ADF-13] a file whose copy differs, a missing copy and a missing file are not moved, and the file stays (invalid)', async () => {
    const files = filesOf();
    const from = path.join(folder, 'clone-file.txt');
    const copy = path.join(folder, 'copy.txt');
    writeFileSync(from, 'new text');
    writeFileSync(copy, 'old text');
    expect(errorOf(await runOp(files.strays.moveCopied(from, copy)))).toBeInstanceOf(StateError);
    expect(readFileSync(from, 'utf8')).toBe('new text');
    const missingCopy = path.join(folder, 'no-copy.txt');
    expect(errorOf(await runOp(files.strays.moveCopied(from, missingCopy)))).toBeInstanceOf(
      StateError,
    );
    expect(readFileSync(from, 'utf8')).toBe('new text');
    const gone = path.join(folder, 'gone.txt');
    expect(errorOf(await runOp(files.strays.moveCopied(gone, copy)))).toBeInstanceOf(StateError);
    expect(readFileSync(copy, 'utf8')).toBe('old text');
  });

  it('[ADF-14] a missing file, a link and a folder are not copied, so that no content from outside the clone reaches the strays folder (exceptional)', async () => {
    const files = filesOf();
    const target = path.join(folder, 'secret.txt');
    writeFileSync(target, 'secret');
    const link = path.join(folder, 'link.txt');
    symlinkSync(target, link);
    const copy = path.join(folder, 'strays', 'x');
    for (const from of [path.join(folder, 'missing.txt'), link, folder]) {
      expect(errorOf(await runOp(files.strays.copy(from, copy)))).toBeInstanceOf(StateError);
    }
    expect(existsSync(copy)).toBe(false);
  });

  const runDir = () => path.join(folder, 'run');

  const seedRun = (name: string, text: string): void => {
    mkdirSync(path.dirname(path.join(runDir(), name)), { recursive: true });
    writeFileSync(path.join(runDir(), name), text);
  };

  it('[ADF-91] readSafe reads a regular file inside the run folder as text with its size (valid)', async () => {
    seedRun('result.json', '{"ok":true}');
    const read = valueOf(await runOp(filesOf().runs.readSafe(runDir(), 'result.json', 1024)));
    expect(read).toStrictEqual({ kind: 'text', text: '{"ok":true}', size: 11 });
  });

  it('[ADF-92] readSafe of an absent file, and of a file under an absent folder, gives missing (exceptional)', async () => {
    mkdirSync(runDir(), { recursive: true });
    const files = filesOf();
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual({
      kind: 'missing',
    });
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'a/b.json', 1024)))).toStrictEqual({
      kind: 'missing',
    });
  });

  it('[ADF-93] readSafe refuses a link as the file and a link as a folder of the name (invalid)', async () => {
    seedRun('real.json', '{}');
    symlinkSync(path.join(runDir(), 'real.json'), path.join(runDir(), 'result.json'));
    mkdirSync(path.join(folder, 'elsewhere'));
    writeFileSync(path.join(folder, 'elsewhere', 'x.json'), '{}');
    symlinkSync(path.join(folder, 'elsewhere'), path.join(runDir(), 'dir'));
    const files = filesOf();
    const refused = { kind: 'refused', why: 'link' };
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual(
      refused,
    );
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'dir/x.json', 1024)))).toStrictEqual(
      refused,
    );
  });

  it('[ADF-97] readSafe refuses a file with more than one hard link, and reads it again when the other link is gone (invalid, valid)', async () => {
    writeFileSync(path.join(folder, 'secret.txt'), 'SECRET');
    mkdirSync(runDir(), { recursive: true });
    linkSync(path.join(folder, 'secret.txt'), path.join(runDir(), 'result.json'));
    const files = filesOf();
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual({
      kind: 'refused',
      why: 'link',
    });
    unlinkSync(path.join(folder, 'secret.txt'));
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual({
      kind: 'text',
      text: 'SECRET',
      size: 6,
    });
  });

  it('[ADF-98] readSafe refuses a run folder that is a link, and a missing run folder gives missing (invalid, exceptional)', async () => {
    mkdirSync(path.join(folder, 'elsewhere'));
    writeFileSync(path.join(folder, 'elsewhere', 'result.json'), '{}');
    symlinkSync(path.join(folder, 'elsewhere'), runDir());
    const files = filesOf();
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual({
      kind: 'refused',
      why: 'link',
    });
    expect(
      valueOf(await runOp(files.runs.readSafe(path.join(folder, 'none'), 'result.json', 1024))),
    ).toStrictEqual({ kind: 'missing' });
  });

  it('[ADF-94] readSafe refuses a FIFO without blocking, and a folder (invalid)', async () => {
    mkdirSync(path.join(runDir(), 'folder'), { recursive: true });
    execFileSync('mkfifo', [path.join(runDir(), 'result.json')]);
    const files = filesOf();
    const refused = { kind: 'refused', why: 'not-regular' };
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'result.json', 1024)))).toStrictEqual(
      refused,
    );
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'folder', 1024)))).toStrictEqual(
      refused,
    );
  });

  it('[ADF-95] readSafe refuses a file above the cap and reads a file of exactly the cap (invalid)', async () => {
    seedRun('big.json', 'x'.repeat(11));
    seedRun('edge.json', 'x'.repeat(10));
    const files = filesOf();
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'big.json', 10)))).toStrictEqual({
      kind: 'refused',
      why: 'too-large',
    });
    expect(valueOf(await runOp(files.runs.readSafe(runDir(), 'edge.json', 10)))).toStrictEqual({
      kind: 'text',
      text: 'x'.repeat(10),
      size: 10,
    });
  });

  it('[ADF-96] readSafe refuses an absolute name, a name with .., and an empty name (exceptional)', async () => {
    seedRun('result.json', '{}');
    const files = filesOf();
    const refused = { kind: 'refused', why: 'outside' };
    for (const name of [path.join(runDir(), 'result.json'), '../run/result.json', 'a/../b', '']) {
      expect(valueOf(await runOp(files.runs.readSafe(runDir(), name, 1024)))).toStrictEqual(
        refused,
      );
    }
  });
});
