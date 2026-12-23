import { fail } from 'node:assert/strict';
import process from 'node:process';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { NamedError } from '@better-effect/core';
import { workingDirectory, writeStderr } from '../src/airlocks/process.ts';
import {
  commandLineArgs,
  entryPath,
  executablePath,
  runtimeVersions,
} from '../src/process-info.ts';

class FolderGone extends NamedError('FolderGone')<{ readonly message: string }> {}

const removedArguments: string[] = [];

afterEach(() => {
  process.argv.push(...removedArguments.splice(0));
  rs.restoreAllMocks();
});

describe('[airlocks/process]', () => {
  it('[PS-01] the arguments are the ones after the script path', () => {
    expect(commandLineArgs()).toStrictEqual(process.argv.slice(2));
  });

  it('[PS-02] the entry path is the started script, or nothing without one', () => {
    expect(entryPath()).toBe(process.argv[1]);
    removedArguments.push(...process.argv.splice(1));
    expect(entryPath()).toBeUndefined();
  });

  it('[PS-03] the working directory is the current folder', () => {
    expect(workingDirectory()).toStrictEqual({ kind: 'ok', value: process.cwd() });
  });

  it('[PS-04] the runtime versions are those of the running Node and V8', () => {
    expect(runtimeVersions()).toStrictEqual({ node: process.version, v8: process.versions.v8 });
  });

  it('[PS-05] error text goes to the error stream once, unchanged', () => {
    const write = rs.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect(writeStderr('text').kind).toBe('ok');
    expect(write.mock.calls).toStrictEqual([['text']]);
  });

  it('[PS-06] a host that cannot name its folder gives a defect of its own error', () => {
    const gone = new FolderGone({ message: 'the folder is gone' });
    rs.spyOn(process, 'cwd').mockImplementation((): never => fail(gone));
    const outcome = workingDirectory();
    expect(outcome.kind === 'failure' ? outcome.error.operation : outcome.kind).toBe('cwd');
    expect(outcome.kind === 'failure' ? outcome.error.message : outcome.kind).toBe(
      'cwd failed: the folder is gone',
    );
  });

  it('[PS-44] the executable path is the one of the running Node', () => {
    expect(executablePath()).toBe(process.execPath);
  });
});
