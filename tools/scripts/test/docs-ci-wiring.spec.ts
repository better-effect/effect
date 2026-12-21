import { describe, expect, it } from '@rstest/core';
import { readRepo, readRepoJSON } from './support/no-stubs-fixtures.ts';

describe('docs CI repository wiring', () => {
  it('[DC-01] docs-ci runs the pin check and depends on recipe tests without caching', () => {
    const project = readRepoJSON('tools/project.json');
    expect(project).toMatchObject({
      targets: {
        'docs-ci': {
          cache: false,
          dependsOn: ['doc-samples', { projects: ['recipes'], target: 'test' }],
          executor: 'nx:run-commands',
          options: {
            command: 'node --conditions=@better-effect/source tools/scripts/docs-ci-pins.ts',
          },
        },
      },
    });
  });

  it('[DC-02] docs-ci runs the existing doc-samples target', () => {
    const project = readRepo('tools/project.json');
    const targetStart = project.indexOf('"docs-ci": {');
    const targetEnd = project.indexOf('\n    },', targetStart);
    const target = project.slice(targetStart, targetEnd);
    expect(target).toContain('"doc-samples"');
  });

  it('[DC-06] the recipes package is private and its test target uses Rstest with the empty case enabled', () => {
    const manifestText = readRepo('packages/recipes/package.json');
    const manifest = readRepoJSON('packages/recipes/package.json');
    expect(manifest).toMatchObject({ private: true });
    expect(manifest['exports']).toBeUndefined();
    expect(manifest['main']).toBeUndefined();
    expect(manifest['bin']).toBeUndefined();
    expect(manifestText).not.toContain('jest');
    const project = readRepo('packages/recipes/project.json');
    expect(project).toContain('"test"');
    expect(project).toContain('"command": "rstest run"');
    expect(readRepo('packages/recipes/rstest.config.ts')).toContain('passWithNoTests: true');
  });

  it('[DC-07] the private recipes package adds no public entry points', () => {
    const manifest = readRepoJSON('packages/recipes/package.json');
    expect(manifest).toMatchObject({ private: true });
    expect(manifest['exports']).toBeUndefined();
    expect(manifest['main']).toBeUndefined();
    expect(manifest['bin']).toBeUndefined();
  });

  it('[DC-08] the root check and pull request workflow run docs-ci', () => {
    expect(readRepo('package.json')).toContain('docs-ci');
    const workflow = readRepo('.github/workflows/ci.yml');
    expect(workflow).toContain('DocsCI (pnpm nx run-many -t docs-ci -p tools)');
    expect(workflow).toContain('run: pnpm nx run-many -t docs-ci -p tools');
  });
});
