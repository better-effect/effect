import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run as runOp } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeAll, describe, expect, it } from '@rstest/core';
import {
  checkEdges,
  checkRuntimeDependencies,
  checkTags,
  main,
  parseGraph,
  parseRules,
} from '../../../packages/tools/check-boundaries/src/index.ts';
import { parseJson, readText } from '@better-effect/tools-io/script-io';
import { NO_FAILURE_TEXT, messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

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
  name: '@better-effect/lint',
  root: 'packages/lint',
  tags: ['scope:tooling', 'type:plugin'],
};

const KIT: Proj = { name: 'kit', root: 'packages/kit', tags: ['scope:kit', 'type:kit'] };
const APP: Proj = { name: 'website', root: 'apps/website', tags: ['scope:app', 'type:app'] };
const REAL_RULES_FILE = path.resolve(import.meta.dirname, '../boundaries.json');

const realRules: unknown[] = [];

beforeAll(async () => {
  const text = assertOk(await readText(REAL_RULES_FILE, 'boundaries.json'));
  realRules.push(assertOk(await parseJson(text, 'boundaries.json')));
});

const tempDirs: string[] = [];
const capture = useConsoleCapture();

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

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
  capture.lines.splice(0);
  const code = assertOk(
    await runOp(main(['--graph', workspace.graph, '--rules', workspace.rules], workspace.tmp)),
  );
  return { code, text: capture.lines.join('\n') };
}

function violationsOf(projects: readonly Proj[], edges: readonly Edge[]): readonly string[] {
  return checkEdges(
    assertOk(parseGraph(nxGraph(projects, edges))),
    assertOk(parseRules(realRules[0])),
  );
}

function failureNameOf<A>(result: Result<A, { readonly name: string }>): string {
  return result.kind === 'failure' ? result.error.name : NO_FAILURE_TEXT;
}

function mentions(violations: readonly string[], edge: string): boolean {
  return violations.some((line) => line.includes(edge));
}

afterEach(() => {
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
      assertOk(parseGraph(nxGraph([CORE, WIRE], [['core', 'wire']]))),
      assertOk(parseRules(RULES)),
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
    const result = await run(makeWorkspace([CORE, PLUGIN], [['@better-effect/lint', 'core']]));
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
    expect(assertOk(parseGraph(nxGraph([CORE], edges))).edges).toStrictEqual([]);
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
    expect(checkTags(assertOk(parseGraph(nxGraph([twoTypes], [])))).length).toBeGreaterThan(0);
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

    const graph = assertOk(parseGraph(nxGraph([CORE], [])));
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
    expect(messageOf(parseGraph({ unexpected: true }))).toBe(
      'unexpected graph shape: need graph.nodes and graph.dependencies',
    );
  });

  it('[BD-10] malformed rules are an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    write(workspace.tmp, 'rules.json', JSON.stringify({ rules: [{ allowTags: [] }] }));
    expect((await run(workspace)).code).toBe(2);
    expect(messageOf(parseRules({ rules: [{ allowTags: [] }] }))).toBe(
      'invalid rules: rule 0 needs a string "sourceTag"',
    );
  });

  it('[BD-11] [regression] with the shipped rules a kit may import core, a package and the test project', () => {
    const edges: readonly Edge[] = [
      ['kit', 'core'],
      ['kit', 'wire'],
      ['kit', 'test'],
    ];
    expect(violationsOf([KIT, CORE, WIRE, TEST], edges)).toStrictEqual([]);
  });

  it('[BD-12] with the shipped rules a kit may not import a plugin or a tooling project', () => {
    const edges: readonly Edge[] = [
      ['kit', '@better-effect/lint'],
      ['kit', 'tools'],
    ];
    const violations = violationsOf([KIT, PLUGIN, TOOLS], edges);
    expect(mentions(violations, 'kit -> @better-effect/lint')).toBe(true);
    expect(mentions(violations, 'kit -> tools')).toBe(true);
  });

  it('[BD-13] [regression] with the shipped rules a package or core may not import the kit', () => {
    const violations = violationsOf(
      [KIT, CORE, WIRE],
      [
        ['wire', 'kit'],
        ['core', 'kit'],
      ],
    );
    expect(mentions(violations, 'wire -> kit')).toBe(true);
    expect(mentions(violations, 'core -> kit')).toBe(true);
  });

  it('[BD-14] with the shipped rules a tooling project and the plugin may not import the kit', () => {
    const violations = violationsOf(
      [KIT, TOOLS, PLUGIN],
      [
        ['tools', 'kit'],
        ['@better-effect/lint', 'kit'],
      ],
    );
    expect(mentions(violations, 'tools -> kit')).toBe(true);
    expect(mentions(violations, '@better-effect/lint -> kit')).toBe(true);
  });

  it('[BD-15] [regression] a violation prints its line, then the count', async () => {
    const result = await run(makeWorkspace([CORE, WIRE], [['core', 'wire']]));
    expect(result).toEqual({
      code: 1,
      text: 'core -> wire violates rule type:core\nboundaries: 1 violations',
    });
  });

  it('[BD-16] a manifest that is not JSON is an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    write(workspace.tmp, 'packages/core/package.json', '{"name":');
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('JSON');
  });

  it('[BD-17] a library without a manifest is an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    rmSync(path.join(workspace.tmp, 'packages/core/package.json'));
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('ENOENT');
  });

  it('[BD-18] [regression] an unknown or incomplete argument is named', async () => {
    const workspace = makeWorkspace([CORE], []);
    for (const argument of ['--bogus', '--graph']) {
      capture.lines.splice(0);
      expect(assertOk(await runOp(main([argument], workspace.tmp)))).toBe(2);
      expect(capture.lines).toEqual([`invalid argument: ${argument}`]);
    }
  });

  it('[BD-25] the rules file is a required argument', async () => {
    const workspace = makeWorkspace([CORE], []);
    capture.lines.splice(0);
    expect(assertOk(await runOp(main(['--graph', workspace.graph], workspace.tmp)))).toBe(2);
    expect(capture.lines).toEqual(['missing argument: --rules']);
  });

  it('[BD-19] the first broken manifest in graph order is the one reported', async () => {
    const workspace = makeWorkspace([WIRE, CORE], []);
    rmSync(path.join(workspace.tmp, 'packages/core/package.json'));
    rmSync(path.join(workspace.tmp, 'packages/wire/package.json'));
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('packages/wire');
    expect(result.text).not.toContain('packages/core');
  });

  it('[BD-20] a graph file that is not JSON is an environment error', async () => {
    const workspace = makeWorkspace([CORE], []);
    write(workspace.tmp, 'graph.json', '{"graph":');
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('JSON');
  });

  it('[BD-21] each bad graph shape is a named failure with its own message', () => {
    const nodes = { core: { data: { root: 'packages/core', tags: [] } } };
    const results = [
      parseGraph({ graph: { nodes: { loose: {} }, dependencies: {} } }),
      parseGraph({ graph: { nodes, dependencies: { core: [{}] } } }),
      parseGraph({ graph: { nodes, dependencies: { core: 'wire' } } }),
      parseGraph({ graph: {} }),
    ];
    expect(results.map((result) => messageOf(result))).toEqual([
      'unexpected graph node shape: loose',
      'unexpected dependency edge in core',
      'unexpected dependency list: core',
      'unexpected graph shape: need graph.nodes and graph.dependencies',
    ]);
    expect(results.map((result) => failureNameOf(result))).toEqual(
      results.map(() => 'BoundaryCheckError'),
    );
  });

  it('[BD-22] each bad rule shape is a named failure with its own message', () => {
    const results = [
      parseRules({}),
      parseRules({ rules: [{}] }),
      parseRules({ rules: [{ sourceTag: 'type:core', allowTags: 'type:core' }] }),
    ];
    expect(results.map((result) => messageOf(result))).toEqual([
      'invalid rules: expected a "rules" array',
      'invalid rules: rule 0 needs a string "sourceTag"',
      'invalid rules: rule 0 "allowTags" must be a string array',
    ]);
    expect(results.map((result) => failureNameOf(result))).toEqual(
      results.map(() => 'BoundaryCheckError'),
    );
  });

  it('[BD-23] with the shipped rules a library project may not import an app', () => {
    const violations = violationsOf([CORE, APP], [['core', 'website']]);
    expect(mentions(violations, 'core -> website')).toBe(true);
    expect(mentions(violations, 'scope:lib')).toBe(true);
  });

  it('[BD-24] [regression] with the shipped rules an app may import a library project', () => {
    expect(violationsOf([CORE, APP], [['website', 'core']])).toStrictEqual([]);
  });
});
