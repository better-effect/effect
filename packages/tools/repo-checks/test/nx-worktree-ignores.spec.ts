import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import {
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ROOT_IGNORE_FILES: readonly string[] = Object.freeze(['.gitignore', '.nxignore']);
const PICK_MANIFEST = 'ze-factory/support/pick/project.json';
const SESSION_MANIFEST = '.claude/worktrees/session/ze-factory/support/pick/project.json';
const WORKTREE_MANIFEST = '.worktrees/session/ze-factory/support/pick/project.json';
const SIBLING_MANIFEST = '.claude/worktrees-extra/project.json';
const SIBLING_PROJECT = '{ "name": "tools-pick-sibling", "projectType": "library" }\n';
const CHILD_TIMEOUT_MS = 30_000;
const WORKSPACE_DATA = '.nx/workspace-data';
const DROPPED_ENV: readonly string[] = Object.freeze([
  'CI',
  'NODE_OPTIONS',
  'NX_CACHE_DIRECTORY',
  'NX_DAEMON',
  'NX_PROJECT_GRAPH_CACHE_DIRECTORY',
  'NX_WORKSPACE_DATA_DIRECTORY',
  'NX_WORKSPACE_ROOT_PATH',
]);
const EXPECTED_MANIFESTS: readonly string[] = Object.freeze([
  '.claude/worktrees-extra/project.json',
  'ze-factory/support/pick/project.json',
]);
const LIST_MANIFESTS = [
  "const { globWithWorkspaceContext } = require('nx/src/utils/workspace-context');",
  'const root = process.env.FIXTURE_ROOT;',
  "if (typeof root !== 'string' || root.length === 0) {",
  "  throw new Error('FIXTURE_ROOT is missing');",
  '}',
  "globWithWorkspaceContext(root, ['**/project.json'])",
  '  .then((found) => {',
  '    process.stdout.write(JSON.stringify([...found].toSorted()));',
  '  })',
  '  .catch((error) => {',
  '    const text = error instanceof Error ? error.stack ?? error.message : String(error);',
  '    process.stderr.write(text);',
  '    process.exit(1);',
  '  });',
].join('\n');

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function stringList(text: string): readonly string[] {
  const parsed: unknown = JSON.parse(text);
  if (!isStringList(parsed)) return unreachable(`project list is not a string array: ${text}`);
  return parsed;
}

function childEnvironment(environment: GitEnvironment, fixtureRoot: string): GitEnvironment {
  const kept = Object.entries(environment).filter(([name]) => !DROPPED_ENV.includes(name));
  return {
    ...Object.fromEntries(kept),
    FIXTURE_ROOT: fixtureRoot,
    NX_DAEMON: 'false',
    NX_WORKSPACE_DATA_DIRECTORY: WORKSPACE_DATA,
  };
}

function writeFixture(repository: string, environment: GitEnvironment): void {
  fixtureGit(repository, ['init', '--quiet'], environment);
  for (const name of ROOT_IGNORE_FILES) {
    copyFileSync(path.join(REPO_ROOT, name), path.join(repository, name));
  }
  const pick = readFileSync(path.join(REPO_ROOT, PICK_MANIFEST), 'utf8');
  writeTree(repository, {
    [PICK_MANIFEST]: pick,
    [SESSION_MANIFEST]: pick,
    [WORKTREE_MANIFEST]: pick,
    [SIBLING_MANIFEST]: SIBLING_PROJECT,
  });
}

function manifestList(repository: string, environment: GitEnvironment): readonly string[] {
  const stdout = execFileSync(process.execPath, ['-e', LIST_MANIFESTS], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: childEnvironment(environment, repository),
    timeout: CHILD_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return stringList(stdout);
}

function discoveredManifests(): readonly string[] {
  const folder = mkdtempSync(path.join(tmpdir(), 'nx-worktree-ignores-'));
  const repository = path.join(folder, 'repository');
  const home = path.join(folder, 'home');
  try {
    mkdirSync(repository);
    const environment = isolatedGitEnvironment(home);
    writeFixture(repository, environment);
    return manifestList(repository, environment);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe('nx discovery of project manifests', () => {
  it('[NWI-01] skips both worktree roots and keeps the main project and a sibling folder', () => {
    expect(discoveredManifests()).toStrictEqual(EXPECTED_MANIFESTS);
  });
});
