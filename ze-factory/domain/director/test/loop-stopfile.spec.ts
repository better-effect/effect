import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

describe('loop stop file: unit tests generated from this BDD description: Given a drain that is already on, When a stop file is written for the same cause, Then the loop removes the file at the next read, so no stop file outlives the runner', () => {
  it('[ADLP-41] a stop file read while a drain is already on is removed, so no stop file outlives the runner (exceptional)', async () => {
    const parts = build({ drain: () => done('running' as const) });
    const driven = drive(parts);
    await driven.tick();
    parts.signals.send('SIGINT');
    await driven.tick();
    await driven.tick();
    expect(await run(parts.files.stop.write('drain flag\n'))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    await driven.tick();
    await driven.tick();
    expect(await run(parts.files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });
});
