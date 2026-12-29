import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import {
  checkGeneratedPaths,
  readSettings,
} from '@better-effect/tools-generated-paths/generated-paths';
import { parseGeneratedPatterns } from '@better-effect/tools-generated-paths/generated-paths-attributes';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { stepsOf, targetsOfStep, workflow } from './support/ci-workflow-test-support.ts';

const CONFIG_FILE = 'tools/config/generated-paths/generated-paths.json';
const EXPORTS = 'docs/migration/exports/**';
const REPORT = 'packages/*/etc/*.api.md';
const LOCK = '/pnpm-lock.yaml';
const KIT_SOURCE = '/packages/kit/src/**';
const REAL_PATTERNS: readonly string[] = [
  EXPORTS,
  'docs/rules/lint-rules.md',
  LOCK,
  '**/__snapshots__/**',
  KIT_SOURCE,
  '.oxlintrc.json',
  'packages/lint/src/catalogue/generated.ts',
  REPORT,
  '/tools/tsconfig.lib.json',
  '/packages/*/tsconfig.lib.json',
  'packages/*/docs/*.md',
  'docs/agent-guide/llms-migration.txt',
  'docs/site/nav/*.json',
];
const SAMPLE_PATHS: readonly string[] = [
  'docs/migration/exports/core.md',
  'pnpm-lock.yaml',
  'packages/core/test/__snapshots__/a.snap',
  'packages/kit/src/core.ts',
  '.oxlintrc.json',
  'packages/core/etc/core.api.md',
  'tools/tsconfig.lib.json',
  'packages/core/tsconfig.lib.json',
  'packages/cache/docs/memo.md',
  'docs/agent-guide/llms-migration.txt',
  'docs/site/nav/guide.json',
];

function textOf(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

function targets(file: string): Readonly<Record<string, unknown>> {
  const project: unknown = JSON.parse(textOf(REPOSITORY_ROOT, file));
  const entries = isRecord(project) ? project['targets'] : undefined;
  return isRecord(entries) ? entries : {};
}

describe('generated-paths wiring', () => {
  it('[GP-14] the real repository has no finding and every real pattern keeps its generated mark', async () => {
    const loaded = await readSettings(REPOSITORY_ROOT, CONFIG_FILE);
    expect(loaded.kind).toBe('ok');
    if (loaded.kind !== 'ok') return;
    expect(await checkGeneratedPaths(REPOSITORY_ROOT, loaded.value)).toEqual([]);
    const records = parseGeneratedPatterns(textOf(REPOSITORY_ROOT, '.gitattributes'));
    expect(records.map(({ pattern }) => pattern).toSorted()).toEqual([...REAL_PATTERNS].toSorted());
    for (const record of records) {
      expect(record.problem, record.pattern).toBeUndefined();
      expect(typeof record.generator, record.pattern).toBe('string');
      expect(typeof record.gate, record.pattern).toBe('string');
    }
    const attributes = spawnSync(
      'git',
      ['check-attr', 'linguist-generated', '--', ...SAMPLE_PATHS],
      {
        cwd: REPOSITORY_ROOT,
        encoding: 'utf8',
      },
    );
    const marked = attributes.stdout
      .split('\n')
      .filter((row) => /: linguist-generated: (?:set|true)$/.test(row));
    expect(marked).toHaveLength(SAMPLE_PATHS.length);
  });

  it('[GP-15] [regression] the check script and the CI gate step list generated-paths', () => {
    const manifest: unknown = JSON.parse(textOf(REPOSITORY_ROOT, 'package.json'));
    const scripts =
      typeof manifest === 'object' && manifest !== null && 'scripts' in manifest
        ? manifest.scripts
        : {};
    const check =
      typeof scripts === 'object' && scripts !== null && 'check' in scripts
        ? String(scripts.check)
        : '';
    expect(check.split(/[\s,]+/)).toContain('generated-paths');
    const gates = stepsOf(workflow()).filter((step) => step.name.startsWith('Repository gates'));
    expect(gates).toHaveLength(1);
    expect(gates.flatMap((step) => targetsOfStep(step))).toContain('generated-paths');
  });

  it('[GP-4074-6] both gate targets use the package with the complete repository config', () => {
    const tools = targets('tools/project.json');
    const project = targets('packages/tools/generated-paths/project.json');
    expect(tools['generated-paths']).toStrictEqual({
      cache: false,
      executor: 'nx:noop',
      dependsOn: [{ projects: ['tools-generated-paths'], target: 'run' }],
    });
    expect(tools['generated-paths-write']).toStrictEqual({
      cache: false,
      executor: 'nx:noop',
      dependsOn: [{ projects: ['tools-generated-paths'], target: 'write' }],
    });
    expect(project['run']).toStrictEqual({
      executor: 'nx:run-commands',
      cache: false,
      dependsOn: ['^build'],
      options: {
        command:
          'node packages/tools/generated-paths/src/main.ts --config tools/config/generated-paths/generated-paths.json',
        cwd: '{workspaceRoot}',
      },
    });
    expect(project['write']).toStrictEqual({
      executor: 'nx:run-commands',
      cache: false,
      dependsOn: ['^build'],
      options: {
        command:
          'node packages/tools/generated-paths/src/main.ts --config tools/config/generated-paths/generated-paths.json --write',
        cwd: '{workspaceRoot}',
      },
    });
    const test = project['test'];
    expect(isRecord(test) ? test['dependsOn'] : undefined).toStrictEqual(['^build']);
    const config: unknown = JSON.parse(textOf(REPOSITORY_ROOT, CONFIG_FILE));
    expect(config).toStrictEqual({
      attributesFile: '.gitattributes',
      formatterConfig: '.oxfmtrc.json',
      toolConfigs: [
        { file: '.jscpd.json', key: 'ignore' },
        { file: '.oxlintrc.json', key: 'ignorePatterns' },
      ],
      manifest: 'package.json',
      workspaceConfig: 'nx.json',
      projects: ['tools/project.json'],
      projectFolders: ['packages'],
      ciFiles: ['.github/workflows/ci.yml', '.github/actions/setup/action.yml'],
      writeCommand: 'pnpm nx run tools:generated-paths-write',
    });
  });
});
