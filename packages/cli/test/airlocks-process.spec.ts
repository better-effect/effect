import { fail } from 'node:assert/strict';
import process from 'node:process';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { NamedError, settleSync } from '@better-effect/core';
import {
  commandLineArgs,
  entryPath,
  runtimeVersions,
  workingDirectory,
  writeStderr,
} from '../src/airlocks/process.ts';

class FolderGone extends NamedError('FolderGone')<{ readonly message: string }> {}

const removedArguments: string[] = [];

afterEach(() => {
  process.argv.push(...removedArguments.splice(0));
  rs.restoreAllMocks();
});

describe('[airlocks/process]', () => {
  it('[PS-01] the arguments are the ones after the script path', () => {
    expect(commandLineArgs()).toEqual(process.argv.slice(2));
  });

  it('[PS-02] the entry path is the started script, or nothing without one', () => {
    expect(entryPath()).toBe(process.argv[1]);
    removedArguments.push(...process.argv.splice(1));
    expect(entryPath()).toBeUndefined();
  });

  it('[PS-03] the working directory is the current folder', () => {
    expect(workingDirectory()).toBe(process.cwd());
  });

  it('[PS-04] the runtime versions are those of the running Node and V8', () => {
    expect(runtimeVersions()).toEqual({ node: process.version, v8: process.versions.v8 });
  });

  it('[PS-05] error text goes to the error stream once, unchanged', () => {
    const write = rs.spyOn(process.stderr, 'write').mockImplementation(() => true);
    writeStderr('text');
    expect(write.mock.calls).toEqual([['text']]);
  });

  it('[PS-06] a host that cannot name its folder throws its own error', () => {
    const gone = new FolderGone({ message: 'the folder is gone' });
    rs.spyOn(process, 'cwd').mockImplementation((): never => fail(gone));
    const outcome = settleSync(() => workingDirectory());
    expect(outcome.kind === 'defect' ? outcome.defect : outcome).toBe(gone);
  });
});
