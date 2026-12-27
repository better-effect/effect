import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { generatorRunsForTasks, generatorRunsOf } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const REPO_CONFIG = new URL('../../../config/ze-factory.json', import.meta.url);
const GOOD = { when: '^a/', writes: 'a.json', command: ['pnpm', 'gen:a'] };

function decoded(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

describe('the generators key of the config: unit tests generated from this BDD description: Given a config with or without the key generators, When the config is decoded, Then a good list is kept and an empty list turns the step off (CGN-01), a config with no key has no generators (CGN-02), the repository config writes the API report and the doc pages of a changed package and the oxlint config (CGN-03), and a key that is no list, a bad pattern, an absolute output and an empty command are refused by their place in the list (CGN-04), each source that the generator of the oxlint config reads starts it (CGN-05), and the sources of the export pages, of the migration guide and of the rules page start their own generators (CGN-06), a list of outputs is kept (CGN-07) and a wrong one is refused (CGN-08), and two sources of one page write it once, while a page or another document writes no page (CGN-09), and the sources of the catalogue, the presets, the vocabulary table and the navigation of the site each start their own output (CGN-10)', () => {
  it('[CGN-01] a good list is kept as it is, and an empty list stays empty (valid)', () => {
    for (const generators of [[GOOD], [{ ...GOOD, repairs: '^a:b$' }], []]) {
      const found = decoded({ generators });
      expect(found.kind === 'ok' ? found.value.generators : undefined).toStrictEqual(generators);
    }
  });

  it('[CGN-02] a config with no key decodes with no generators (exceptional)', () => {
    const found = decoded({});
    expect(found.kind === 'ok' ? 'generators' in found.value : undefined).toBe(false);
  });

  it('[CGN-03] the config of the repository names the report and the doc pages of the changed package and the oxlint config (valid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const generators = found.kind === 'ok' ? (found.value.generators ?? []) : [];
    const files = ['packages/kernel/src/scope.ts', 'tools/config/lint/rule-settings.ts'];
    expect(generatorRunsOf(generators, files).map((run) => run.command.join(' '))).toStrictEqual([
      'pnpm nx run kernel:api-report-write',
      'pnpm run gen:lint-config',
      'pnpm nx run tools:doc-pages --output-style=static -- --package kernel',
      'pnpm run gen:kit-reexports',
      'pnpm nx run tools:rules-page',
    ]);
    expect(
      generatorRunsForTasks(generators, ['cli:api-report', 'cli:lint']).map((run) => run.writes),
    ).toStrictEqual(['packages/cli/etc/cli.api.md']);
  });

  it('[CGN-04] a wrong list and each wrong entry are refused and named (invalid)', () => {
    const bad: readonly [unknown, string][] = [
      ['x', 'generators'],
      [[GOOD, { ...GOOD, when: '(' }], 'generators.1'],
      [[{ ...GOOD, writes: '/etc/x' }], 'generators.0'],
      [[{ ...GOOD, command: [] }], 'generators.0'],
      [[{ ...GOOD, repairs: '(' }], 'generators.0'],
      [[3], 'generators.0'],
    ];
    for (const [generators, name] of bad) {
      const found = decoded({ generators });
      expect(found.kind === 'failure' ? found.error.message : 'ok').toContain(name);
    }
  });

  it('[CGN-05] the rules, the generator, the workspace file, a manifest and a public entry each start the oxlint config, and a source that it does not read starts nothing (valid, invalid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const generators = found.kind === 'ok' ? (found.value.generators ?? []) : [];
    const starts = (file: string): boolean =>
      generatorRunsOf(generators, [file]).some((run) => run.writes === '.oxlintrc.json');
    const read = [
      'tools/config/lint/scopes.ts',
      'packages/lint/src/lint.plugin.ts',
      'packages/tools/lint-config/src/discover.ts',
      'tools/any-folder/changed-lint-public.ts',
      'pnpm-workspace.yaml',
      'packages/tools/new-tool/package.json',
      'ze-factory/domain/new-domain/package.json',
      'packages/kernel/src/index.ts',
      'packages/kernel/src/internal/index.ts',
    ];
    expect(read.filter((file) => !starts(file))).toStrictEqual([]);
    const other = [
      'packages/kernel/src/scope.ts',
      'packages/tools/lint-config/test/run.spec.ts',
      'packages/tools/pnpm-workspace.yaml',
      'package.json',
    ];
    expect(other.filter(starts)).toStrictEqual([]);
  });

  it('[CGN-06] the sources of the export pages, of the migration guide and of the rules page each start their own generators, and another source starts none of the three (valid, invalid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const generators = found.kind === 'ok' ? (found.value.generators ?? []) : [];
    const pages = 'pnpm nx run tools:export-migration';
    const guide = 'pnpm nx run tools:migration-guide';
    const rules = 'pnpm nx run tools:rules-page';
    const started = (file: string): readonly string[] =>
      generatorRunsOf(generators, [file])
        .map((run) => run.command.join(' '))
        .filter((command) => [pages, guide, rules].includes(command));
    const expected: readonly [string, readonly string[]][] = [
      ['docs/conversion/a.md', [pages]],
      ['packages/lint/src/mapping/effect.ts', [pages, guide, rules]],
      ['packages/lint/src/rules/a.ts', [guide, rules]],
      ['docs/architecture/arc42/effect-deviations.md', [guide]],
      ['tools/config/lint/index.ts', [rules]],
      ['packages/tools/lint-config/src/discover.ts', [rules]],
      ['packages/kernel/src/scope.ts', []],
      ['packages/lint/test/a.spec.ts', []],
    ];
    expect(expected.map(([file]) => [file, started(file)])).toStrictEqual(expected);
  });

  it('[CGN-07] an entry that writes a list of outputs is kept as it is (valid)', () => {
    const generators = [{ ...GOOD, writes: ['a.json', 'a/'] }];
    const found = decoded({ generators });
    expect(found.kind === 'ok' ? found.value.generators : undefined).toStrictEqual(generators);
  });

  it('[CGN-08] [regression] an empty list of outputs and a list with an absolute path are refused by their place (invalid)', () => {
    for (const writes of [[], ['a.json', '/etc/x']]) {
      const found = decoded({ generators: [GOOD, { ...GOOD, writes }] });
      expect(found.kind === 'failure' ? found.error.message : 'ok').toContain('generators.1');
    }
  });

  it('[CGN-09] two sources of one page write it once, and a generated page or another document writes no page (valid, invalid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const generators = found.kind === 'ok' ? (found.value.generators ?? []) : [];
    const pagesOf = (...files: readonly string[]): readonly string[] =>
      generatorRunsOf(generators, files)
        .flatMap((run) => run.writes)
        .filter((writes) => writes.startsWith('docs/'));
    expect(pagesOf('packages/lint/src/mapping.ts', 'packages/lint/src/types.ts')).toStrictEqual([
      'docs/migration/exports/',
      'docs/migration/effect-to-better-effect.md',
      'docs/agent-guide/llms-migration.txt',
      'docs/rules/lint-rules.md',
    ]);
    expect(pagesOf('docs/rules/lint-rules.md', 'docs/architecture/arc42/index.md')).toStrictEqual(
      [],
    );
  });

  it('[CGN-10] the catalogue, the presets, the vocabulary table and the navigation of the site are written after a change of their sources, the catalogue before the presets, and another file writes none of them (valid, invalid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    const generators = found.kind === 'ok' ? (found.value.generators ?? []) : [];
    const own = [
      'packages/lint/src/catalogue/generated.ts',
      'packages/lint/presets/',
      'docs/naming/vocabulary-table.md',
      'docs/site/nav/',
    ];
    const writtenOf = (file: string): readonly string[] =>
      generatorRunsOf(generators, [file])
        .flatMap((run) => run.writes)
        .filter((writes) => own.includes(writes));
    const [catalogue, presets, vocabulary, nav] = own;
    expect(writtenOf('packages/lint/src/rules/a-rule/row.ts')).toStrictEqual([catalogue, presets]);
    expect(writtenOf('packages/lint/src/catalogue/rows.ts')).toStrictEqual([catalogue, presets]);
    expect(writtenOf('packages/lint/src/rules/a-rule/rule.ts')).toStrictEqual([presets]);
    expect(writtenOf('any/folder/vocabulary.json')).toStrictEqual([vocabulary]);
    expect(writtenOf('docs/conversion/P04-site-pages.md')).toStrictEqual([nav]);
    expect(writtenOf('docs/site/nav-order.json')).toStrictEqual([nav]);
    for (const file of [
      'docs/conversion/C05-atom-01.md',
      'docs/site/nav/site.json',
      'packages/lint/test/presets.spec.ts',
      'packages/kernel/src/scope.ts',
      'any/folder/my-vocabulary.json',
    ]) {
      expect(writtenOf(file)).toStrictEqual([]);
    }
  });
});
