import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { createOxlintReplay } from '../airlocks/oxlint-fix.ts';
import { SweepError } from '../sweep-error.ts';
import { LISTED_FILE, readListed } from '../changed-lint-listed.ts';
import { settled } from '../changed-lint-sweep.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const STOPPED = 'stopped by the caller';
const BROKEN = new Error('the sweeper broke');
const NOT_JSON = '{ not json';
const NOT_STRINGS = '[1, 2]';
const LISTED_FILES = ['packages/cache/src/memo.ts'];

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
});

describe('[changed-lint-listed] the listed files are read through script-io', () => {
  it('[ACL-69] a missing list is empty', async () => {
    expect(await readListed(rootWith({}))).toStrictEqual({ ok: true, files: [] });
  });

  it('[ACL-69] a list of strings is read', async () => {
    const root = rootWith({ [LISTED_FILE]: JSON.stringify(LISTED_FILES) });
    expect(await readListed(root)).toStrictEqual({ ok: true, files: LISTED_FILES });
  });

  it('[ACL-69] a list that is not JSON names the file', async () => {
    const root = rootWith({ [LISTED_FILE]: NOT_JSON });
    expect(await readListed(root)).toStrictEqual({
      ok: false,
      reason: `${LISTED_FILE} is not valid JSON`,
    });
  });

  it('[ACL-69] a list that is not an array of strings is refused', async () => {
    const root = rootWith({ [LISTED_FILE]: NOT_STRINGS });
    expect(await readListed(root)).toStrictEqual({
      ok: false,
      reason: `${LISTED_FILE} is not an array of strings`,
    });
  });

  it('[ACL-69] a list that cannot be read gives the error code', async () => {
    const root = rootWith({});
    mkdirSync(path.join(root, LISTED_FILE), { recursive: true });
    expect(await readListed(root)).toStrictEqual({
      ok: false,
      reason: `${LISTED_FILE} cannot be read: EISDIR`,
    });
  });
});
