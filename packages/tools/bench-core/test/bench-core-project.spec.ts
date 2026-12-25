import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const root = path.resolve(import.meta.dirname, '../../../..');

async function json(relative: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(root, relative), 'utf8'));
}

function field(object: unknown, key: string): unknown {
  return typeof object === 'object' && object !== null ? Reflect.get(object, key) : undefined;
}

describe('bench-core repository wiring', () => {
  it('[BB-13] wires a private benchmark project outside the default check gate', async () => {
    const project = await json('packages/tools/bench-core/project.json');
    const manifest = await json('packages/tools/bench-core/package.json');
    const rootPackage = await json('package.json');
    const rootTsconfig = await json('tsconfig.json');
    const packageTsconfig = await json('packages/tools/bench-core/tsconfig.json');
    const workspace = await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
    expect(field(project, 'name')).toBe('bench-core');
    expect(field(project, 'tags')).toEqual(['scope:tooling']);
    expect(field(field(project, 'targets'), 'bench')).toMatchObject({
      executor: 'nx:run-commands',
      cache: false,
      dependsOn: ['^build'],
      options: {
        command: 'node packages/tools/bench-core/src/main.ts',
        cwd: '{workspaceRoot}',
      },
    });
    expect(manifest).toMatchObject({
      name: '@better-effect/tools-bench-core',
      private: true,
    });
    expect(field(manifest, 'dependencies')).toMatchObject({
      '@better-effect/core': 'workspace:*',
      '@better-effect/kernel': 'workspace:*',
      tinybench: 'catalog:',
    });
    expect(/^\s+tinybench:\s*(\S+)$/m.exec(workspace)?.[1]).toBe('6.2.5');
    expect(field(field(rootPackage, 'devDependencies'), 'tinybench')).toBeUndefined();
    expect(field(field(rootPackage, 'scripts'), 'check')).not.toContain('bench-core:bench');
    expect(field(rootTsconfig, 'references')).toEqual([]);
    expect(field(packageTsconfig, 'references')).toEqual([
      { path: './tsconfig.lib.json' },
      { path: './tsconfig.spec.json' },
    ]);
  });

  it('[BB-14] [regression] runs the five specs in the test target of the package', async () => {
    const project = await json('packages/tools/bench-core/project.json');
    expect(field(field(project, 'targets'), 'test')).toMatchObject({
      executor: 'nx:run-commands',
      options: { command: 'rstest run', cwd: '{projectRoot}' },
    });
  });
});
