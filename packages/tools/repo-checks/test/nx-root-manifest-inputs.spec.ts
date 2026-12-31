import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { expandInputs, watches } from './support/nx-input-coverage.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ROOT_MANIFEST = '{workspaceRoot}/package.json';
const WORKSPACE_FILE = '{workspaceRoot}/pnpm-workspace.yaml';
const READS_ROOT_MANIFEST: Readonly<RegExp> = Object.freeze(
  /\b(?:REPO_ROOT|ROOT)\b[^\n]*['"]package\.json['"]|\bROOT_MANIFEST\b/u,
);
const READS_WORKSPACE_FILE: Readonly<RegExp> = Object.freeze(/['"]pnpm-workspace\.yaml['"]/u);
const FIXTURE_ONLY_PROJECTS: readonly string[] = ['packages/cli'];
const TEST_TARGETS: readonly string[] = ['test', 'test-unit', 'test-real'];

type JSONValue = Readonly<Record<string, unknown>>;

function readJSON(relative: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8'));
  if (!isRecord(parsed)) assert.fail(`${relative} is not a JSON object`);
  return parsed;
}

function recordOf(value: unknown): JSONValue {
  return isRecord(value) ? value : {};
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value.map((entry: unknown) => entry) : [];
}

const workspaceNamed = recordOf(readJSON('nx.json')['namedInputs']);

function namedOf(project: string): JSONValue {
  const own = existsSync(path.join(REPO_ROOT, project, 'project.json'))
    ? recordOf(readJSON(`${project}/project.json`)['namedInputs'])
    : {};
  return { ...workspaceNamed, ...own };
}

function testInputs(project: string, target: string): readonly unknown[] {
  const targets = recordOf(readJSON(`${project}/project.json`)['targets']);
  const own = listOf(recordOf(targets[target])['inputs']);
  const fromDefaults = listOf(
    recordOf(recordOf(readJSON('nx.json')['targetDefaults'])['test'])['inputs'],
  );
  return expandInputs(own.length > 0 ? own : fromDefaults, namedOf(project));
}

function specFiles(): readonly string[] {
  return execFileSync('git', ['ls-files', '--', '*/test/*.ts'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file !== '' && !file.startsWith('tools/'));
}

function projectOf(file: string): string {
  return file.slice(0, file.indexOf('/test/'));
}

function readersOf(pattern: Readonly<RegExp>): readonly string[] {
  const owners = specFiles()
    .filter((file) => pattern.test(readFileSync(path.join(REPO_ROOT, file), 'utf8')))
    .map(projectOf);
  return [...new Set(owners)].filter((owner) => !FIXTURE_ONLY_PROJECTS.includes(owner)).toSorted();
}

function stillWatchedByTests(project: string, input: string): boolean {
  const targets = recordOf(readJSON(`${project}/project.json`)['targets']);
  const names = TEST_TARGETS.filter((name) => Object.hasOwn(targets, name));
  return names.every((name) => testInputs(project, name).includes(input));
}

describe('nx root manifest inputs: unit tests generated from this BDD description: Given that the root package.json and pnpm-workspace.yaml are no shared global input of every project, When a spec reads one of them, Then the test targets of its project name that file as an input, the tools project keeps both files, and the spec scan finds the readers it should find, so a change to either file still marks the tests that read it', () => {
  it('[NRM-01] the shared globals name neither the root package.json nor the workspace file, because a catalog or dependency change shows in the lock file (valid)', () => {
    const globals = listOf(workspaceNamed['sharedGlobals']);
    expect(globals).not.toContain(ROOT_MANIFEST);
    expect(globals).not.toContain(WORKSPACE_FILE);
    expect(globals).toContain('{workspaceRoot}/tsconfig.base.json');
  });

  it('[NRM-02] every test group of the tools project still watches both files through toolsBase (valid)', () => {
    const toolsNamed = namedOf('tools');
    const base = expandInputs(['toolsBase'], toolsNamed);
    expect(watches(base, 'package.json')).toBe(true);
    expect(watches(base, 'pnpm-workspace.yaml')).toBe(true);
    const targets = recordOf(readJSON('tools/project.json')['targets']);
    for (const name of Object.keys(targets).filter((target) => target.startsWith('test-'))) {
      const inputs = expandInputs(listOf(recordOf(targets[name])['inputs']), toolsNamed);
      expect(watches(inputs, 'package.json'), name).toBe(true);
      expect(watches(inputs, 'pnpm-workspace.yaml'), name).toBe(true);
    }
  });

  it('[NRM-03] every project whose specs read the root package.json lists it in the inputs of each of its test targets (valid, invalid)', () => {
    const readers = readersOf(READS_ROOT_MANIFEST);
    expect(readers).toContain('packages/tools/repo-checks');
    expect(readers).toContain('ze-factory/apps/cli');
    expect(readers.filter((project) => !stillWatchedByTests(project, ROOT_MANIFEST))).toEqual([]);
  });

  it('[NRM-04] every project whose specs read pnpm-workspace.yaml lists it in the inputs of each of its test targets (valid, invalid)', () => {
    const readers = readersOf(READS_WORKSPACE_FILE);
    expect(readers).toContain('packages/tools/repo-checks');
    expect(readers.filter((project) => !stillWatchedByTests(project, WORKSPACE_FILE))).toEqual([]);
  });

  it('[NRM-05] a project with no root file input in its test targets is reported by the check (exceptional)', () => {
    expect(stillWatchedByTests('packages/core', ROOT_MANIFEST)).toBe(false);
  });
});
