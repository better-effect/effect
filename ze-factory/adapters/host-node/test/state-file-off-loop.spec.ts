import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run, scope, yieldNow } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { sampleState } from '@better-effect/zf-testkit';
import { directorFiles } from '../src/airlocks/files.ts';

describe('state file off the loop: unit tests generated from this BDD description: Given a runner with stateFile.offLoop, When the state is written, Then the files are the same as with the old write (ADSO-01), other work goes on while the disk syncs (ADSO-02), a write that fails leaves the old file and no temp file (ADSO-03), and a stop in the middle of a write still ends the write (ADSO-04)', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-off-loop-'));
  });
  afterEach(() => {
    chmodSync(home(), 0o700);
    rmSync(folder, { recursive: true, force: true });
  });
  const home = (): string => path.join(folder, 'home');
  const stateText = (name = 'state.json'): unknown =>
    JSON.parse(readFileSync(path.join(home(), name), 'utf8'));
  const filesOf = (offLoop = true) =>
    directorFiles({
      home: home(),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid: 4242,
      isAlive: () => true,
      offLoop,
    });
  const first = sampleState({ repository: 'o/first' });
  const second = sampleState({ repository: 'o/second' });

  it('[ADSO-01] two writes leave the new state, the backup and no temp file (valid)', async () => {
    const files = filesOf();
    expect((await run(files.state.write(first))).kind).toBe('ok');
    expect((await run(files.state.write(second))).kind).toBe('ok');
    expect(stateText()).toMatchObject({ repository: 'o/second' });
    expect(stateText('state.json.bak')).toMatchObject({ repository: 'o/first' });
    expect(readdirSync(home()).toSorted()).toStrictEqual(['state.json', 'state.json.bak']);
    const read = await run(files.state.read());
    expect(read.kind === 'ok' ? read.value : undefined).toStrictEqual(second);
  });

  it('[ADSO-02] a timer runs before the write ends, and with the old write it does not (valid, invalid)', async () => {
    for (const offLoop of [true, false]) {
      const files = filesOf(offLoop);
      const order: string[] = [];
      const turn = async (): Promise<void> => {
        await yieldNow();
        order.push('turn');
      };
      const other = turn();
      await run(files.state.write(first));
      order.push('written');
      await other;
      expect(order).toStrictEqual(offLoop ? ['turn', 'written'] : ['written', 'turn']);
    }
  });

  it('[ADSO-03] a write that cannot make its temp file fails and leaves the old state alone (exceptional)', async () => {
    const files = filesOf();
    await run(files.state.write(first));
    chmodSync(home(), 0o500);
    const failed = await run(files.state.write(second));
    chmodSync(home(), 0o700);
    expect(failed.kind).toBe('failure');
    expect(stateText()).toMatchObject({ repository: 'o/first' });
    expect(readdirSync(home())).toStrictEqual(['state.json']);
  });

  it('[ADSO-04] a stop before a write leaves the old state, and a stop in the middle of a write leaves the whole new state and no temp file (exceptional)', async () => {
    const files = filesOf();
    await run(files.state.write(first));
    for (const [hasBegun, repository] of [
      [false, 'o/first'],
      [true, 'o/second'],
    ] as const) {
      await run(
        scope<undefined, StateError, object>(async (tasks) => {
          const writing = tasks.spawn(files.state.write(second));
          if (hasBegun) await yieldNow();
          writing.abort('stop');
          await writing.done;
          return undefined;
        }),
      );
      expect(stateText()).toMatchObject({ repository });
    }
    expect(readdirSync(home()).toSorted()).toStrictEqual(['state.json', 'state.json.bak']);
  });
});
