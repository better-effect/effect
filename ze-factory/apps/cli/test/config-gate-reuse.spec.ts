import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { gateReuseIn } from '../src/cli-config-gate-reuse.ts';
import { decodeConfig } from '../src/cli-config.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');

function reuseOf(value: unknown): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), gateReuse: value }));
  return found.kind === 'ok' ? found.value.gateReuse : found.error.message;
}

function repositoryIgnores(unit: string): (file: string) => boolean {
  const found = decodeConfig(readFileSync(REPOSITORY, 'utf8'));
  const patterns = found.kind === 'ok' ? (found.value.gateReuse?.ignores[unit] ?? []) : [];
  return (file) => patterns.some((pattern) => new RegExp(pattern, 'u').test(file));
}

describe('config key gateReuse: unit tests generated from this BDD description: Given the text of a config file with or without the key gateReuse, When the start decodes the config, Then a missing key leaves the field out and an empty section gives the key head with no ignored file (CGRU-01), the key and the patterns are kept as written (CGRU-02), a wrong section, key, gate name or pattern is refused and named (CGRU-03, CGRU-04), and the repository config keys by content and ignores no source file that a gate reads (CGRU-05)', () => {
  it('[CGRU-01] a config with no gateReuse has no field, and an empty section gives the default (valid)', () => {
    const found = decodeConfig(JSON.stringify(sampleConfig()));
    expect(found.kind === 'ok' ? found.value.gateReuse : 'refused').toBeUndefined();
    expect(reuseOf({})).toStrictEqual({ key: 'head', ignores: {} });
    expect(gateReuseIn({}, [])).toStrictEqual({});
  });

  it('[CGRU-02] each key and the patterns are kept as written (valid)', () => {
    for (const key of ['inputs', 'head', 'off']) {
      const value = { key, ignores: { vocabulary: ['^docs/'] } };
      expect(reuseOf(value)).toStrictEqual(value);
    }
  });

  it('[CGRU-03] a section that is no object and an unknown key are refused (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(reuseOf(value)).toBe('the config file has no valid gateReuse');
    }
    for (const key of ['tree', 1, null]) {
      expect(reuseOf({ key })).toBe('the config file has no valid gateReuse.key');
    }
  });

  it('[CGRU-04] a list of no object, a gate that reads the commits, and a pattern that does not compile are refused (exceptional)', () => {
    expect(reuseOf({ ignores: [] })).toBe('the config file has no valid gateReuse.ignores');
    for (const [unit, patterns] of [
      ['preflight', ['^docs/']],
      ['vocabulary', ['(']],
      ['vocabulary', ['']],
      ['vocabulary', '^docs/'],
    ] as const) {
      expect(reuseOf({ ignores: { [unit]: patterns } })).toBe(
        `the config file has no valid gateReuse.ignores.${unit}`,
      );
    }
  });

  it('[CGRU-05] the repository config keys by content; no gate ignores the source of a package, a manifest or the tools (valid, invalid)', () => {
    const found = decodeConfig(readFileSync(REPOSITORY, 'utf8'));
    expect(found.kind === 'ok' ? found.value.gateReuse?.key : undefined).toBe('inputs');
    for (const unit of [
      'clean-room',
      'vocabulary',
      'lint-types-affected',
      'red-lint-types',
      'api-report',
    ]) {
      const ignored = repositoryIgnores(unit);
      for (const file of [
        'packages/kernel/src/op.ts',
        'packages/test/src/expect.ts',
        'packages/kernel/package.json',
        'ze-factory/domain/gates/package.json',
        'tools/project.json',
        '.jscpd.json',
      ]) {
        expect([unit, file, ignored(file)]).toStrictEqual([unit, file, false]);
      }
      expect(ignored('ai-sdlc/README.md')).toBe(true);
    }
    expect(repositoryIgnores('api-report')('packages/kernel/etc/kernel.api.md')).toBe(false);
    expect(repositoryIgnores('vocabulary')('packages/kernel/etc/kernel.api.md')).toBe(true);
    expect(repositoryIgnores('clean-room')('ze-factory/domain/gates/src/gates.ts')).toBe(false);
  });

  it('[CGRU-06] the clean-room gate reads the doc pages and the API reports of a package (valid)', () => {
    const ignored = repositoryIgnores('clean-room');
    const files = [
      'packages/test/docs/fake-clock.md',
      'packages/kernel/etc/kernel.api.md',
      'docs/naming/vocabulary-table.md',
    ];
    expect(files.filter((file) => ignored(file))).toStrictEqual([
      'docs/naming/vocabulary-table.md',
    ]);
  });
});
