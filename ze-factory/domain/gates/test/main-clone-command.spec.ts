import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { mainCloneCommandOf, PRESENT_MARK } from '../src/main-clone-command.ts';

const WORKTREE = '/work/wt';
const MAIN = '/work/main';

function holds(paths: readonly string[]): (file: string) => Op<boolean> {
  return (file) => async () => Promise.resolve(ok(paths.includes(file)));
}

async function built(words: readonly string[], present: readonly string[]): Promise<unknown> {
  const place = { mainClone: MAIN, worktree: WORKTREE };
  const outcome = await run(mainCloneCommandOf(words, place, holds([...present, `${MAIN}/up`])));
  if (outcome.kind !== 'ok') return outcome.kind;
  return outcome.value.kind === 'command' ? outcome.value.command : outcome.value;
}

describe('main clone command: unit tests generated from this BDD description: Given the configured words When the runner builds the command Then a word under the main clone that the main clone lacks is named and builds no command (CRC-06, CRC-07), a word with the present mark stays, without the mark, only when the worktree holds that path, and the main clone mark becomes the path of the main clone', () => {
  it('[CRC-01] keeps a marked path that the worktree holds, without the mark (valid)', async () => {
    expect(await built(['node', `${PRESENT_MARK}ze-factory`], [`${WORKTREE}/ze-factory`])).toEqual([
      'node',
      'ze-factory',
    ]);
  });

  it('[CRC-02] leaves out a marked path that the worktree does not hold (invalid)', async () => {
    expect(await built(['node', 'packages', `${PRESENT_MARK}ze-factory`], [])).toEqual([
      'node',
      'packages',
    ]);
  });

  it('[CRC-03] keeps a word without the mark although the worktree does not hold it, and replaces the main clone mark (valid)', async () => {
    expect(await built(['--upstream', '{mainClone}/up', 'tools'], [])).toEqual([
      '--upstream',
      `${MAIN}/up`,
      'tools',
    ]);
  });

  it('[CRC-03B] replaces the main clone mark in a kept marked word as well (valid)', async () => {
    const words = [`${PRESENT_MARK}ze-factory`, `${PRESENT_MARK}{mainClone}`];
    expect(await built(words, [`${WORKTREE}/ze-factory`, `${WORKTREE}${MAIN}`])).toEqual([
      'ze-factory',
      MAIN,
    ]);
  });

  it('[CRC-04] does not look in the main clone for a marked path (invalid)', async () => {
    expect(await built([`${PRESENT_MARK}ze-factory`], [`${MAIN}/ze-factory`])).toEqual([]);
  });

  it('[CRC-05] gives no command when the existence check throws (exceptional)', async () => {
    const place = { mainClone: MAIN, worktree: WORKTREE };
    const outcome = await run(
      mainCloneCommandOf(
        [`${PRESENT_MARK}a`],
        place,
        () => async () => Promise.reject(new Error('disk')),
      ),
    );
    expect(outcome.kind).not.toBe('ok');
  });

  it('[CRC-06] names the first word under the main clone that the main clone does not hold, and builds no command (invalid)', async () => {
    expect(await built(['node', '{mainClone}/tools/gone.ts', '{mainClone}/up'], [])).toStrictEqual({
      kind: 'missing',
      path: `${MAIN}/tools/gone.ts`,
    });
  });

  it('[CRC-07] does not check the bare main clone path or a word outside the main clone (valid)', async () => {
    expect(await built(['node', '{mainClone}', '/usr/bin/other', 'packages'], [])).toStrictEqual([
      'node',
      MAIN,
      '/usr/bin/other',
      'packages',
    ]);
  });
});
