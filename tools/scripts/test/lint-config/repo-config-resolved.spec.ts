import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { repoRootBlocks as rootBlocks } from './repo-scopes.ts';
import {
  HOST_NAMES,
  appliesTo,
  effectiveRules,
  fingerprint,
  missingRules,
  normalizeEntry,
  rulesFromBlocks,
  sampleFileOf,
  sampleFilesOf,
} from '../../../../packages/lint/test/support/effective-rules.ts';

const BASELINE_FILE = path.resolve(
  import.meta.dirname,
  '../../../../packages/lint/test/fixtures/root-config-baseline.json',
);

describe('[repo-config-resolved][DL-361] the root configs are checked against the generator', () => {
  it('[RC-23] [regression] every rule the generator resolves for a sample file is in the tool config at the same level', async () => {
    const problems: string[] = [];
    for (const host of HOST_NAMES) {
      const blocks = rootBlocks(host);
      const files = sampleFilesOf(blocks);
      expect({ host, files: files.length > 1 }).toStrictEqual({ host, files: true });
      for (const file of files) {
        const expected = rulesFromBlocks(blocks, file);
        problems.push(...missingRules(host, file, expected, await effectiveRules(host, file)));
      }
    }
    expect(problems).toStrictEqual([]);
  });

  it('[RC-24] a resolved rule that the tool config lacks is named with its row and tool (invalid)', () => {
    const expected = { alpha: 'error', beta: ['warn', { max: 1 }] };
    expect(
      missingRules('eslint', 'src/a.ts', expected, { beta: ['warn', { max: 1 }] }),
    ).toStrictEqual(['row alpha is missing in eslint for src/a.ts']);
    expect(missingRules('oxlint', 'a.ts', { alpha: 'error' }, {})).toStrictEqual([
      'row alpha is missing in oxlint for a.ts',
    ]);
  });

  it('[RC-25] a rule at another level is named with its row, both levels and the tool (invalid)', () => {
    expect(missingRules('eslint', 'a.ts', { alpha: 'error' }, { alpha: 'warn' })).toStrictEqual([
      'row alpha is warn in eslint for a.ts, the generator says error',
    ]);
    expect(missingRules('eslint', 'a.ts', { alpha: ['error', {}] }, { alpha: 1 })).toStrictEqual([
      'row alpha is warn in eslint for a.ts, the generator says error',
    ]);
  });

  it('[RC-26] a rule resolved to off, a rule only the tool has and another option list are accepted', () => {
    expect(missingRules('eslint', 'a.ts', { alpha: 'off' }, {})).toStrictEqual([]);
    expect(
      missingRules('eslint', 'a.ts', { alpha: 'error' }, { alpha: 'error', tool: 'error' }),
    ).toStrictEqual([]);
    expect(
      missingRules(
        'eslint',
        'a.ts',
        { alpha: ['error', { x: 1 }] },
        { alpha: ['error', { x: 2 }] },
      ),
    ).toStrictEqual([]);
    expect(missingRules('eslint', 'a.ts', {}, {})).toStrictEqual([]);
  });

  it('[RC-27] [regression] the sample files cover every pattern once, and each host resolves rules for them (exceptional)', () => {
    const blocks = [
      { rules: { alpha: 'error' } },
      { files: ['packages/*/src/**/*.ts', 'tools/**'] },
      { files: ['**/test/**', 'packages/*/src/**/*.ts', 'x.spec.ts'] },
    ];
    const samples = sampleFilesOf(blocks);
    expect(samples).toStrictEqual([
      'a.ts',
      'packages/a/src/a/a.ts',
      'tools/a.ts',
      'a/test/a.ts',
      'x.spec.ts',
    ]);
    expect(sampleFilesOf([])).toStrictEqual(['a.ts']);
    for (const pattern of [
      'packages/*/src/**/*.ts',
      'tools/**',
      '**/test/**',
      'x.spec.ts',
      '**/*.spec.ts',
    ]) {
      expect({
        pattern,
        applies: appliesTo({ files: [pattern] }, sampleFileOf(pattern)),
      }).toStrictEqual({
        pattern,
        applies: true,
      });
    }
    for (const host of HOST_NAMES) {
      const hostBlocks = rootBlocks(host);
      const resolved = sampleFilesOf(hostBlocks).flatMap((file) =>
        Object.keys(rulesFromBlocks(hostBlocks, file)),
      );
      expect({ host, resolved: resolved.length > 0 }).toStrictEqual({ host, resolved: true });
    }
  });

  it('[RC-28] the fixed baseline file does not exist (invalid)', () => {
    expect(existsSync(BASELINE_FILE)).toBe(false);
  });

  it('[RC-21] a changed rule level or option changes the digest, and the order of the rules does not', () => {
    const base = fingerprint({ alpha: 'error', beta: ['warn', { max: 8 }] });
    expect(fingerprint({ beta: ['warn', { max: 8 }], alpha: 'error' })).toStrictEqual(base);
    expect(fingerprint({ alpha: 'warn', beta: ['warn', { max: 8 }] }).digest).not.toBe(base.digest);
    expect(fingerprint({ alpha: 'error', beta: ['warn', { max: 9 }] }).digest).not.toBe(
      base.digest,
    );
    expect(fingerprint({ alpha: 'error', beta: ['warn', { max: 8 }], gamma: 'off' })).toStrictEqual(
      base,
    );
    expect(base.count).toBe(2);
  });

  it('[RC-21] levels written as words, numbers and oxlint words mean the same', () => {
    expect(normalizeEntry(2)).toBe('error');
    expect(normalizeEntry('deny')).toBe('error');
    expect(normalizeEntry([1, { x: 1 }])).toStrictEqual(['warn', { x: 1 }]);
    expect(normalizeEntry(0)).toBeUndefined();
    expect(normalizeEntry('allow')).toBeUndefined();
    expect(normalizeEntry('verbose')).toBeUndefined();
  });

  it('[RC-22] a file that no block names gets only the rules of the blocks without files', () => {
    const blocks = [
      { rules: { alpha: 'error' } },
      { files: ['src/**/*.ts'], rules: { beta: 'error' } },
      { files: ['docs/**'], rules: { alpha: 'off', gamma: 'warn' } },
    ];
    expect(rulesFromBlocks(blocks, 'tools/a.ts')).toStrictEqual({ alpha: 'error' });
    expect(rulesFromBlocks(blocks, 'src/a.ts')).toStrictEqual({ alpha: 'error', beta: 'error' });
    expect(rulesFromBlocks(blocks, 'docs/a.ts')).toStrictEqual({ gamma: 'warn' });
    expect(rulesFromBlocks([], 'src/a.ts')).toStrictEqual({});
  });
});
