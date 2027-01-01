import { describe, expect, it } from '@rstest/core';
import { err, ok, settleSync } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { toolRunOf } from '../src/staged-checks.ts';
import { isFormattable, isLintTarget, partition, splitNul } from '../src/staged-files.ts';
import { LINT_SCOPE } from './staged-checks-fixture.ts';

describe('[staged-files] selection of the staged files', () => {
  it('[SC-15] splitting a NUL separated list drops the empty tail and keeps newlines in names', () => {
    expect(splitNul('a.ts\0b c.ts\0new\nline.ts\0')).toEqual(['a.ts', 'b c.ts', 'new\nline.ts']);
    expect(splitNul('')).toEqual([]);
    expect(splitNul('only.ts')).toEqual(['only.ts']);
  });

  it('[SC-16] a lint scope accepts the files it matches and rejects the rest', () => {
    const accepted = ['packages/core/src/a.ts', 'packages/core/test/nested/a.spec.ts'];
    const rejected = [
      'packages/core/README.md',
      'packages/core/src/a.js',
      'docs/example.ts',
      'src/a.ts',
    ];
    expect(accepted.filter((file) => !isLintTarget(file, LINT_SCOPE))).toEqual([]);
    expect(rejected.filter((file) => isLintTarget(file, LINT_SCOPE))).toEqual([]);
  });

  it('[SC-17] the partition puts a file that differs from the index into the partly staged set', () => {
    expect(partition(['a.ts', 'b.ts', 'c.ts'], ['b.ts', 'z.ts'])).toEqual({
      whole: ['a.ts', 'c.ts'],
      partial: ['b.ts'],
    });
    expect(partition([], ['z.ts'])).toEqual({ whole: [], partial: [] });
    expect(partition(['a.ts'], [])).toEqual({ whole: ['a.ts'], partial: [] });
  });

  it('[SC-18] the formatter accepts source, data and text extensions and rejects binary and unknown files', () => {
    const accepted = ['a.ts', 'a.mts', 'a.cts', 'a.js', 'a.mjs', 'a.cjs', 'a.jsx', 'a.tsx'].concat([
      'a.json',
      'a.jsonc',
      'a.md',
      'a.yaml',
      'a.yml',
      'a.toml',
    ]);
    const rejected = ['logo.png', 'notes.txt', 'pnpm-lock.lock', 'Makefile', 'archive.tar.gz'];
    expect(accepted.filter((file) => !isFormattable(file))).toEqual([]);
    expect(rejected.filter((file) => isFormattable(file))).toEqual([]);
  });
});

describe('[staged-checks] a tool run keeps a defect and an abort apart from a missing tool', () => {
  it('[ACL-30] a finished run is done and a failure is a missing tool with its message', () => {
    expect(toolRunOf(ok(3))).toEqual({ kind: 'done', status: 3 });
    expect(toolRunOf(err(new ScriptIoError({ message: 'spawn ENOENT' })))).toEqual({
      kind: 'missing',
      detail: 'spawn ENOENT',
    });
  });

  it('[ACL-31] a defect is rethrown as the same object, not reported as a missing tool', () => {
    const defects: readonly unknown[] = [new RangeError('boom'), 'plain text', undefined];
    for (const defect of defects) {
      const settled = settleSync(() => toolRunOf({ kind: 'defect', defect }));
      expect(settled).toEqual({ kind: 'defect', defect });
    }
  });

  it('[ACL-32] an abort reason is rethrown as the same object, not reported as a missing tool', () => {
    const reason = new Error('stopped');
    const settled = settleSync(() => toolRunOf({ kind: 'aborted', reason }));
    expect(settled.kind).toBe('defect');
    expect(settled.kind === 'defect' && settled.defect).toBe(reason);
  });
});
