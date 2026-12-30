import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { checkEdges, parseRules } from '@better-effect/tools-check-boundaries';
import type { ProjectNode, WorkspaceGraph } from '@better-effect/tools-check-boundaries';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';

type Edge = readonly [source: string, target: string];

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const TOOL = 'tools-lint-api';
const SIBLING_TOOL = 'tools-sibling';
const TOOL_TAGS: readonly string[] = Object.freeze(['scope:tooling', 'type:tool']);
const REAL_PROJECTS: Readonly<Record<string, string>> = Object.freeze({
  kernel: 'packages/kernel',
  core: 'packages/core',
  wire: 'packages/wire',
  test: 'packages/test',
  kit: 'packages/kit',
  lint: 'packages/lint',
  tools: 'tools',
  'tools-io': 'packages/tools/io',
  'tools-test-support': 'packages/tools/test-support',
});

function readRepoJSON(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  return parsed;
}

function tagsOf(root: string): readonly string[] {
  const project = readRepoJSON(`${root}/project.json`);
  const tags = isRecord(project) ? project['tags'] : undefined;
  return Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [];
}

function loadProjects(): ReadonlyMap<string, ProjectNode> {
  const projects = new Map<string, ProjectNode>();
  for (const [name, root] of Object.entries(REAL_PROJECTS)) {
    projects.set(name, { name, root, tags: tagsOf(root) });
  }
  projects.set(TOOL, { name: TOOL, root: 'packages/tools/lint-api', tags: TOOL_TAGS });
  projects.set(SIBLING_TOOL, {
    name: SIBLING_TOOL,
    root: 'packages/tools/sibling',
    tags: TOOL_TAGS,
  });
  projects.set('elsewhere', { name: 'elsewhere', root: 'elsewhere', tags: ['scope:other'] });
  return projects;
}

const PROJECTS = loadProjects();
const RULES = assertOk(parseRules(readRepoJSON('tools/scripts/boundaries.json')));

function violationsOf(edges: readonly Edge[]): readonly string[] {
  const graph: WorkspaceGraph = {
    projects: PROJECTS,
    edges: edges.map(([source, target]) => ({ source, target })),
  };
  return checkEdges(graph, RULES);
}

function refusedOf(edges: readonly Edge[]): readonly string[] {
  return edges
    .filter((edge) => violationsOf([edge]).length > 0)
    .map(([source, target]) => `${source} -> ${target}`);
}

function acceptedOf(edges: readonly Edge[]): readonly string[] {
  return edges
    .filter((edge) => violationsOf([edge]).length === 0)
    .map(([source, target]) => `${source} -> ${target}`);
}

describe('check-boundaries with the shipped rules and a tool package', () => {
  it('[BT-01] [regression] the shipped rules hold one rule for tool packages that allows the kernel, core and tool tags', () => {
    const rules = RULES.filter(({ sourceTag }) => sourceTag === 'type:tool');
    expect(rules).toStrictEqual([
      { sourceTag: 'type:tool', allowTags: ['type:kernel', 'type:core', 'type:tool'] },
    ]);
  });

  it('[BT-02] [regression] a tool package may use the kernel, core and another tool package', () => {
    const edges: readonly Edge[] = [
      [TOOL, 'kernel'],
      [TOOL, 'core'],
      [TOOL, SIBLING_TOOL],
    ];
    expect(refusedOf(edges)).toStrictEqual([]);
    expect(RULES.some(({ sourceTag }) => sourceTag === 'type:tool')).toBe(true);
  });

  it('[BT-03] [regression] a tool package may not use the tools project, a package, the plugin or the kit', () => {
    const edges: readonly Edge[] = [
      [TOOL, 'tools'],
      [TOOL, 'wire'],
      [TOOL, 'lint'],
      [TOOL, 'kit'],
    ];
    expect(refusedOf(edges)).toStrictEqual(
      edges.map(([source, target]) => `${source} -> ${target}`),
    );
    expect(violationsOf([[TOOL, 'tools']])).toStrictEqual([
      'tools-lint-api -> tools violates rule type:tool',
    ]);
  });

  it('[BT-04] [regression] a tool package may not use the test project or a project of another scope (exceptional)', () => {
    expect(
      refusedOf([
        [TOOL, 'test'],
        [TOOL, 'elsewhere'],
      ]),
    ).toStrictEqual([`${TOOL} -> test`, `${TOOL} -> elsewhere`]);
  });

  it('[BT-05] [regression] the tools project and the plugin may use a tool package', () => {
    const edges: readonly Edge[] = [
      ['tools', TOOL],
      ['lint', TOOL],
    ];
    expect(acceptedOf(edges)).toStrictEqual(['tools -> tools-lint-api', 'lint -> tools-lint-api']);
  });

  it('[BT-06] a tool package may use the real tools-io project, and tools-io may use the kernel, core and tools-test-support', () => {
    const edges: readonly Edge[] = [
      [TOOL, 'tools-io'],
      ['tools-io', 'kernel'],
      ['tools-io', 'core'],
      ['tools-io', 'tools-test-support'],
    ];
    expect(refusedOf(edges)).toStrictEqual([]);
    for (const name of ['tools-io', 'tools-test-support']) {
      expect(PROJECTS.get(name)?.tags).toContain('type:tool');
    }
  });
});
