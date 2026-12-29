import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { checkEdges, parseRules } from '../../../packages/tools/check-boundaries/src/index.ts';
import type {
  BoundaryRule,
  ProjectNode,
  WorkspaceGraph,
} from '../../../packages/tools/check-boundaries/src/index.ts';
import { parseJson, readText } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { isRecord } from '@better-effect/kernel/guards';

type Edge = readonly [source: string, target: string];

const ROOT = path.resolve(import.meta.dirname, '../../..');
const KERNEL_PACKAGE = '@better-effect/kernel';
const SCHEMA_PACKAGE = '@better-effect/schema';
const WORKSPACE_RANGE = 'workspace:*';
const MANIFEST_SECTIONS: readonly string[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

async function readJSON(file: string): Promise<unknown> {
  const text = assertOk(await readText(path.join(ROOT, file), file));
  return assertOk(await parseJson(text, file));
}

function tagsOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : [];
}

interface ProjectFile {
  readonly file: string;
  readonly root: string;
}

function projectFiles(): readonly ProjectFile[] {
  const folders = readdirSync(path.join(ROOT, 'packages')).map((folder): ProjectFile => ({
    file: `packages/${folder}/project.json`,
    root: `packages/${folder}`,
  }));
  return [...folders, { file: 'tools/project.json', root: 'tools' }].filter(({ file }) =>
    existsSync(path.join(ROOT, file)),
  );
}

const PROJECTS = new Map<string, ProjectNode>();
const RULES: BoundaryRule[] = [];

async function loadProjects(): Promise<void> {
  for (const { file, root } of projectFiles()) {
    const project = await readJSON(file);
    const name = field(project, 'name');
    if (typeof name === 'string') {
      PROJECTS.set(name, { name, root, tags: tagsOf(field(project, 'tags')) });
    }
  }
  PROJECTS.set('elsewhere', { name: 'elsewhere', root: 'elsewhere', tags: ['scope:other'] });
}

beforeAll(async () => {
  await loadProjects();
  RULES.push(...assertOk(parseRules(await readJSON('tools/scripts/boundaries.json'))));
});

function violationsOf(edges: readonly Edge[]): readonly string[] {
  const graph: WorkspaceGraph = {
    projects: PROJECTS,
    edges: edges.map(([source, target]) => ({ source, target })),
  };
  return checkEdges(graph, RULES);
}

function acceptedOf(edges: readonly Edge[]): readonly string[] {
  return edges
    .filter((edge) => violationsOf([edge]).length === 0)
    .map(([source, target]) => `${source} -> ${target}`);
}

function refusedOf(edges: readonly Edge[]): readonly string[] {
  return edges
    .filter((edge) => violationsOf([edge]).length > 0)
    .map(([source, target]) => `${source} -> ${target}`);
}

async function kernelEntries(file: string): Promise<Readonly<Record<string, unknown>>> {
  const manifest = await readJSON(file);
  return Object.fromEntries(
    MANIFEST_SECTIONS.map((section) => [section, field(field(manifest, section), KERNEL_PACKAGE)]),
  );
}

const KERNEL_AS_DEV_DEPENDENCY = {
  dependencies: undefined,
  devDependencies: WORKSPACE_RANGE,
  peerDependencies: undefined,
  optionalDependencies: undefined,
};

const KERNEL_AS_RUNTIME_DEPENDENCY = {
  dependencies: WORKSPACE_RANGE,
  devDependencies: undefined,
  peerDependencies: undefined,
  optionalDependencies: undefined,
};

const KERNEL_AS_LIBRARY_DEPENDENCY = {
  dependencies: 'workspace:^',
  devDependencies: undefined,
  peerDependencies: undefined,
  optionalDependencies: undefined,
};

describe('check-boundaries with the shipped rules and every project of the repository', () => {
  it('[BK-01] every project except the kernel may depend on the kernel', () => {
    const edges = [...PROJECTS.keys()]
      .filter((name) => name !== 'kernel' && name !== 'elsewhere')
      .map((name): Edge => [name, 'kernel']);
    expect(refusedOf(edges)).toStrictEqual([]);
  });

  it('[BK-02] [regression] the plugin may still depend on the tooling projects', () => {
    expect(
      refusedOf([
        ['lint', 'cli'],
        ['lint', 'tools'],
      ]),
    ).toStrictEqual([]);
  });

  it('[BK-03] [regression] a package or the plugin may not depend on another library', () => {
    const edges: readonly Edge[] = [
      ['wire', 'cache'],
      ['cache', 'wire'],
      ['schema', 'schedule'],
      ['lint', 'core'],
      ['lint', 'test'],
      ['lint', 'cache'],
    ];
    expect(acceptedOf(edges)).toStrictEqual([]);
  });

  it('[BK-04] [regression] a package may still depend on core and on the test project', () => {
    expect(
      refusedOf([
        ['wire', 'core'],
        ['wire', 'test'],
      ]),
    ).toStrictEqual([]);
  });

  it('[BK-05] [regression] the kernel and core keep their limits', () => {
    expect(violationsOf([['kernel', 'core']])).toStrictEqual([
      'kernel -> core violates rule type:kernel',
    ]);
    expect(acceptedOf([['core', 'wire']])).toStrictEqual([]);
    expect(refusedOf([['core', 'kernel']])).toStrictEqual([]);
  });

  it('[BK-06] [regression] a library may not depend on a tooling project', () => {
    const edges: readonly Edge[] = [
      ['wire', 'cli'],
      ['schema', 'lint'],
      ['wire', 'tools'],
    ];
    expect(acceptedOf(edges)).toStrictEqual([]);
  });

  it('[BK-07] [regression] schema and the root manifest list the kernel only as a workspace development dependency', async () => {
    const files = ['package.json', 'packages/schema/package.json'];
    const entries = await Promise.all(
      files.map(async (file) => [file, await kernelEntries(file)] as const),
    );
    expect(Object.fromEntries(entries)).toStrictEqual(
      Object.fromEntries(files.map((file) => [file, KERNEL_AS_DEV_DEPENDENCY])),
    );
  });

  it('[BK-08] [regression] cache and cli, whose src imports the kernel, list it only as a runtime dependency @DL-293', async () => {
    expect({
      cache: await kernelEntries('packages/cache/package.json'),
      cli: await kernelEntries('packages/cli/package.json'),
    }).toStrictEqual({ cache: KERNEL_AS_LIBRARY_DEPENDENCY, cli: KERNEL_AS_RUNTIME_DEPENDENCY });
  });

  it('[BK-09] the plugin may not depend on a project that has another scope tag', () => {
    expect(acceptedOf([['lint', 'elsewhere']])).toStrictEqual([]);
  });

  it('[BK-10] [regression] cache, cli and lint reference the kernel library config', async () => {
    const packages = ['cache', 'cli', 'lint'];
    const referenced = await Promise.all(
      packages.map(async (name) => {
        const config = await readJSON(`packages/${name}/tsconfig.lib.json`);
        const references = field(config, 'references');
        const paths = Array.isArray(references)
          ? references.map((reference: unknown) => field(reference, 'path'))
          : [];
        return [name, paths.includes('../kernel/tsconfig.lib.json')] as const;
      }),
    );
    expect(Object.fromEntries(referenced)).toStrictEqual({ cache: true, cli: true, lint: true });
  });

  it('[BK-11] wire, whose src imports the kernel, lists it only as a runtime dependency @DL-293', async () => {
    expect(await kernelEntries('packages/wire/package.json')).toStrictEqual(
      KERNEL_AS_LIBRARY_DEPENDENCY,
    );
  });

  it('[BK-12] [regression] config may depend on schema @DL-433', () => {
    expect(refusedOf([['config', 'schema']])).toStrictEqual([]);
  });

  it('[BK-13] [regression] config is the only package project whose manifest names schema @DL-433', async () => {
    const packages = [...PROJECTS.values()].filter(({ tags }) => tags.includes('type:package'));
    const naming = await Promise.all(
      packages.map(async ({ name, root }) => {
        const manifest = await readJSON(`${root}/package.json`);
        const named = MANIFEST_SECTIONS.some(
          (section) => field(field(manifest, section), SCHEMA_PACKAGE) !== undefined,
        );
        return named ? [name] : [];
      }),
    );
    expect(naming.flat()).toStrictEqual(['config']);
  });
});
