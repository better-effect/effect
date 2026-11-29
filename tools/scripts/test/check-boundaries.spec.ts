/*
Feature: Module boundaries between workspace projects
  Project tags decide which workspace projects may depend on which.

  Scenario: [BD-01] a valid graph passes
    Given core (scope:lib,type:core), wire (scope:lib,type:package) depending on core, test (scope:lib,type:package) depending on core, and tools (scope:tooling)
    When the check runs
    Then it exits 0 and prints "boundaries: 0 violations"

  Scenario: [BD-02] core must not depend on another workspace project
    Given core depends on wire
    Then it exits 1 and prints "core -> wire" with the rule "type:core"

  Scenario: [BD-03] a package may depend on core and on the test project only
    Given cache depends on wire
    Then it exits 1 and prints "cache -> wire"
    And given cache depends on test, that edge passes

  Scenario: [BD-04] the plugin must not depend on library projects
    Given eslint-plugin-yagni-effect (scope:tooling,type:plugin) depends on core
    Then it exits 1

  Scenario: [BD-05] library projects must not depend on tooling
    Given wire depends on tools
    Then it exits 1

  Scenario: [BD-06] external npm dependencies and self edges are ignored by tag rules
    Given core has an edge to "npm:typescript" and to itself
    Then it exits 0

  Scenario: [BD-07] tags are mandatory
    Given a project with no scope tag, or a scope:lib project with two type tags
    Then it exits 1 and prints "tags"

  Scenario: [BD-08] library packages have no foreign runtime dependencies
    Given packages/core/package.json lists "dependencies": { "left-pad": "1.0.0" }
    Then it exits 1 and prints "left-pad"
    And "@better-effect/core" in dependencies or peerDependencies of wire is allowed

  Scenario: [BD-09] an unreadable graph is an environment error
    Given the graph file is missing or not the expected JSON shape
    Then it exits 2

  Scenario: [BD-10] malformed rules are an environment error
    Given a rules file whose entries lack "sourceTag"
    Then it exits 2

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  checkEdges,
  checkRuntimeDependencies,
  checkTags,
  main,
  parseGraph,
  parseRules,
} from '../check-boundaries.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Proj {
  readonly name: string;
  readonly root: string;
  readonly tags: readonly string[];
}

type Edge = readonly [source: string, target: string];
type Deps = Readonly<Record<string, string>>;

interface Manifest {
  readonly dependencies?: Deps;
  readonly peerDependencies?: Deps;
}

/** Same content the GREEN task ships as tools/scripts/boundaries.json. */
const RULES = {
  rules: [
    { sourceTag: 'type:core', allowTags: [] },
    { sourceTag: 'type:package', allowTags: ['type:core'], allowProjects: ['test'] },
    { sourceTag: 'type:plugin', denyTags: ['scope:lib'] },
    { sourceTag: 'scope:lib', denyTags: ['scope:tooling'] },
  ],
};

const CORE: Proj = { name: 'core', root: 'packages/core', tags: ['scope:lib', 'type:core'] };
const WIRE: Proj = { name: 'wire', root: 'packages/wire', tags: ['scope:lib', 'type:package'] };
const CACHE: Proj = { name: 'cache', root: 'packages/cache', tags: ['scope:lib', 'type:package'] };
const TEST: Proj = { name: 'test', root: 'packages/test', tags: ['scope:lib', 'type:package'] };
const TOOLS: Proj = { name: 'tools', root: 'tools', tags: ['scope:tooling'] };
const PLUGIN: Proj = {
  name: 'eslint-plugin-yagni-effect',
  root: 'packages/eslint-plugin-yagni-effect',
  tags: ['scope:tooling', 'type:plugin'],
};

const tempDirs: string[] = [];
let logged: string[] = [];

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** Nx graph JSON in the shape produced by `nx graph --file`. */
function nxGraph(projects: readonly Proj[], edges: readonly Edge[]): unknown {
  return {
    graph: {
      nodes: Object.fromEntries(
        projects.map((project) => [
          project.name,
          {
            name: project.name,
            type: 'lib',
            data: { root: project.root, tags: [...project.tags] },
          },
        ]),
      ),
      dependencies: Object.fromEntries(
        projects.map((project) => [
          project.name,
          edges
            .filter(([source]) => source === project.name)
            .map(([source, target]) => ({ source, target, type: 'static' })),
        ]),
      ),
    },
  };
}

function manifestFor(project: Proj, override: Readonly<Record<string, Manifest>>): Manifest {
  if (project.name === 'core') {
    return override['core'] ?? {};
  }
  return override[project.name] ?? { peerDependencies: { '@better-effect/core': 'workspace:^' } };
}

interface Workspace {
  readonly tmp: string;
  readonly graph: string;
  readonly rules: string;
}

function makeWorkspace(
  projects: readonly Proj[],
  edges: readonly Edge[],
  manifests: Readonly<Record<string, Manifest>> = {},
): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'boundaries-'));
  tempDirs.push(tmp);
  write(tmp, 'graph.json', JSON.stringify(nxGraph(projects, edges)));
  write(tmp, 'rules.json', JSON.stringify(RULES));
  for (const project of projects) {
    if (project.tags.includes('scope:lib')) {
      write(tmp, `${project.root}/package.json`, JSON.stringify(manifestFor(project, manifests)));
    }
  }
  return { tmp, graph: path.join(tmp, 'graph.json'), rules: path.join(tmp, 'rules.json') };
}

async function run(workspace: Workspace): Promise<Output> {
  logged = [];
  const code = await main(['--graph', workspace.graph, '--rules', workspace.rules], workspace.tmp);
  return { code, text: logged.join('\n') };
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-boundaries', () => {
  it('[BD-01] a valid graph passes', async () => {
    const workspace = makeWorkspace(
      [CORE, WIRE, TEST, TOOLS],
      [
        ['wire', 'core'],
        ['test', 'core'],
      ],
    );
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(result.text).toContain('boundaries: 0 violations');
  });

  it('[BD-02] core must not depend on another workspace project', async () => {
    const workspace = makeWorkspace([CORE, WIRE], [['core', 'wire']]);
    const result = await run(workspace);
    expect(result.code).toBe(1);
    expect(result.text).toContain('core -> wire');
    expect(result.text).toContain('type:core');
    const violations = checkEdges(
      parseGraph(nxGraph([CORE, WIRE], [['core', 'wire']])),
      parseRules(RULES),
    );
    expect(violations.some((line) => line.includes('core -> wire'))).toBe(true);
  });

  it('[BD-03] a package may depend on core and on the test project only', async () => {
    const bad = await run(makeWorkspace([CORE, CACHE, WIRE], [['cache', 'wire']]));
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('cache -> wire');

    const good = await run(makeWorkspace([CORE, CACHE, TEST], [['cache', 'test']]));
    expect(good.code).toBe(0);
  });

  it('[BD-04] the plugin must not depend on library projects', async () => {
    const result = await run(
      makeWorkspace([CORE, PLUGIN], [['eslint-plugin-yagni-effect', 'core']]),
    );
    expect(result.code).toBe(1);
  });

  it('[BD-05] library projects must not depend on tooling', async () => {
    const result = await run(makeWorkspace([CORE, WIRE, TOOLS], [['wire', 'tools']]));
    expect(result.code).toBe(1);
  });

  it('[BD-06] external npm dependencies and self edges are ignored by tag rules', async () => {
    const edges: readonly Edge[] = [
      ['core', 'npm:typescript'],
      ['core', 'core'],
    ];
    const result = await run(makeWorkspace([CORE], edges));
    expect(result.code).toBe(0);
    expect(parseGraph(nxGraph([CORE], edges)).edges).toEqual([]);
  });

  it('[BD-07] tags are mandatory', async () => {
    const untagged: Proj = { name: 'loose', root: 'misc/loose', tags: [] };
    const first = await run(makeWorkspace([CORE, untagged], []));
    expect(first.code).toBe(1);
    expect(first.text).toContain('tags');

    const twoTypes: Proj = {
      name: 'odd',
      root: 'packages/odd',
      tags: ['scope:lib', 'type:core', 'type:package'],
    };
    const second = await run(makeWorkspace([CORE, twoTypes], []));
    expect(second.code).toBe(1);
    expect(second.text).toContain('tags');
    expect(checkTags(parseGraph(nxGraph([twoTypes], []))).length).toBeGreaterThan(0);
  });

  it('[BD-08] library packages have no foreign runtime dependencies', async () => {
    const bad = await run(
      makeWorkspace([CORE], [], { core: { dependencies: { 'left-pad': '1.0.0' } } }),
    );
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('left-pad');

    const good = await run(
      makeWorkspace([CORE, WIRE], [['wire', 'core']], {
        wire: {
          dependencies: { '@better-effect/core': 'workspace:*' },
          peerDependencies: { '@better-effect/core': 'workspace:^' },
        },
      }),
    );
    expect(good.code).toBe(0);

    const graph = parseGraph(nxGraph([CORE], []));
    const problems = checkRuntimeDependencies(graph, () => ({
      dependencies: { 'left-pad': '1.0.0' },
    }));
    expect(problems.join('\n')).toContain('left-pad');
  });

  it('[BD-09] an unreadable graph is an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    rmSync(workspace.graph);
    expect((await run(workspace)).code).toBe(2);

    write(workspace.tmp, 'graph.json', JSON.stringify({ unexpected: true }));
    expect((await run(workspace)).code).toBe(2);
    expect(() => parseGraph({ unexpected: true })).toThrow();
  });

  it('[BD-10] malformed rules are an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    write(workspace.tmp, 'rules.json', JSON.stringify({ rules: [{ allowTags: [] }] }));
    expect((await run(workspace)).code).toBe(2);
    expect(() => parseRules({ rules: [{ allowTags: [] }] })).toThrow();
  });
});
