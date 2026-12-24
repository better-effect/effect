import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { sampleState } from '@better-effect/zf-testkit';
import { directorFiles } from '../src/airlocks/files.ts';

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('state file: unit tests generated from this BDD description: Given a home folder with a state file, When the state is written and read, Then a write syncs a temp file and keeps the old file as state.json.bak, a state file that is missing, empty or invalid falls back to a valid backup with the event state-restored, both files broken fail naming both, and a failed write leaves the old file alone', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-state-'));
  });

  afterEach(() => {
    chmodSync(path.join(folder, 'home'), 0o700);
    rmSync(folder, { recursive: true, force: true });
  });

  const home = (): string => path.join(folder, 'home');
  const stateFile = (): string => path.join(home(), 'state.json');
  const backupFile = (): string => path.join(home(), 'state.json.bak');
  const filesOf = () =>
    directorFiles({
      home: home(),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid: 4242,
      isAlive: () => true,
    });
  const first = sampleState({ repository: 'o/first' });
  const second = sampleState({ repository: 'o/second' });
  const events = (): readonly unknown[] => {
    const text = readdirSync(home()).includes('events.jsonl')
      ? readFileSync(path.join(home(), 'events.jsonl'), 'utf8')
      : '';
    return text
      .split('\n')
      .filter((line) => line !== '')
      .map((line): unknown => JSON.parse(line));
  };

  it('[ADSF-01] a write keeps the old file as state.json.bak and leaves no temp file (valid)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    expect(readdirSync(home())).toStrictEqual(['state.json']);
    valueOf(await runOp(files.state.write(second)));
    expect(JSON.parse(readFileSync(stateFile(), 'utf8'))).toMatchObject({ repository: 'o/second' });
    expect(JSON.parse(readFileSync(backupFile(), 'utf8'))).toMatchObject({ repository: 'o/first' });
    expect(readdirSync(home()).toSorted()).toStrictEqual(['state.json', 'state.json.bak']);
    expect(valueOf(await runOp(files.state.read()))).toStrictEqual(second);
  });

  it('[ADSF-02] an empty state.json falls back to the backup and logs state-restored (valid)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    valueOf(await runOp(files.state.write(second)));
    writeFileSync(stateFile(), '');
    expect(valueOf(await runOp(files.state.read()))).toStrictEqual(first);
    const [restored] = events();
    expect(restored).toMatchObject({
      event: 'state-restored',
      detail: { file: stateFile(), problems: ['not JSON'] },
    });
  });

  it('[ADSF-03] both files broken fail and the failure names both files and both removals (invalid)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    valueOf(await runOp(files.state.write(second)));
    writeFileSync(stateFile(), 'not json');
    writeFileSync(backupFile(), '{"version":3}');
    const result = await runOp(files.state.read());
    if (result.kind !== 'failure') return unreachable('expected a failure');
    expect(result.error.message).toContain(stateFile());
    expect(result.error.message).toContain(`${backupFile()}: `);
    expect(result.error.message).toContain(
      `remove ${stateFile()} and ${backupFile()} once no runner runs`,
    );
    expect(events()).toStrictEqual([]);
    return undefined;
  });

  it('[ADSF-04] a write that cannot make its temp file fails and leaves the old file and the backup alone (exceptional)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    valueOf(await runOp(files.state.write(second)));
    chmodSync(home(), 0o500);
    const failed = await runOp(files.state.write(sampleState({ repository: 'o/third' })));
    chmodSync(home(), 0o700);
    expect(failed.kind).toBe('failure');
    expect(JSON.parse(readFileSync(stateFile(), 'utf8'))).toMatchObject({ repository: 'o/second' });
    expect(JSON.parse(readFileSync(backupFile(), 'utf8'))).toMatchObject({ repository: 'o/first' });
    expect(readdirSync(home()).toSorted()).toStrictEqual(['state.json', 'state.json.bak']);
  });

  it('[ADSF-05] a missing state.json with a valid backup, the crash between the two renames, is restored (exceptional)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    valueOf(await runOp(files.state.write(second)));
    rmSync(stateFile());
    expect(valueOf(await runOp(files.state.read()))).toStrictEqual(first);
    expect(events()).toHaveLength(1);
  });

  it('[ADSF-06] a state of a newer runner is refused with its own line, and the backup is not used (invalid)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    valueOf(await runOp(files.state.write(second)));
    writeFileSync(stateFile(), JSON.stringify({ version: 99 }));
    const result = await runOp(files.state.read());
    if (result.kind !== 'failure') return unreachable('expected a failure');
    expect(result.error.message).toBe(
      `${stateFile()}: this state was written by a newer runner (state version 99); start that runner, or remove the file once no runner runs`,
    );
    expect(events()).toStrictEqual([]);
    return undefined;
  });

  it('[ADSF-07] no state file and no backup read as no state, and a good state file logs nothing (valid)', async () => {
    const files = filesOf();
    mkdirSync(home(), { recursive: true });
    expect(valueOf(await runOp(files.state.read()))).toBeUndefined();
    valueOf(await runOp(files.state.write(first)));
    expect(valueOf(await runOp(files.state.read()))).toStrictEqual(first);
    expect(events()).toStrictEqual([]);
  });

  it('[ADSF-08] a backup that cannot be made keeps the old state file and removes the temp file (exceptional)', async () => {
    const files = filesOf();
    valueOf(await runOp(files.state.write(first)));
    mkdirSync(path.join(backupFile(), 'blocker'), { recursive: true });
    const failed = await runOp(files.state.write(second));
    expect(failed.kind).toBe('failure');
    expect(JSON.parse(readFileSync(stateFile(), 'utf8'))).toMatchObject({ repository: 'o/first' });
    expect(readdirSync(home()).toSorted()).toStrictEqual(['state.json', 'state.json.bak']);
  });

  it('[ADSF-09] a state file with a broken field and no backup fails with the old fix line naming one file (invalid)', async () => {
    const files = filesOf();
    mkdirSync(home(), { recursive: true });
    writeFileSync(stateFile(), 'oops');
    const result = await runOp(files.state.read());
    if (result.kind !== 'failure') return unreachable('expected a failure');
    expect(result.error.message).toBe(
      `${stateFile()}: not JSON; remove ${stateFile()} once no runner runs`,
    );
    return undefined;
  });
});
