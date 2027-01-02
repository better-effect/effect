import { afterEach, describe, expect, it } from '@rstest/core';
import { inTestkitFolder, readSource, sourceFiles } from './support/ze-factory-scan.ts';
import { ZE_FACTORY_ROOT } from './support/ze-factory-tags.ts';
import { removeWorkspaces, workspaceWith } from './support/ze-factory-workspace.ts';

const WRITTEN_WORDS = Object.freeze([
  Object.freeze({ constant: 'WAIT_LABEL', written: Object.freeze(/(['"])wait:owner\1/u) }),
  Object.freeze({
    constant: 'STAGE_PREFIX',
    written: Object.freeze(/(['"])stage:\1|(?<!\\)`stage:\$\{/u),
  }),
]);

function problemsOfFile(root: string, file: string): readonly string[] {
  const source = readSource(root, file);
  if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
  return source.text
    .split('\n')
    .flatMap((line, index) =>
      WRITTEN_WORDS.filter((word) => word.written.test(line)).map(
        (word) => `ze-factory/${file}:${String(index + 1)}: import ${word.constant}`,
      ),
    );
}

function labelWordProblems(root: string): readonly string[] {
  const files = sourceFiles(root, ['domain']).filter((file) => !inTestkitFolder(file));
  if (files.length === 0) return ['ze-factory/domain: no source file was found'];
  return files.flatMap((file) => problemsOfFile(root, file));
}

describe('the label words of the factory domain', () => {
  afterEach(() => {
    removeWorkspaces();
  });

  it('[ZLW-01] no production source file of the domain writes the wait label or the bare stage prefix', () => {
    expect(labelWordProblems(ZE_FACTORY_ROOT)).toStrictEqual([]);
  });

  it('[ZLW-02] [regression] a written word is reported by file and line, and the near misses are not', () => {
    const root = workspaceWith({
      'domain/alpha/src/one.ts': [
        "export const wait = 'wait:owner';",
        "export const whole = 'stage:red';",
        "export const message = 'the label wait:owner stays';",
        'export const label = (stage: string): string => `stage:${stage}`;',
        'export const help = (stage: string): string => `write \\`stage:${stage}\\``;',
        '',
      ].join('\n'),
      'domain/beta/src/deep/two.ts': ['', "export const prefix = 'stage:';", ''].join('\n'),
      'domain/beta/src/testkit/bench.ts': "export const bench = 'wait:owner';\n",
      'domain/beta/test/two.spec.ts': "export const pinned = 'wait:owner';\n",
      'jobs/gamma/src/job.ts': "export const job = 'wait:owner';\n",
    });
    expect(labelWordProblems(root)).toStrictEqual([
      'ze-factory/domain/alpha/src/one.ts:1: import WAIT_LABEL',
      'ze-factory/domain/alpha/src/one.ts:4: import STAGE_PREFIX',
      'ze-factory/domain/beta/src/deep/two.ts:2: import STAGE_PREFIX',
    ]);
  });

  it('[ZLW-03] [regression] a domain group with no source file is reported and is not read as clean', () => {
    const root = workspaceWith({
      'domain/alpha/src/testkit/bench.ts': "export const bench = 'wait:owner';\n",
      'domain/alpha/test/one.spec.ts': "export const pinned = 'wait:owner';\n",
      'jobs/gamma/src/job.ts': "export const job = 'wait:owner';\n",
    });
    expect(labelWordProblems(root)).toStrictEqual(['ze-factory/domain: no source file was found']);
  });
});
