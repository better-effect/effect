import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE = 'packages/tools/check-boundaries';
const ENTRY = `${PACKAGE}/src/main.ts`;
const OLD_SCRIPT = 'tools/scripts/check-boundaries.ts';
const SPAWN_TIMEOUT_MS = 60_000;

const tempDirs: string[] = [];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return isRecord(value) ? Object.keys(value).toSorted() : [];
}

function readRepoText(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function readRepoJson(file: string): unknown {
  const parsed: unknown = JSON.parse(readRepoText(file));
  return parsed;
}

function graphOf(edges: readonly (readonly [string, string])[]): unknown {
  const names = ['core', 'wire'];
  return {
    graph: {
      nodes: Object.fromEntries(
        names.map((name) => [name, { data: { root: name, tags: ['scope:tooling', name] } }]),
      ),
      dependencies: Object.fromEntries(
        names.map((name) => [
          name,
          edges
            .filter(([source]) => source === name)
            .map(([source, target]) => ({ source, target })),
        ]),
      ),
    },
  };
}

function fixtureArgs(edges: readonly (readonly [string, string])[]): readonly string[] {
  const root = mkdtempSync(path.join(tmpdir(), 'boundaries-entry-'));
  tempDirs.push(root);
  const graph = path.join(root, 'graph.json');
  const rules = path.join(root, 'rules.json');
  writeFileSync(graph, JSON.stringify(graphOf(edges)));
  writeFileSync(rules, JSON.stringify({ rules: [{ sourceTag: 'core', allowTags: [] }] }));
  return ['--graph', graph, '--rules', rules];
}

interface EntryRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runEntry(args: readonly string[]): EntryRun {
  const run = spawnSync(process.execPath, [ENTRY, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  return { status: run.status, stdout: run.stdout.trim(), stderr: run.stderr.trim() };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-boundaries tool package', () => {
  it('[BDP-01] the manifest is private, depends only on the kernel and the tools io package and exports its entry', () => {
    const manifest = readRepoJson(`${PACKAGE}/package.json`);
    expect(field(manifest, 'name')).toBe('@better-effect/tools-check-boundaries');
    expect(field(manifest, 'private')).toBe(true);
    expect(keysOf(field(manifest, 'dependencies'))).toEqual([
      '@better-effect/kernel',
      '@better-effect/tools-io',
    ]);
    expect(keysOf(field(manifest, 'exports'))).toEqual(['.', './package.json']);
  });

  it('[BDP-02] the Nx project is tooling and its run target builds dependencies first', () => {
    const project = readRepoJson(`${PACKAGE}/project.json`);
    const target = field(field(project, 'targets'), 'run');
    expect(field(project, 'name')).toBe('tools-check-boundaries');
    expect(field(project, 'tags')).toEqual(['scope:tooling']);
    expect(field(target, 'dependsOn')).toEqual(['^build']);
    expect(field(field(target, 'options'), 'command')).toBe(`node ${ENTRY}`);
  });

  it('[BDP-03] the boundaries target of tools runs the packaged tool, then the tool import check', () => {
    const target = field(field(readRepoJson('tools/project.json'), 'targets'), 'boundaries');
    const options = field(target, 'options');
    expect(field(options, 'commands')).toStrictEqual([
      'nx run tools-check-boundaries:run --excludeTaskDependencies --output-style=static',
      'node tools/scripts/tool-package-imports.ts',
    ]);
    expect(field(options, 'parallel')).toBe(false);
  });

  it(
    '[BDP-04] the entry accepts a valid graph with exit code 0',
    () => {
      expect(runEntry(fixtureArgs([]))).toEqual({
        status: 0,
        stdout: 'boundaries: 0 violations',
        stderr: '',
      });
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[BDP-05] the entry reports a violation with exit code 1',
    () => {
      expect(runEntry(fixtureArgs([['core', 'wire']]))).toEqual({
        status: 1,
        stdout: 'boundaries: 1 violations',
        stderr: 'core -> wire violates rule core',
      });
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[BDP-06] the entry refuses an unknown argument with exit code 2',
    () => {
      expect(runEntry(['--bogus'])).toEqual({
        status: 2,
        stdout: '',
        stderr: 'invalid argument: --bogus',
      });
    },
    SPAWN_TIMEOUT_MS,
  );

  it('[BDP-07] the old script is gone and no lint list names it', () => {
    expect(existsSync(path.join(ROOT, OLD_SCRIPT))).toBe(false);
    expect(readRepoText('.oxlintrc.json')).not.toContain(OLD_SCRIPT);
    expect(readRepoText('packages/lint/src/catalogue/globs.ts')).not.toContain(OLD_SCRIPT);
  });
});
