import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../../../../lint/src/catalogue.ts';
import { BORROWED_ROWS } from '../../../../../tools/config/lint/borrowed.ts';
import { settingsOf } from '../support/repo-lint.ts';
import { borrowedRuleId } from '../../../../lint/src/repo/host-ids.ts';
import {
  REPO_SCOPES,
  renderOxlintrc,
  repoGateBlocks as gateBlocks,
  repoRootBlocks as rootBlocks,
} from './repo-scopes.ts';
import { sameFiles } from '../../../../lint/src/repo/rule-blocks.ts';
import { PLUGIN_PREFIX, rowOf } from '@better-effect/lint';
import { publicExportsOf } from '../../../../../tools/scripts/changed-lint-public.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const NO_COMMENTS = 'no-comments';
const SOURCE_GLOB = 'packages/*/src/**/*.ts';
const SCOPES_WITH_NO_ERROR: readonly string[] = ['test', 'tools', 'ts'];
const KNOWN_HOSTS = ['eslint', 'oxlint'] as const;
const OXC_RULES = [
  'oxc/no-accumulating-spread',
  'oxc/bad-array-method-on-arguments',
  'oxc/bad-char-at-comparison',
  'oxc/bad-comparison-sequence',
  'oxc/bad-match-all-arg',
  'oxc/bad-min-max-func',
  'oxc/bad-object-literal-comparison',
  'oxc/bad-replace-all-arg',
  'oxc/const-comparisons',
  'oxc/double-comparisons',
  'oxc/erasing-op',
  'oxc/missing-throw',
  'oxc/number-arg-out-of-range',
  'oxc/only-used-in-recursion',
  'oxc/uninvoked-array-callback',
] as const;
const OXLINT_BORROWED = new Set([
  ...OXC_RULES,
  'import/no-cycle',
  'import/default',
  'import/namespace',
  'unicorn/no-thenable',
  'unicorn/no-abusive-eslint-disable',
  'local/no-guard-copy',
  'local/no-file-wide-disable',
  'local/exact-message-assertion',
]);
const REMOVED_BORROWED = [
  'local/no-export-all',
  'import/no-namespace',
  'import/consistent-type-specifier-style',
  'no-unused-vars',
  'no-unused-expressions',
  'no-dupe-class-members',
] as const;
const RENAMED_ESLINT_IDS = new Set([
  'consistent-type-imports',
  'consistent-type-assertions',
  'no-namespace',
  'no-floating-promises',
  'no-misused-promises',
  'naming-convention',
]);

const entries = [
  ...CATALOGUE.map((row) => ({ ...row, internal: settingsOf(row) })),
  ...BORROWED_ROWS,
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hostNames = (value: unknown): readonly string[] => {
  if (typeof value === 'string') return [value];
  return Array.isArray(value)
    ? value.filter((host): host is string => typeof host === 'string')
    : [];
};

const moduleGraphUsesTypedKit = (file: string, visited = new Set<string>()): boolean => {
  const absolute = path.resolve(ROOT, file);
  if (visited.has(absolute)) return false;
  visited.add(absolute);
  const source = readFileSync(absolute, 'utf8');
  if (/from ['"](?:\.\.\/)+kit\/typed\.ts['"]/.test(source)) return true;
  const imports = [...source.matchAll(/from ['"](\.[^'"]+)['"]/g)].flatMap((match) =>
    typeof match[1] === 'string' ? [match[1]] : [],
  );
  return imports.some((specifier) => {
    const target = path.resolve(path.dirname(absolute), specifier);
    const candidate = target.endsWith('.ts') ? target : `${target}.ts`;
    return moduleGraphUsesTypedKit(path.relative(ROOT, candidate), visited);
  });
};

const ruleNames = (blocks: readonly { readonly rules: Readonly<Record<string, unknown>> }[]) =>
  new Set(blocks.flatMap((block) => Object.keys(block.rules)));

describe('repository lint rule hosts', () => {
  it('[RH-01] each catalogue row names one known tool; an L3 row names none', () => {
    const invalid = entries.filter((row) => {
      const hosts = hostNames(row.host);
      if ('engine' in row && row.engine === 'L3') return hosts.length !== 0;
      return hosts.length !== 1 || !KNOWN_HOSTS.some((host) => host === hosts[0]);
    });
    expect(invalid.map((row) => row.id)).toEqual([]);
  });

  it('[RH-02] each repository rule goes to the tool named by its type needs', () => {
    const rows = CATALOGUE.filter(
      (row) => row.kind !== 'borrowed' && row.status === 'built' && row.engine !== 'L3',
    );
    const mismatches = rows.filter((row) => {
      const typed =
        row.needs === 'types' || moduleGraphUsesTypedKit(`packages/lint/src/rules/${row.id}.ts`);
      return hostNames(row.host).join(',') !== (typed ? 'eslint' : 'oxlint');
    });
    expect(mismatches.map((row) => row.id)).toEqual([]);
  });

  it('[RH-03] borrowed rules go to ESLint except the rules reserved for oxlint', () => {
    const mismatches = BORROWED_ROWS.filter((row) => {
      const expected = OXLINT_BORROWED.has(row.id) ? 'oxlint' : 'eslint';
      return hostNames(row.host).join(',') !== expected;
    });
    expect(mismatches.map((row) => row.id)).toEqual([]);
    expect(
      BORROWED_ROWS.filter((row) => REMOVED_BORROWED.some((id) => id === row.id)).map(
        (row) => row.id,
      ),
    ).toEqual([]);
    const silent = BORROWED_ROWS.filter(
      (row) =>
        row.enabledBy?.startsWith('typescript-eslint/') !== true && row.internal.length === 0,
    );
    expect(silent.map((row) => row.id)).toEqual([]);
  });

  it('[RH-04] no root rule runs in both tools', () => {
    const eslint = ruleNames(rootBlocks('eslint'));
    const oxlint = ruleNames(rootBlocks('oxlint'));
    expect([...eslint].filter((id) => oxlint.has(id))).toEqual([]);
  });

  it('[RH-05] the generated oxlint config loads the plugin without a preset', () => {
    const config: unknown = JSON.parse(renderOxlintrc());
    const record = isRecord(config) ? config : {};
    const rules = isRecord(record['rules']) ? record['rules'] : {};
    const overrides = Array.isArray(record['overrides']) ? record['overrides'] : [];
    const jsPlugins = Array.isArray(record['jsPlugins']) ? record['jsPlugins'] : [];
    const blocks = rootBlocks('oxlint');
    const expectedRules = Object.fromEntries(
      blocks
        .filter(({ files }) => files === undefined || sameFiles(files, REPO_SCOPES.ts))
        .flatMap(({ rules: blockRules }) => Object.entries(blockRules)),
    );
    const expectedOverrides = blocks
      .filter(({ files }) => files !== undefined && !sameFiles(files, REPO_SCOPES.ts))
      .map(({ files, rules: blockRules }) => ({ files, rules: blockRules }));
    expect({
      correctness: isRecord(record['categories']) ? record['categories']['correctness'] : undefined,
      extends: record['extends'],
      plugin: jsPlugins.some(
        (plugin) =>
          isRecord(plugin) &&
          plugin['name'] === '@better-effect' &&
          plugin['specifier'] === '@better-effect/lint',
      ),
    }).toEqual({ correctness: 'off', extends: undefined, plugin: true });
    expect(rules).toStrictEqual(expectedRules);
    expect(overrides).toStrictEqual(expectedOverrides);
  });

  it('[RH-16] the generated config makes no-comments an error on the package sources, with the public exports of the repository', () => {
    const config: unknown = JSON.parse(renderOxlintrc());
    const overrides: unknown = isRecord(config) ? config['overrides'] : undefined;
    const found = (Array.isArray(overrides) ? overrides : [])
      .filter(isRecord)
      .filter((override) => sameFiles(hostNames(override['files']), [SOURCE_GLOB]))
      .map((override) => override['rules'])
      .filter(isRecord)
      .map((rules) => rules[`${PLUGIN_PREFIX}/${NO_COMMENTS}`]);
    const publicExports = publicExportsOf(ROOT);
    expect(Object.keys(publicExports).length).toBeGreaterThan(0);
    expect(found).toStrictEqual([['error', { publicExports }]]);
  });

  it('[RH-17] no-comments is a root error on the package sources only, and stays a warning for the whole repository', () => {
    const row = rowOf(NO_COMMENTS);
    const root = (row === undefined ? [] : settingsOf(row)).filter(({ gate }) => gate === 'root');
    const errors = root.filter(({ level }) => level === 'error');
    expect(errors).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: ['src'],
        options: [{ publicExports: publicExportsOf(ROOT) }],
      },
    ]);
    expect(root).toContainEqual(expect.objectContaining({ level: 'warn' }));
    expect(root.filter(({ level, files }) => level === 'warn' && files !== undefined)).toEqual([]);
    expect(
      errors
        .flatMap(({ files = [] }) => files)
        .filter((name) => SCOPES_WITH_NO_ERROR.includes(name)),
    ).toEqual([]);
  });

  it('[RH-06] [regression] the changed ESLint gate keeps every rule with a changed setting', () => {
    const changed = entries
      .filter((row) => row.internal.some((setting) => setting.gate === 'changed'))
      .map((row) => {
        if (!('kind' in row)) return borrowedRuleId('eslint', row);
        if (row.kind === 'borrowed') {
          return RENAMED_ESLINT_IDS.has(row.id)
            ? `@typescript-eslint/${row.id}`
            : borrowedRuleId('eslint', row);
        }
        return row.id.startsWith('@') ? row.id : `${PLUGIN_PREFIX}/${row.id}`;
      });
    const configured = ruleNames(gateBlocks('eslint', 'changed', []));
    expect(changed.filter((id) => !configured.has(id))).toEqual([]);
  });
});
