import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { compose } from '../src/compose.ts';
import { planDependencies } from '../src/deps.ts';
import { TEMPLATES } from '../src/generate.ts';
import { definesOp } from '../src/op-definitions.ts';
import { coreCalleeOfFile } from '../src/repair-estree.ts';
import { widenSpecsForUses } from '../src/repair-use-fixes.ts';
import type { ImportStyle } from '../src/types.ts';
import { fixtureProject, rewrite } from './support/check-fix-sites.ts';
import { generate } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import { parseSource } from './support/parse-source.ts';
import {
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { parsedSource, useItem } from './support/use-items.ts';

const lines = (...rows: string[]): string => rows.join('\n');

async function kitExports(): Promise<readonly string[]> {
  const manifest: unknown = JSON.parse(
    await readFile(join(PACKAGES_DIR, 'kit', 'package.json'), 'utf8'),
  );
  const exported = isRecord(manifest) ? manifest['exports'] : undefined;
  return isRecord(exported) ? Object.keys(exported) : [];
}

function templateSources(importStyle: ImportStyle): readonly string[] {
  return Object.values(TEMPLATES)
    .flatMap((template) => [
      ...template
        .text({ importStyle, extension: '.ts' })
        .matchAll(/from '(@better-effect\/[^']+)'/g),
    ])
    .map((match) => match[1] ?? '');
}

async function addedPackages(importStyle: ImportStyle): Promise<readonly string[]> {
  const dir = await makeProject({ 'package.json': '{"name":"app"}' });
  const plan = planDependencies(
    await projectInfo(dir, { importStyle }),
    [
      { specifier: '@better-effect/kit/core', production: true },
      { specifier: '@better-effect/schedule', production: true },
    ],
    { kind: 'registry' },
    { install: false },
  );
  return plan.changes
    .filter((change) => change.action === 'added')
    .map((change) => change.name)
    .toSorted();
}

const CONFIG = lines(
  'export interface RouterConfig { readonly stage: string }',
  "export const configFactories = { routerConfig: (): RouterConfig => ({ stage: 'prod' }) };",
  '',
);

async function composedEntry(
  wireSource: string,
  importStyle: ImportStyle = 'kit',
): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: 'tools', type: 'module', main: 'src/index.ts' }),
    'src/config.ts': CONFIG,
    'src/index.ts': lines(
      `import { wire } from '${wireSource}';`,
      "import { configFactories } from './config.ts';",
      'const layer = { ...configFactories };',
      'const rt = wire(layer);',
      'console.log(rt);',
      '',
    ),
  });
  await valueOfOp(compose(await projectInfo(dir, { importStyle }), realPorts));
  return await readFileText(dir, 'src/index.ts');
}

function widened(coreSource: string, importStyle: ImportStyle = 'kit'): string | undefined {
  const source = parsedSource(
    lines(
      `import { op } from '${coreSource}';`,
      'export class Boom {}',
      "export const deliver = (t: string) => op<{ errors: Boom }>('deliver')(async () => t);",
      'export const fine = (t: string) =>',
      "  op('fine')(async ({ use }) => use(deliver(t)));",
      '',
    ),
  );
  return widenSpecsForUses(source, [useItem(source, 'deliver(t)', 'error', 'Boom')], {
    file: 'src/a.ts',
    importStyle,
    extension: '.ts',
  });
}

const AIRLOCK_FILE = 'packages/core/test/a.spec.ts';

const AIRLOCK_SOURCE = lines(
  "import { airlock } from '@better-effect/kit/core';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  '',
);

const FIND_SOURCE = lines(
  "import { op } from '@better-effect/kit/core';",
  "export const find = op<{ errors: NotFound }>('find')(async (c) => {",
  "  const id = 'user-1';",
  '  return c.fail(new NotFound({ id }));',
  '});',
  '',
);

const FIND_FIXED = FIND_SOURCE.replace(
  "import { op } from '@better-effect/kit/core';",
  lines(
    "import { NamedError, op } from '@better-effect/kit/core';",
    "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    '',
  ),
);

afterAll(cleanupProjects);

describe('kit subpaths as import sources in the cli', () => {
  it('[IK-01] [regression] each template in kit style imports only subpaths that the kit exports', async () => {
    const exported = await kitExports();
    const sources = templateSources('kit');

    expect(sources.length).toBeGreaterThan(0);
    expect(
      sources.filter(
        (source) =>
          !source.startsWith('@better-effect/kit/') ||
          !exported.includes(source.replace('@better-effect/kit', '.')),
      ),
    ).toStrictEqual([]);
  });

  it('[IK-02] [regression] each template in packages style imports the separate packages', () => {
    const sources = templateSources('packages');

    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter((source) => source.startsWith('@better-effect/kit'))).toStrictEqual([]);
  });

  it('[IK-03] [regression] the style kit adds the kit and each separate package that a file imports', async () => {
    expect(await addedPackages('kit')).toStrictEqual([
      '@better-effect/kit',
      '@better-effect/schedule',
    ]);
  });

  it(
    '[IK-04] [regression] compose in kit style takes Factories from kit/wire',
    async () => {
      expect(await composedEntry('@better-effect/kit/wire')).toContain(
        "import type { Factories } from '@better-effect/kit/wire';",
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[IK-376-1] [regression] compose in kit style keeps the separate wire package of an entry that imports it',
    async () => {
      expect(await composedEntry('@better-effect/wire')).toContain(
        "import type { Factories } from '@better-effect/wire';",
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[IK-376-2] [regression] compose in packages style keeps kit imports of an entry',
    async () => {
      expect(await composedEntry('@better-effect/kit/wire', 'packages')).toContain(
        "import type { Factories } from '@better-effect/kit/wire';",
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[IK-05] [regression] repair in kit style takes a type from kit/core', () => {
    expect(widened('@better-effect/kit/core')).toContain(
      "import type { ErrorOf } from '@better-effect/kit/core';",
    );
  });

  it('[IK-376-3] [regression] repair in kit style keeps the core package of a file that imports it', () => {
    expect(widened('@better-effect/core')).toContain(
      "import type { ErrorOf } from '@better-effect/core';",
    );
  });

  it('[IK-376-4] [regression] repair in packages style keeps kit imports of a file', () => {
    expect(widened('@better-effect/kit/core', 'packages')).toContain(
      "import type { ErrorOf } from '@better-effect/kit/core';",
    );
  });

  it('[IK-06] [regression] definesOp reads op from kit/core', () => {
    const text = lines(
      "import { op } from '@better-effect/kit/core';",
      "export const load = op('load')(async () => 1);",
    );

    expect(definesOp(text, 'src/a.ts')).toBe(true);
  });

  it('[IK-376-5] [regression] coreCalleeOfFile reads a core callee from kit/core', () => {
    const coreOf = coreCalleeOfFile(parseSource("import { all } from '@better-effect/kit/core';"));

    expect(coreOf({ type: 'Identifier', name: 'all' })).toBe('all');
  });

  it(
    '[IK-07] [regression] the airlock fix rewrites a construction whose airlock comes from kit/core',
    async () => {
      const dir = await fixtureProject({ [AIRLOCK_FILE]: AIRLOCK_SOURCE });

      expect((await rewrite(dir, AIRLOCK_FILE)).text).toContain('classifyingAirlock(classify)');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[IK-08] the missing NamedError fix works in a project that links only the kit',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'fixture',
          type: 'module',
          dependencies: { '@better-effect/kit': '1.0.0' },
        }),
        'src/find.ts': FIND_SOURCE,
      });
      await linkWorkspace(dir, []);

      expect(await generate(dir)).toStrictEqual(new Map([['src/find.ts', FIND_FIXED]]));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[IK-09] [regression] the style packages adds the kit and each separate package that a file imports', async () => {
    expect(await addedPackages('packages')).toStrictEqual([
      '@better-effect/kit',
      '@better-effect/schedule',
    ]);
  });
});
