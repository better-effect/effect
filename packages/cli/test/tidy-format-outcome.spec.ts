import { panic } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { ExecResult } from '../src/ports.ts';
import { formatFiles } from '../src/tidy.ts';
import type { FormatOutcome } from '../src/tidy.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PROJECT = '/project';

const outcomeWhen = async (exec: () => ExecResult): Promise<FormatOutcome> => {
  const world = fakeWorld({ files: { [at(PROJECT, 'node_modules/.bin/oxfmt')]: '' }, exec });
  return promiseOfOp(formatFiles(PROJECT, ['src/a.ts'], world.ports));
};

const exit = (code: number, stderr: string): ExecResult => ({ code, stdout: '', stderr });

describe('formatFiles outcome', () => {
  it('[tidy-format-1] [regression] a run that exits 0 carries no formatError', async () => {
    expect(await outcomeWhen(() => exit(0, 'a warning'))).toStrictEqual({ formatter: 'oxfmt' });
  });

  it('[tidy-format-2] [regression] a failed run reports its trimmed stderr', async () => {
    expect(await outcomeWhen(() => exit(1, ' bad file \n'))).toStrictEqual({
      formatter: 'oxfmt',
      formatError: 'bad file',
    });
  });

  it('[tidy-format-3] [regression] a failed run with blank stderr reports its exit code', async () => {
    expect(await outcomeWhen(() => exit(3, ' \n'))).toStrictEqual({
      formatter: 'oxfmt',
      formatError: 'exit 3',
    });
  });

  it('[tidy-format-4] [regression] a thrown Error is reported by its message', async () => {
    expect(await outcomeWhen(() => panic(new Error('boom')))).toStrictEqual({
      formatter: 'oxfmt',
      formatError: 'boom',
    });
  });

  it('[tidy-format-5] [regression] another thrown value is reported as its text', async () => {
    expect(await outcomeWhen(() => panic('plain'))).toStrictEqual({
      formatter: 'oxfmt',
      formatError: 'plain',
    });
  });
});
