import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { SweepError } from '../sweep-error.ts';
import {
  OXLINT_SUFFIX,
  createOxlintReplay,
  createSweeper,
  settled,
} from '../changed-lint-sweep.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const STOPPED = 'stopped by the caller';
const BROKEN = new Error('the sweeper broke');

const temporary: string[] = [];

function rootWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-settled-')));
  temporary.push(folder);
  writeTree(folder, files);
  return folder;
}

function settledOf(result: Result<string, SweepError>): unknown {
  return settleSync(() => settled(result));
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint-sweep] a sweep result becomes an outcome', () => {
  it('[ACL-65] settled of an ok result is the value', () => {
    expect(settledOf(ok('swept'))).toStrictEqual(ok({ ok: true, value: 'swept' }));
  });

  it('[ACL-65] settled of a failure is not ok with the failure message', () => {
    const failure = err(new SweepError({ message: 'oxlint cannot replay a.ts' }));
    expect(settledOf(failure)).toStrictEqual(
      ok({ ok: false, reason: 'oxlint cannot replay a.ts' }),
    );
  });

  it('[ACL-66] settled of an aborted result rethrows the reason, not a sweep failure', () => {
    expect(settledOf({ kind: 'aborted', reason: STOPPED })).toStrictEqual({
      kind: 'defect',
      defect: STOPPED,
    });
  });

  it('[ACL-67] settled of a defect rethrows the defect, not a sweep failure', () => {
    expect(settledOf({ kind: 'defect', defect: BROKEN })).toStrictEqual({
      kind: 'defect',
      defect: BROKEN,
    });
  });
});

describe('[changed-lint-sweep] the one sweep error', () => {
  it('[ACL-68] a sweep error carries its name and message', () => {
    const failure = new SweepError({ message: 'the formatter cannot run on a.ts' });
    expect({
      name: failure.name,
      message: failure.message,
      error: failure instanceof Error,
    }).toStrictEqual({
      name: 'SweepError',
      message: 'the formatter cannot run on a.ts',
      error: true,
    });
  });

  it('[ACL-68] the oxlint replay of an unreadable config is a SweepError failure', async () => {
    const replay = createOxlintReplay(rootWith({}), () => ok(''));
    const answer = await replay.hasReplay('unicorn/no-array-sort');
    expect(answer.kind).toBe('failure');
    expect(answer.kind === 'failure' && answer.error).toBeInstanceOf(SweepError);
    expect(answer.kind === 'failure' && answer.error.message).toContain('oxlint cannot read');
  });

  it('[ACL-104] a sweeper with its own config folder reads the oxlint config there and not in the linted worktree', async () => {
    const rule = 'unicorn/no-array-sort';
    const config = JSON.stringify({ plugins: ['unicorn'], rules: { [rule]: 'error' } });
    const own = rootWith({ '.oxlintrc.json': config });
    const guest = rootWith({ '.oxlintrc.json': 'broken' });
    const entry = `${rule}${OXLINT_SUFFIX}`;
    expect(await createSweeper([], guest, own).hasAutofix('a.ts', entry)).toStrictEqual(ok(true));
    expect((await createSweeper([], guest).hasAutofix('a.ts', entry)).kind).toBe('failure');
  });
});
