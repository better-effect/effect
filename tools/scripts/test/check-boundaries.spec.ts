import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  checkEdges,
  checkRuntimeDependencies,
  checkTags,
  main,
  parseGraph,
  parseRules,
} from '../check-boundaries.ts';
import { useConsoleCapture } from './support/console.ts';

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
    { sourceTag: 'type:plugin', allowTags: ['type:core', 'type:kernel'] },
    { sourceTag: 'scope:lib', denyTags: ['scope:tooling'] },
  ],
};

const CORE: Proj = { name: 'core', root: 'packages/core', tags: ['scope:lib', 'type:core'] };
const WIRE: Proj = { name: 'wire', root: 'packages/wire', tags: ['scope:lib', 'type:package'] };
const CACHE: Proj = { name: 'cache', root: 'packages/cache', tags: ['scope:lib', 'type:package'] };
const KERNEL: Proj = {
  name: 'kernel',
  root: 'packages/kernel',
  tags: ['scope:lib', 'type:kernel'],
};
const TEST: Proj = { name: 'test', root: 'packages/test', tags: ['scope:lib', 'type:package'] };
const TOOLS: Proj = { name: 'tools', root: 'tools', tags: ['scope:tooling'] };
const PLUGIN: Proj = {
  name: '@better-effect/lint',
  root: 'packages/lint',
  tags: ['scope:tooling', 'type:plugin'],
};

const KIT: Proj = { name: 'kit', root: 'packages/kit', tags: ['scope:kit', 'type:kit'] };
const REAL_RULES: unknown = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../boundaries.json'), 'utf8'),
);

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
  const code = await main(['--graph', workspace.graph, '--rules', workspace.rules], workspace.tmp);
  return { code, text: capture.lines.join('\n') };
}

function violationsOf(projects: readonly Proj[], edges: readonly Edge[]): readonly string[] {
  return checkEdges(parseGraph(nxGraph(projects, edges)), parseRules(REAL_RULES));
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

  it('[BD-04][regression] the plugin may depend on the core and kernel projects and on no other workspace project', async () => {
    const core = await run(makeWorkspace([CORE, PLUGIN], [['@better-effect/lint', 'core']]));
    expect(core.code).toBe(0);

    const kernel = await run(
      makeWorkspace([KERNEL, PLUGIN], [['@better-effect/lint', 'kernel']], { kernel: {} }),
    );
    expect(kernel.code).toBe(0);

    const wire = await run(makeWorkspace([CORE, WIRE, PLUGIN], [['@better-effect/lint', 'wire']]));
    expect(wire.code).toBe(1);
    expect(wire.text).toContain('@better-effect/lint -> wire');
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

  it('[BD-11] [regression] with the shipped rules a kit may import core, a package and the test project', () => {
    const edges: readonly Edge[] = [
      ['kit', 'core'],
      ['kit', 'wire'],
      ['kit', 'test'],
    ];
    expect(violationsOf([KIT, CORE, WIRE, TEST], edges)).toEqual([]);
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
});
