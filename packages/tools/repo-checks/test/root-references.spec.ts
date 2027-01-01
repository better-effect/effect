import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecordOrArray } from '@better-effect/kernel/guards';
import {
  parseJSONObject,
  pathExists,
  readJSON,
  readText,
} from '../../../kernel/test/support/files.ts';
import { panic } from '@better-effect/kernel';
import { runNode } from '../../../kernel/test/support/node-child.ts';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..');
const NX = createRequire(path.join(REPOSITORY_ROOT, 'package.json')).resolve('nx');
const PROJECT_CONFIGS = ['tsconfig.json', 'tsconfig.lib.json', 'tsconfig.spec.json'] as const;
const ROOT_FILES = [
  'nx.json',
  'package.json',
  'tsconfig.base.json',
  'tsconfig.json',
  'pnpm-workspace.yaml',
] as const;
const TEMPORARY_ROOTS: string[] = [];

function object(value: unknown): Readonly<Record<string, unknown>> {
  if (!isRecordOrArray(value) || Array.isArray(value)) {
    return panic(new TypeError('expected a JSON object'));
  }
  return value;
}

function referencePaths(file: string): readonly string[] {
  const references = readJSON(file)['references'];
  if (!Array.isArray(references)) return panic(new TypeError('expected a references array'));
  return references
    .map((reference) => {
      const value = object(reference)['path'];
      if (typeof value !== 'string') return panic(new TypeError('expected a reference path'));
      const normalized = path.posix
        .normalize(value.replaceAll('\\', '/'))
        .replace(/\/tsconfig\.json$/u, '');
      return normalized.startsWith('.') ? normalized : `./${normalized}`;
    })
    .toSorted();
}

function workspaceProjects(): readonly string[] {
  const folder = mkdtempSync(path.join(tmpdir(), 'root-references-graph-'));
  TEMPORARY_ROOTS.push(folder);
  const graphFile = path.join(folder, 'graph.json');
  const run = runNx(REPOSITORY_ROOT, 'graph', `--file=${graphFile}`);
  expect(run.spawnError).toBeUndefined();
  expect(run.signal).toBeUndefined();
  expect(run.status).toBe(0);
  const nodes = object(object(readJSON(graphFile)['graph'])['nodes']);
  return Object.values(nodes)
    .flatMap((node) => {
      const data = object(object(node)['data']);
      const root = data['root'];
      if (typeof root !== 'string') return panic(new TypeError('expected an Nx project root'));
      if (root === '.' || !pathExists(path.join(REPOSITORY_ROOT, root, 'tsconfig.json'))) return [];
      return [`./${root.replaceAll('\\', '/')}`];
    })
    .toSorted();
}

function runNx(root: string, ...args: readonly string[]) {
  const previous = process.cwd();
  process.chdir(root);
  try {
    return runNode([NX, ...args], {
      timeoutMs: 180_000,
      env: {
        NX_DAEMON: 'false',
        NX_ISOLATE_PLUGINS: 'false',
        NX_WORKSPACE_ROOT_PATH: root,
        NX_WORKSPACE_DATA_DIRECTORY: path.join(root, '.nx/workspace-data'),
        NX_CACHE_DIRECTORY: path.join(root, '.nx/cache'),
        NX_TUI: 'false',
        FORCE_COLOR: '0',
      },
    });
  } finally {
    process.chdir(previous);
  }
}

function temporaryWorkspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'root-references-workspace-'));
  TEMPORARY_ROOTS.push(root);
  symlinkSync(path.join(REPOSITORY_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  for (const name of ROOT_FILES)
    copyFileSync(path.join(REPOSITORY_ROOT, name), path.join(root, name));
  const nx = readJSON(path.join(root, 'nx.json'));
  writeFileSync(
    path.join(root, 'nx.json'),
    `${JSON.stringify(
      {
        ...nx,
        cli: { packageManager: 'pnpm' },
      },
      null,
      2,
    )}\n`,
  );
  for (const name of ['kernel', 'sibling']) {
    const project = path.join(root, 'packages', name);
    mkdirSync(project, { recursive: true });
    writeFileSync(
      path.join(project, 'project.json'),
      `${JSON.stringify({ name, projectType: 'library' })}\n`,
    );
    for (const file of PROJECT_CONFIGS) {
      copyFileSync(path.join(REPOSITORY_ROOT, 'packages/kernel', file), path.join(project, file));
    }
  }
  return root;
}

function expectCleanLaunch(run: ReturnType<typeof runNx>): void {
  expect(run.spawnError).toBeUndefined();
  expect(run.signal).toBeUndefined();
}

function missingReferences(output: string): readonly string[] {
  return [...output.matchAll(/(?:packages|apps|ze-factory)\/[\w./-]+\/tsconfig\.json/gu)]
    .map(([reference]) => reference)
    .toSorted();
}

function sync(root: string, ...args: readonly string[]) {
  return runNx(root, args[0] === 'check' ? 'sync:check' : 'sync');
}

afterEach(() => {
  for (const folder of TEMPORARY_ROOTS.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('Nx root TypeScript references', () => {
  it('[NXREF-01] root references match all project solution configs and sync check is clean', () => {
    const projects = workspaceProjects();
    const references = referencePaths(path.join(REPOSITORY_ROOT, 'tsconfig.json'));
    expect(projects.includes('./packages/kernel')).toBe(true);
    expect(references).toStrictEqual(projects);
    const check = sync(REPOSITORY_ROOT, 'check');
    expectCleanLaunch(check);
    expect(check.status).toBe(0);
  });

  it('[NXREF-02] sync reports one missing sibling, repairs both references and then checks clean', () => {
    const root = temporaryWorkspace();
    const expected = ['./packages/kernel', './packages/sibling'];
    const rootConfig = path.join(root, 'tsconfig.json');
    const original = parseJSONObject(readText(rootConfig));
    writeFileSync(
      rootConfig,
      `${JSON.stringify(
        {
          ...original,
          references: [{ path: expected[0] }],
        },
        null,
        2,
      )}\n`,
    );
    const partial = sync(root, 'check');
    expectCleanLaunch(partial);
    expect(partial.status).toBe(1);
    expect(missingReferences(partial.stdout + partial.stderr)).toStrictEqual([
      'packages/sibling/tsconfig.json',
    ]);
    expect(referencePaths(rootConfig)).toStrictEqual([expected[0]]);
    const repair = sync(root);
    expectCleanLaunch(repair);
    expect(repair.status).toBe(0);
    expect(referencePaths(rootConfig)).toStrictEqual(expected);
    const clean = sync(root, 'check');
    expectCleanLaunch(clean);
    expect(clean.status).toBe(0);
  }, 600_000);

  it('[NXREF-03] sync check reports the missing kernel for an empty list without changing it', () => {
    const root = temporaryWorkspace();
    const rootConfig = path.join(root, 'tsconfig.json');
    const original = parseJSONObject(readText(rootConfig));
    writeFileSync(rootConfig, `${JSON.stringify({ ...original, references: [] }, null, 2)}\n`);
    const empty = sync(root, 'check');
    expectCleanLaunch(empty);
    expect(empty.status).toBe(1);
    expect(missingReferences(empty.stdout + empty.stderr)).toContain(
      'packages/kernel/tsconfig.json',
    );
    expect(referencePaths(rootConfig)).toStrictEqual([]);
  });

  it('[NXREF-04] every Nx project solution config enables composite', () => {
    const missing: string[] = [];
    for (const project of workspaceProjects()) {
      const file = path.join(REPOSITORY_ROOT, project.slice(2), 'tsconfig.json');
      const options = readJSON(file)['compilerOptions'];
      if (!isRecordOrArray(options) || Array.isArray(options) || options['composite'] !== true) {
        missing.push(project);
      }
    }
    expect(missing.toSorted()).toStrictEqual([]);
  });
});
