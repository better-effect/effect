import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { checkScript, readRepoFile } from './support/ci-workflow-test-support.ts';

const MANIFEST_ONLY_EXPORTS = { './package.json': './package.json' };
const DEPENDENCY_KINDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
]);
const OTHER_TEST_RUNNERS = Object.freeze([
  '@jest/core',
  '@playwright/test',
  'ava',
  'jasmine',
  'jest',
  'mocha',
  'tap',
  'uvu',
  'vitest',
]);

function otherTestRunners(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  return DEPENDENCY_KINDS.flatMap((kind) => {
    const dependencies = manifest[kind];
    return isRecord(dependencies) ? Object.keys(dependencies) : [];
  }).filter((name) => OTHER_TEST_RUNNERS.includes(name));
}

function readRepoJSON(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readRepoFile(file));
  if (!isRecord(parsed)) assert.fail(`${file} is not a JSON object`);
  return parsed;
}

describe('docs CI repository wiring', () => {
  it('[DOCI-01] acceptance DC-01: docs-ci runs the pin check and depends on the recipe and sql-pg tests without caching', () => {
    expect(readRepoJSON('tools/project.json')).toMatchObject({
      targets: {
        'docs-ci': {
          cache: false,
          dependsOn: ['doc-samples', { projects: ['recipes', 'sql-pg'], target: 'test' }],
          executor: 'nx:run-commands',
          options: { command: 'nx run tools-docs-ci-pins:run' },
        },
      },
    });
    expect(readRepoJSON('packages/tools/docs-ci-pins/project.json')).toMatchObject({
      name: 'tools-docs-ci-pins',
      targets: {
        run: {
          cache: false,
          executor: 'nx:run-commands',
          options: {
            command:
              'node --conditions=@better-effect/source packages/tools/docs-ci-pins/src/main.ts packages/recipes',
            cwd: '{workspaceRoot}',
          },
        },
      },
    });
  });

  it('[DOCI-02] acceptance DC-02: docs-ci runs the existing doc-samples target', () => {
    const project = readRepoFile('tools/project.json');
    const targetStart = project.indexOf('"docs-ci": {');
    const targetEnd = project.indexOf('\n    },', targetStart);
    const target = project.slice(targetStart, targetEnd);
    expect(target).toContain('"doc-samples"');
  });

  it('[DOCI-06] [regression] acceptance DC-06: the recipes package is private and its test target uses Rstest with the empty case enabled', () => {
    const manifest = readRepoJSON('packages/recipes/package.json');
    expect(manifest).toMatchObject({ private: true });
    expect(manifest['exports']).toStrictEqual(MANIFEST_ONLY_EXPORTS);
    expect(manifest['main']).toBeUndefined();
    expect(manifest['bin']).toBeUndefined();
    expect(otherTestRunners(manifest)).toStrictEqual([]);
    expect(readRepoJSON('packages/recipes/project.json')).toMatchObject({
      name: 'recipes',
      targets: {
        test: {
          executor: 'nx:run-commands',
          options: { command: 'rstest run', cwd: '{projectRoot}' },
        },
      },
    });
    expect(readRepoFile('packages/recipes/rstest.config.ts')).toContain('passWithNoTests: true');
  });

  it('[DOCI-3620-3] [regression] another test runner in any dependency kind is named, and a name that only holds a runner name is not', () => {
    for (const kind of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ] as const) {
      expect(otherTestRunners({ [kind]: { zod: '4.1.0', vitest: '4.0.0' } })).toStrictEqual([
        'vitest',
      ]);
    }
    expect(
      otherTestRunners({ devDependencies: { '@rstest/core': '0.5.0', 'jest-diff': '30.0.0' } }),
    ).toStrictEqual([]);
  });

  it('[DOCI-07] acceptance DC-07: the private recipes package adds no public entry points', () => {
    const manifest = readRepoJSON('packages/recipes/package.json');
    expect(manifest).toMatchObject({ private: true });
    expect(manifest['exports']).toStrictEqual(MANIFEST_ONLY_EXPORTS);
    expect(manifest['main']).toBeUndefined();
    expect(manifest['bin']).toBeUndefined();
  });

  it('[DOCI-08] acceptance DC-08: the root check and pull request workflow run docs-ci', () => {
    const checkTargets = (/nx run-many -t ([^ ]+)/.exec(checkScript())?.[1] ?? '').split(',');
    expect(checkTargets).toContain('docs-ci');

    const workflow = readRepoFile('.github/workflows/ci.yml');
    const stepName = '      - name: DocsCI (pnpm nx run-many -t docs-ci -p tools)';
    expect(workflow).toContain(stepName);
    const stepStart = workflow.indexOf(stepName);
    const stepEnd = workflow.indexOf('\n      - ', stepStart + stepName.length);
    const step = workflow.slice(stepStart, stepEnd === -1 ? undefined : stepEnd);
    expect(step).toContain('run: pnpm nx run-many -t docs-ci -p tools');
    expect(step).not.toContain('continue-on-error');
    expect(step).not.toMatch(/\n\s+if:/);
  });
});
