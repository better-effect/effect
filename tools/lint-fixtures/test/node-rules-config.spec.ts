import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { isRecord } from '@better-effect/kernel/guards';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

const NODE_PLUGIN = 'node';
const NODE_RULES: readonly string[] = [
  'node/no-process-exit',
  'node/no-deprecated-api',
  'node/no-unsupported-features/node-builtins',
  'node/no-unsupported-features/es-builtins',
  'node/no-unsupported-features/es-syntax',
];
const CLI_PACKAGE = 'cli';
const CLI_FLOOR = '>=24.8.0';
const DEFAULT_FLOOR = '>=24';
const PACKAGES: readonly string[] = [
  'cache',
  'cli',
  'config',
  'core',
  'kernel',
  'kit',
  'lint',
  'recipes',
  'schedule',
  'schema',
  'sql-pg',
  'sync',
  'test',
  'wire',
];

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const parseText = async (file: string, what: string): Promise<unknown> => {
  const parsed = await parseJson(readFileSync(path.join(repoRoot, file), 'utf8'), what);
  return parsed.kind === 'ok' ? parsed.value : undefined;
};

const loadEslintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'eslint.config.ts')).href);
  return asList(isRecord(loaded) ? loaded['default'] : undefined).filter(isRecord);
};

const blocksSetting = (
  blocks: readonly Record<string, unknown>[],
  rule: string,
): Record<string, unknown>[] => blocks.filter((block) => rule in rulesOf(block));

const isNodeRuleId = (id: string): boolean => id.startsWith('node/');

const packageNames = (): readonly string[] =>
  readdirSync(path.join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(path.join(repoRoot, 'packages', name, 'package.json')));

const nodeFloorOf = async (name: string): Promise<unknown> => {
  const manifest = await parseText(`packages/${name}/package.json`, `${name} package.json`);
  const engines = isRecord(manifest) ? manifest['engines'] : undefined;
  return isRecord(engines) ? engines['node'] : undefined;
};

describe('node rules in the root configs', () => {
  it('[ND-01] the eslint config declares the node plugin and holds the five node rules at error with no options', async () => {
    const blocks = await loadEslintBlocks();
    const declaring = blocks.filter((block) => {
      const plugins = block['plugins'];
      return isRecord(plugins) && NODE_PLUGIN in plugins;
    });
    expect(declaring.length).toBeGreaterThan(0);
    expect(declaring.map((block) => block['files'])).toStrictEqual([['**/*.ts']]);
    for (const rule of NODE_RULES) {
      const holders = blocksSetting(blocks, rule);
      expect({ rule, holders: holders.length }).toStrictEqual({ rule, holders: 1 });
      expect({ rule, value: rulesOf(holders[0] ?? {})[rule] }).toStrictEqual({
        rule,
        value: 'error',
      });
    }
  });

  it('[ND-02] [regression] no eslint block turns one of the five node rules off, sets a version or lists ignores', async () => {
    const blocks = await loadEslintBlocks();
    const offenders = blocks.flatMap((block) =>
      Object.entries(rulesOf(block))
        .filter(([id, value]) => NODE_RULES.includes(id) && value !== 'error')
        .map(([id]) => id),
    );
    expect(offenders).toStrictEqual([]);
    const nodeRulesInExceptionBlocks = blocks
      .filter((block) => 'files' in block && block['files'] !== undefined)
      .filter((block) => NODE_RULES.some((rule) => rule in rulesOf(block)))
      .filter((block) => asList(block['files']).some((entry) => entry !== '**/*.ts'));
    expect(nodeRulesInExceptionBlocks).toStrictEqual([]);
  });

  it('[ND-03] [regression] the oxlint config enables no node rule and no node plugin', async () => {
    const config = await parseText('.oxlintrc.json', 'oxlint config');
    const top = isRecord(config) ? config : {};
    const overrides = asList(top['overrides']).filter(isRecord);
    const everyRule = [top, ...overrides].flatMap((block) => Object.keys(rulesOf(block)));
    expect(everyRule.length).toBeGreaterThan(0);
    expect(everyRule.filter(isNodeRuleId)).toStrictEqual([]);
    const plugins = [top, ...overrides].flatMap((block) => asList(block['plugins']));
    expect(plugins).not.toContain(NODE_PLUGIN);
  });

  it('[ND-04] the CLI states the Node 24.8 floor and every other package keeps Node 24', async () => {
    const names = packageNames();
    expect(names).toContain(CLI_PACKAGE);
    expect(names.toSorted()).toStrictEqual(PACKAGES);
    const floors = await Promise.all(
      names.map(async (name) => ({ name, node: await nodeFloorOf(name) })),
    );
    expect(floors.map((entry) => entry.name).toSorted()).toStrictEqual(names.toSorted());
    for (const { name, node } of floors) {
      expect({ name, node }).toStrictEqual({
        name,
        node: name === CLI_PACKAGE ? CLI_FLOOR : DEFAULT_FLOOR,
      });
    }
  });
});
